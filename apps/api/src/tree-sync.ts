import {
  CHAIN_START,
  checkEnvelopePush,
  checkLogAppend,
  checkRotation,
  envelopeDigest,
  envelopeScope,
  envelopeSignature,
  envelopeSigningMessage,
  heldByRotation,
  logMembers,
  omittedStreams,
  parseDeviceCertificate,
  parseEnvelopeHeader,
  parseLogEntry,
  rotationHolds,
  ROTATION_HOLD_MS,
  type EnvelopeKind,
  type LogMember,
  type RotationHolds,
  type StreamName,
} from '@tawi/crypto/wire'
import { decodeClientMessage, encodeServerMessage, type ServerMessage } from '@tawi/sync/protocol'
import { countLabel, parseTraceparent, type SpanHandle, type Telemetry } from '@tawi/telemetry'
import { DurableObject } from 'cloudflare:workers'
import { Result } from 'effect'
import { bytes, equal, verifyEd25519 } from './auth/hash'
import type { Env } from './env'
import { makeServerTelemetry } from './telemetry'

type Scope = 'main' | 'details'

export type Wrap = { recipientId: string; scope: Scope; wrappedKey: Uint8Array }
export type Keyrings = { main: Uint8Array; details: Uint8Array }

export type Refused =
  | { error: 'invalid' | 'forbidden' | 'not-found' | 'conflict' }
  | { error: 'omitted'; streams: StreamName[] }
export type Outcome = { error?: undefined } | Refused

export type RotationRequest = {
  seenSeq: number
  dropped: StreamName[]
  logEntries: Uint8Array[]
  wraps: Wrap[]
  keyrings: Keyrings
}

/** Set by the Worker's sync route after it has checked the session. */
export const accountHeader = 'x-tawi-account'
export const deviceHeader = 'x-tawi-device'

/** `traceparent` is the connection's trace, set by the Worker when the socket was opened. */
type Peer = { accountId: string; deviceId: string; live: boolean; traceparent?: string }

const SYNC_ROUTE = '/sync/:treeId'

const BATCH_ITEMS = 100
const BATCH_BYTES = 512 * 1024
/** A little under the 2 MB a SQLite row may hold. */
const MAX_FRAME_BYTES = 1_900_000
const REMOVED = 4403

type EnvelopeRow = { seq: number; kind: EnvelopeKind; envelope: ArrayBuffer }

/**
 * One instance per tree, addressed by `idFromName('tree:<treeId>')`. It holds the tree's
 * membership log, wrapped keys and every encrypted envelope, and relays envelopes between the
 * members' sockets (data-schema §2.4). It never decrypts anything.
 *
 * Storage calls are synchronous, so every check-and-write below runs with no `await` inside it:
 * a rotation cannot interleave with a push. All signature checks and lookups happen first.
 * Sockets use the hibernation API, so an idle tree costs nothing.
 */
export class TreeSync extends DurableObject<Env> {
  private members_: Map<string, LogMember> | undefined
  /** Public so a test can swap the sinks. Records spans and refusals, never envelope content. */
  telemetry: Telemetry

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    this.telemetry = makeServerTelemetry(env, 'tawi-treesync')
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS log (seq INTEGER PRIMARY KEY, entry BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS certificates (
        device_id TEXT NOT NULL, identity_pk BLOB NOT NULL, account_id TEXT NOT NULL,
        device_pk BLOB NOT NULL, certificate BLOB NOT NULL, PRIMARY KEY (device_id, identity_pk));
      CREATE TABLE IF NOT EXISTS envelopes (
        seq INTEGER PRIMARY KEY, kind TEXT NOT NULL, epoch INTEGER NOT NULL, counter INTEGER NOT NULL,
        device_pk BLOB NOT NULL, hash BLOB NOT NULL, envelope BLOB NOT NULL,
        received_at INTEGER NOT NULL, cut_off INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS envelopes_stream ON envelopes (device_pk, kind, counter);
      CREATE TABLE IF NOT EXISTS streams (
        device_pk BLOB NOT NULL, kind TEXT NOT NULL, counter INTEGER NOT NULL, hash BLOB NOT NULL,
        epoch INTEGER NOT NULL, PRIMARY KEY (device_pk, kind));
      CREATE TABLE IF NOT EXISTS wraps (
        epoch INTEGER NOT NULL, account_id TEXT NOT NULL, scope TEXT NOT NULL, wrapped BLOB NOT NULL,
        PRIMARY KEY (epoch, account_id, scope));
      CREATE TABLE IF NOT EXISTS keyrings (epoch INTEGER PRIMARY KEY, main BLOB NOT NULL, details BLOB NOT NULL);
    `)
  }

  // --- Storage -------------------------------------------------------------------------------

  private get sql(): SqlStorage {
    return this.ctx.storage.sql
  }

  private meta(key: string): string | undefined {
    return this.sql.exec<{ v: string }>('SELECT v FROM meta WHERE k = ?', key).toArray()[0]?.v
  }

  private setMeta(key: string, value: string): void {
    this.sql.exec('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', key, value)
  }

  private get treeId(): string {
    return this.meta('tree') ?? ''
  }

  private get epoch(): number {
    return Number(this.meta('epoch') ?? 1)
  }

  private get lastSeq(): number {
    return (
      this.sql.exec<{ seq: number | null }>('SELECT MAX(seq) AS seq FROM envelopes').one().seq ?? 0
    )
  }

  private logEntries(after = -1): Uint8Array[] {
    return this.sql
      .exec<{ entry: ArrayBuffer }>('SELECT entry FROM log WHERE seq > ? ORDER BY seq', after)
      .toArray()
      .map((row) => bytes(row.entry))
  }

  private get members(): Map<string, LogMember> {
    return (this.members_ ??= logMembers(this.logEntries()))
  }

  private appendLog(entries: readonly Uint8Array[]): void {
    for (const entry of entries) {
      this.sql.exec('INSERT INTO log (seq, entry) VALUES (?, ?)', parseLogEntry(entry).seq, entry)
    }
    this.members_ = undefined
  }

  private certificates(): Uint8Array[] {
    return this.sql
      .exec<{ certificate: ArrayBuffer }>('SELECT certificate FROM certificates ORDER BY rowid')
      .toArray()
      .map((row) => bytes(row.certificate))
  }

  private saveWraps(epoch: number, wraps: readonly Wrap[]): void {
    for (const { recipientId, scope, wrappedKey } of wraps) {
      this.sql.exec(
        'INSERT OR REPLACE INTO wraps (epoch, account_id, scope, wrapped) VALUES (?, ?, ?, ?)',
        epoch,
        recipientId,
        scope,
        wrappedKey,
      )
    }
  }

  private head(devicePk: Uint8Array, kind: EnvelopeKind) {
    const row = this.sql
      .exec<{ counter: number; hash: ArrayBuffer }>(
        'SELECT counter, hash FROM streams WHERE device_pk = ? AND kind = ?',
        devicePk,
        kind,
      )
      .toArray()[0]
    return row ? { counter: row.counter, hash: bytes(row.hash) } : CHAIN_START
  }

  private holds(): (RotationHolds & { until: number }) | undefined {
    const stored = this.meta('holds')
    if (!stored) return undefined
    const holds = JSON.parse(stored) as { accountIds: string[]; keys: number[][]; until: number }
    return holds.until > Date.now()
      ? {
          accountIds: holds.accountIds,
          devicePublicKeys: holds.keys.map((key) => Uint8Array.from(key)),
          until: holds.until,
        }
      : undefined
  }

  /** D1 mirrors who is in the tree, for the Worker's access checks and the list of trees. */
  private mirror(): Promise<void> {
    return this.telemetry.span('treesync.mirror', { store: 'd1', origin: 'treesync' }, () =>
      this.mirrorToD1(),
    )
  }

  private async mirrorToD1(): Promise<void> {
    const treeId = this.treeId
    const now = Date.now()
    await this.env.DB.batch([
      this.env.DB.prepare('UPDATE trees SET current_epoch = ? WHERE id = ?').bind(
        this.epoch,
        treeId,
      ),
      this.env.DB.prepare('DELETE FROM tree_members WHERE tree_id = ?').bind(treeId),
      ...[...this.members].map(([accountId, member]) =>
        this.env.DB.prepare(
          'INSERT INTO tree_members (tree_id, account_id, role, added_at) VALUES (?, ?, ?, ?)',
        ).bind(treeId, accountId, member.role, now),
      ),
      // Only a link's maker can open its answers, so a maker who may no longer change the tree
      // takes both with them (answers cascade).
      this.env.DB.prepare(
        `DELETE FROM form_links WHERE tree_id = ? AND created_by NOT IN
         (SELECT account_id FROM tree_members WHERE tree_id = ? AND role IN ('owner', 'editor'))`,
      ).bind(treeId, treeId),
    ])
  }

  /** Stores a device's certificates, which readers need to check what it signs. */
  private async register(
    deviceId: string,
  ): Promise<{ devicePk: Uint8Array; revoked: boolean } | undefined> {
    const { results } = await this.env.DB.prepare(
      `SELECT d.account_id, d.sign_pk, d.revoked_at, c.identity_pk, c.certificate FROM devices d
       JOIN device_certificates c ON c.device_id = d.id WHERE d.id = ?`,
    )
      .bind(deviceId)
      .all<{
        account_id: string
        sign_pk: ArrayBuffer
        revoked_at: number | null
        identity_pk: ArrayBuffer
        certificate: ArrayBuffer
      }>()
    const first = results[0]
    if (!first) return undefined
    let added = false
    for (const row of results) {
      const written = this.sql.exec(
        'INSERT OR IGNORE INTO certificates (device_id, identity_pk, account_id, device_pk, certificate) VALUES (?, ?, ?, ?, ?)',
        deviceId,
        bytes(row.identity_pk),
        row.account_id,
        bytes(row.sign_pk),
        bytes(row.certificate),
      ).rowsWritten
      added ||= written > 0
    }
    if (added) this.broadcastLog([])
    return { devicePk: bytes(first.sign_pk), revoked: first.revoked_at !== null }
  }

  // --- Sockets -------------------------------------------------------------------------------

  private sockets(): { socket: WebSocket; peer: Peer }[] {
    return this.ctx
      .getWebSockets()
      .map((socket) => ({ socket, peer: socket.deserializeAttachment() as Peer }))
  }

  private send(socket: WebSocket, message: ServerMessage): void {
    try {
      socket.send(encodeServerMessage(message))
    } catch {
      // A socket that is closing; it catches up when it comes back.
    }
  }

  /** The telemetry core bound to the trace this socket was opened with. */
  private traced(peer: Peer): Telemetry {
    const trace = parseTraceparent(peer.traceparent)
    return trace ? this.telemetry.forTrace(trace) : this.telemetry
  }

  /** Records a refused message (route, reason, trace id, release) and closes the socket. */
  private refuse(socket: WebSocket, peer: Peer, code: number, reason: string, text: string): void {
    this.noteRefusal(peer, reason)
    socket.close(code, text)
  }

  private noteRefusal(peer: Peer, reason: string): void {
    this.traced(peer).event('sync_refused', {
      route: SYNC_ROUTE,
      outcome: 'refused',
      code: 'SyncRefused',
      reason,
      origin: 'treesync',
    })
  }

  private broadcastLog(entries: readonly Uint8Array[]): void {
    const live = this.sockets().filter(({ peer }) => peer.live)
    if (live.length === 0) return
    const certificates = this.certificates()
    for (const { socket } of live) this.send(socket, { type: 'log', entries, certificates })
  }

  override async fetch(request: Request): Promise<Response> {
    const accountId = request.headers.get(accountHeader)
    const deviceId = request.headers.get(deviceHeader)
    if (!accountId || !deviceId || !this.members.has(accountId)) {
      return new Response(null, { status: 404 })
    }
    await this.register(deviceId)
    const pair = new WebSocketPair()
    const [client, server] = [pair[0], pair[1]]
    this.ctx.acceptWebSocket(server)
    const traceparent = request.headers.get('traceparent')
    server.serializeAttachment({
      accountId,
      deviceId,
      live: false,
      ...(traceparent ? { traceparent } : {}),
    } satisfies Peer)
    return new Response(null, { status: 101, webSocket: client })
  }

  override async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const peer = socket.deserializeAttachment() as Peer
    try {
      if (!this.members.has(peer.accountId)) {
        return this.refuse(socket, peer, REMOVED, 'not_member', 'not a member')
      }
      if (typeof data === 'string' || data.byteLength > MAX_FRAME_BYTES) {
        return this.refuse(socket, peer, 1008, 'bad_message', 'bad message')
      }
      try {
        const decoded = decodeClientMessage(new Uint8Array(data))
        if (Result.isFailure(decoded)) {
          return this.refuse(socket, peer, 1008, 'bad_message', 'bad message')
        }
        const message = decoded.success
        if (message.type === 'hello') {
          this.traced(peer).span('treesync.hello', { origin: 'treesync' }, (span) => {
            span.set({
              count: countLabel(this.hello(socket, peer, message.lastSeq, message.logSeq)),
            })
          })
        } else {
          await this.traced(peer).span('treesync.flush', { origin: 'treesync' }, (span) =>
            this.push(socket, peer, message.envelope, span),
          )
        }
      } catch {
        this.refuse(socket, peer, 1008, 'bad_message', 'bad message')
      }
    } finally {
      // Batching sinks (OTLP) send after the message is handled.
      this.ctx.waitUntil(this.telemetry.flush())
    }
  }

  override webSocketClose(socket: WebSocket, code: number): void {
    // 1005 and 1006 may not be sent back.
    socket.close(code === 1005 || code === 1006 ? 1000 : code)
  }

  /** Returns how many envelopes it sent. */
  private hello(socket: WebSocket, peer: Peer, lastSeq: number, logSeq: number): number {
    this.send(socket, {
      type: 'log',
      entries: this.logEntries(logSeq),
      certificates: this.certificates(),
    })
    const details = this.members.get(peer.accountId)!.details
    let items: { seq: number; envelope: Uint8Array }[] = []
    let size = 0
    let sent = 0
    const flush = (): void => {
      sent += items.length
      if (items.length > 0) this.send(socket, { type: 'envelopes', items })
      items = []
      size = 0
    }
    const rows = this.sql.exec<EnvelopeRow>(
      'SELECT seq, kind, envelope FROM envelopes WHERE seq > ? ORDER BY seq',
      lastSeq,
    )
    for (const row of rows) {
      if (!details && envelopeScope(row.kind) === 'details') continue
      items.push({ seq: row.seq, envelope: bytes(row.envelope) })
      size += row.envelope.byteLength
      if (items.length >= BATCH_ITEMS || size >= BATCH_BYTES) flush()
    }
    flush()
    this.send(socket, { type: 'caught-up', seq: this.lastSeq })
    socket.serializeAttachment({ ...peer, live: true } satisfies Peer)
    return sent
  }

  private async push(
    socket: WebSocket,
    peer: Peer,
    envelope: Uint8Array,
    span: SpanHandle,
  ): Promise<void> {
    const header = parseEnvelopeHeader(envelope)
    if (header.kind === 'vault')
      return this.refuse(socket, peer, 1008, 'bad_message', 'bad message')
    const kind = header.kind
    const device = await this.register(peer.deviceId)
    if (!device) return this.refuse(socket, peer, 1008, 'unknown_device', 'unknown device')
    const signed = await verifyEd25519(
      device.devicePk,
      envelopeSigningMessage(envelope),
      envelopeSignature(envelope),
    )
    if (!signed) return this.refuse(socket, peer, 1008, 'bad_signature', 'bad signature')
    const hash = await envelopeDigest(envelope)

    // No `await` from here on: the check and the write cannot be split by a rotation.
    const member = this.members.get(peer.accountId)
    if (!member) return this.refuse(socket, peer, REMOVED, 'not_member', 'not a member')
    const holds = this.holds()
    const certified = this.sql
      .exec(
        'SELECT 1 FROM certificates WHERE device_id = ? AND identity_pk = ?',
        peer.deviceId,
        member.signPublicKey,
      )
      .toArray()
    const rejection = checkEnvelopePush(header, {
      treeId: this.treeId,
      sessionDeviceId: peer.deviceId,
      deviceRevoked: device.revoked,
      role: member.role,
      details: member.details,
      currentEpoch: this.epoch,
      last: this.head(device.devicePk, kind),
      rotating: false,
      held:
        holds !== undefined &&
        heldByRotation(holds, { accountId: peer.accountId, devicePublicKey: device.devicePk }),
      certified: certified.length > 0,
    })
    if (rejection) {
      const heads = this.sql
        .exec<{ kind: Exclude<EnvelopeKind, 'vault'>; counter: number; hash: ArrayBuffer }>(
          'SELECT kind, counter, hash FROM streams WHERE device_pk = ?',
          device.devicePk,
        )
        .toArray()
        .map((row) => ({ kind: row.kind, counter: row.counter, hash: bytes(row.hash) }))
      this.noteRefusal(peer, rejection)
      span.set({ outcome: 'refused' })
      return this.send(socket, { type: 'rejected', hash, reason: rejection, heads })
    }

    const seq = this.lastSeq + 1
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        'INSERT INTO envelopes (seq, kind, epoch, counter, device_pk, hash, envelope, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        seq,
        kind,
        header.epoch,
        header.counter,
        device.devicePk,
        hash,
        envelope,
        Date.now(),
      )
      this.sql.exec(
        'INSERT OR REPLACE INTO streams (device_pk, kind, counter, hash, epoch) VALUES (?, ?, ?, ?, ?)',
        device.devicePk,
        kind,
        header.counter,
        hash,
        header.epoch,
      )
    })
    this.send(socket, { type: 'ack', seq, hash })
    span.span('treesync.fanout', { origin: 'treesync' }, (fan) => {
      let reached = 0
      for (const other of this.sockets()) {
        const to = other.peer.live ? this.members.get(other.peer.accountId) : undefined
        if (!to || (envelopeScope(kind) === 'details' && !to.details)) continue
        this.send(other.socket, { type: 'envelopes', items: [{ seq, envelope }] })
        reached++
      }
      fan.set({ count: countLabel(reached) })
    })
  }

  // --- Calls from the Worker -----------------------------------------------------------------

  /** Every entry is next in the log and signed by `accountId`, an owner. */
  private async verifyAppend(
    treeId: string,
    accountId: string,
    entries: readonly Uint8Array[],
  ): Promise<Refused | { previous: number }> {
    const previous = this.logEntries()
    let checks
    try {
      if (
        entries.some(
          (entry) =>
            parseDeviceCertificate(parseLogEntry(entry).certificate).accountId !== accountId,
        )
      ) {
        return { error: 'forbidden' }
      }
      checks = await checkLogAppend(treeId, previous, entries)
    } catch {
      return { error: 'invalid' }
    }
    if ('rejection' in checks) {
      return { error: checks.rejection === 'position' ? 'conflict' : 'forbidden' }
    }
    for (const { publicKey, message, signature } of checks.verify) {
      if (!(await verifyEd25519(publicKey, message, signature))) return { error: 'forbidden' }
    }
    return { previous: previous.length }
  }

  private unchanged(previous: number): boolean {
    return this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM log').one().n === previous
  }

  async create(
    treeId: string,
    accountId: string,
    deviceId: string,
    entry: Uint8Array,
    wraps: Wrap[],
  ): Promise<Outcome> {
    const existing = this.logEntries()[0]
    if (existing) {
      // The same request again, after an answer that was lost.
      if (!equal(existing, entry)) return { error: 'conflict' }
    } else {
      const verified = await this.verifyAppend(treeId, accountId, [entry])
      if ('error' in verified) return verified
      const { event } = parseLogEntry(entry)
      const account = await this.env.DB.prepare('SELECT sign_pk, box_pk FROM accounts WHERE id = ?')
        .bind(accountId)
        .first<{ sign_pk: ArrayBuffer; box_pk: ArrayBuffer }>()
      if (
        event.type !== 'tree-created' ||
        !account ||
        !equal(event.signPublicKey, bytes(account.sign_pk)) ||
        !equal(event.boxPublicKey, bytes(account.box_pk)) ||
        !covers(wraps, accountId, true) ||
        wraps.some((wrap) => wrap.recipientId !== accountId)
      ) {
        return { error: 'forbidden' }
      }
      const row = await this.env.DB.prepare(
        'INSERT OR IGNORE INTO trees (id, created_by, created_at) VALUES (?, ?, ?)',
      )
        .bind(treeId, accountId, Date.now())
        .run()
      if (row.meta.changes !== 1 || !this.unchanged(0)) return { error: 'conflict' }
      this.ctx.storage.transactionSync(() => {
        this.setMeta('tree', treeId)
        this.setMeta('epoch', '1')
        this.appendLog([entry])
        this.saveWraps(1, wraps)
      })
    }
    await this.register(deviceId)
    await this.mirror()
    return {}
  }

  state(accountId: string) {
    const member = this.members.get(accountId)
    if (!member) return undefined
    const wraps = this.sql
      .exec<{ scope: Scope; wrapped: ArrayBuffer }>(
        'SELECT scope, wrapped FROM wraps WHERE epoch = ? AND account_id = ?',
        this.epoch,
        accountId,
      )
      .toArray()
      .filter((row) => row.scope === 'main' || member.details)
      .map((row) => ({ scope: row.scope, wrappedKey: bytes(row.wrapped) }))
    const ring = this.sql
      .exec<{ main: ArrayBuffer; details: ArrayBuffer }>(
        'SELECT main, details FROM keyrings WHERE epoch = ?',
        this.epoch,
      )
      .toArray()[0]
    return {
      role: member.role,
      currentEpoch: this.epoch,
      wraps,
      keyrings: {
        main: ring ? bytes(ring.main) : null,
        details: ring && member.details ? bytes(ring.details) : null,
      },
    }
  }

  membershipLog(accountId: string, after: number): Uint8Array[] | undefined {
    return this.members.has(accountId) ? this.logEntries(after) : undefined
  }

  deviceCertificates(accountId: string) {
    if (!this.members.has(accountId)) return undefined
    return this.sql
      .exec<{
        device_id: string
        account_id: string
        identity_pk: ArrayBuffer
        certificate: ArrayBuffer
      }>('SELECT device_id, account_id, identity_pk, certificate FROM certificates ORDER BY rowid')
      .toArray()
      .map((row) => ({
        accountId: row.account_id,
        deviceId: row.device_id,
        identityPk: bytes(row.identity_pk),
        certificate: bytes(row.certificate),
      }))
  }

  private owners(): number {
    return [...this.members.values()].filter((member) => member.role === 'owner').length
  }

  /** An approved invite: one `member added` entry with the newcomer's wraps. */
  async admit(
    ownerId: string,
    entry: Uint8Array,
    wraps: Wrap[],
    invitee: { accountId: string; signPk: Uint8Array; boxPk: Uint8Array; role: string },
  ): Promise<Outcome> {
    const verified = await this.verifyAppend(this.treeId, ownerId, [entry])
    if ('error' in verified) return verified
    const { event } = parseLogEntry(entry)
    if (
      event.type !== 'member-added' ||
      event.accountId !== invitee.accountId ||
      event.role !== invitee.role ||
      !equal(event.signPublicKey, invitee.signPk) ||
      !equal(event.boxPublicKey, invitee.boxPk) ||
      !covers(wraps, invitee.accountId, event.details) ||
      wraps.some((wrap) => wrap.recipientId !== invitee.accountId)
    ) {
      return { error: 'forbidden' }
    }
    // A shared tree needs two owners before anyone else joins (brief 33).
    if (event.role !== 'owner' && this.owners() < 2) return { error: 'forbidden' }
    if (!this.unchanged(verified.previous)) return { error: 'conflict' }
    this.ctx.storage.transactionSync(() => {
      this.appendLog([entry])
      this.saveWraps(this.epoch, wraps)
    })
    await this.mirror()
    this.broadcastLog([entry])
    return {}
  }

  /** A change that takes nothing away: a promotion. */
  async append(accountId: string, entry: Uint8Array, wraps: Wrap[]): Promise<Outcome> {
    const verified = await this.verifyAppend(this.treeId, accountId, [entry])
    if ('error' in verified) return verified
    const { event } = parseLogEntry(entry)
    // Newcomers come through invites, and removals through rotations.
    if (event.type !== 'role-changed') return { error: 'forbidden' }
    const before = this.members.get(event.accountId)
    if (
      wraps.some((wrap) => wrap.recipientId !== event.accountId) ||
      (event.details && !before?.details && !wraps.some((wrap) => wrap.scope === 'details'))
    ) {
      return { error: 'forbidden' }
    }
    if (!this.unchanged(verified.previous)) return { error: 'conflict' }
    this.ctx.storage.transactionSync(() => {
      this.appendLog([entry])
      this.saveWraps(this.epoch, wraps)
    })
    await this.mirror()
    this.broadcastLog([entry])
    return {}
  }

  /** Removals, demotions and device revocations with their new keys (data-schema §2.4.1). */
  async rotate(accountId: string, request: RotationRequest): Promise<Outcome> {
    const { logEntries: entries, wraps, keyrings, seenSeq, dropped } = request
    const verified = await this.verifyAppend(this.treeId, accountId, entries)
    if ('error' in verified) return verified
    const events = entries.map((entry) => parseLogEntry(entry).event)
    const last = events.at(-1)!
    if (
      last.type !== 'key-rotated' ||
      events
        .slice(0, -1)
        .some(
          (e) =>
            e.type !== 'member-removed' && e.type !== 'role-changed' && e.type !== 'device-revoked',
        )
    ) {
      return { error: 'forbidden' }
    }
    if (!this.unchanged(verified.previous)) return { error: 'conflict' }

    // No `await` until the rotation is stored or refused.
    // Held first, so that someone being removed cannot keep moving `seenSeq` (review 3, L4).
    const holds = rotationHolds(entries)
    this.setMeta(
      'holds',
      JSON.stringify({
        accountIds: holds.accountIds,
        keys: holds.devicePublicKeys.map((key) => Array.from(key)),
        until: Date.now() + ROTATION_HOLD_MS,
      }),
    )
    const epoch = this.epoch
    const heads = this.sql
      .exec<{ device_pk: ArrayBuffer; kind: EnvelopeKind; counter: number; hash: ArrayBuffer }>(
        'SELECT device_pk, kind, counter, hash FROM streams WHERE epoch = ?',
        epoch,
      )
      .toArray()
      .map((row) => ({
        devicePublicKey: bytes(row.device_pk),
        kind: row.kind,
        counter: row.counter,
        hash: bytes(row.hash),
      }))
    const rotation = { seenSeq, cutoffs: last.cutoffs, dropped }
    const refusal = checkRotation(rotation, {
      lastSeq: this.lastSeq,
      epoch,
      heads,
      envelopeAt: (devicePk, kind, counter) => {
        const row = this.sql
          .exec<{ epoch: number; hash: ArrayBuffer }>(
            'SELECT epoch, hash FROM envelopes WHERE device_pk = ? AND kind = ? AND counter = ? AND cut_off = 0',
            devicePk,
            kind,
            counter,
          )
          .toArray()[0]
        return row && { epoch: row.epoch, hash: bytes(row.hash) }
      },
    })
    if (refusal === 'omitted-stream') {
      return { error: 'omitted', streams: omittedStreams(rotation, heads) }
    }
    if (refusal) return { error: 'conflict' }

    const after = logMembers([...this.logEntries(), ...entries])
    if (![...after].every(([id, member]) => covers(wraps, id, member.details))) {
      return { error: 'forbidden' }
    }
    this.ctx.storage.transactionSync(() => {
      this.appendLog(entries)
      this.setMeta('epoch', String(last.epoch))
      this.saveWraps(
        last.epoch,
        wraps.filter(({ recipientId, scope }) => {
          const member = after.get(recipientId)
          return member !== undefined && (scope === 'main' || member.details)
        }),
      )
      this.sql.exec(
        'INSERT OR REPLACE INTO keyrings (epoch, main, details) VALUES (?, ?, ?)',
        last.epoch,
        keyrings.main,
        keyrings.details,
      )
      // Streams that had gone past their cutoff are set back to it. Nothing is deleted.
      for (const head of heads) {
        const cutoff = last.cutoffs.find(
          (c) => c.kind === head.kind && equal(c.devicePublicKey, head.devicePublicKey),
        )
        this.sql.exec(
          'UPDATE envelopes SET cut_off = 1 WHERE device_pk = ? AND kind = ? AND epoch = ? AND counter > ?',
          head.devicePublicKey,
          head.kind,
          epoch,
          cutoff?.counter ?? 0,
        )
        const back = this.sql
          .exec<{ counter: number; hash: ArrayBuffer; epoch: number }>(
            'SELECT counter, hash, epoch FROM envelopes WHERE device_pk = ? AND kind = ? AND cut_off = 0 ORDER BY counter DESC LIMIT 1',
            head.devicePublicKey,
            head.kind,
          )
          .toArray()[0]
        this.sql.exec(
          'DELETE FROM streams WHERE device_pk = ? AND kind = ?',
          head.devicePublicKey,
          head.kind,
        )
        if (back) {
          this.sql.exec(
            'INSERT INTO streams (device_pk, kind, counter, hash, epoch) VALUES (?, ?, ?, ?, ?)',
            head.devicePublicKey,
            head.kind,
            back.counter,
            bytes(back.hash),
            back.epoch,
          )
        }
      }
      this.sql.exec("DELETE FROM meta WHERE k = 'holds'")
    })

    // Someone removed is told with the entries that removed them, then cut off.
    this.broadcastLog(entries)
    for (const { socket, peer } of this.sockets()) {
      if (!after.has(peer.accountId)) socket.close(REMOVED, 'not a member')
    }
    await this.mirror()
    return {}
  }
}

const covers = (wraps: readonly Wrap[], accountId: string, details: boolean): boolean =>
  (details ? (['main', 'details'] as const) : (['main'] as const)).every((scope) =>
    wraps.some((wrap) => wrap.recipientId === accountId && wrap.scope === scope),
  )
