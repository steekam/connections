/**
 * One device's copy of one tree, without any network: its two documents, what it has accepted,
 * and what it still has to send. `session.ts` connects it to a server.
 *
 * Which envelopes count is decided by `openTreeEnvelope`; this file adds only the checks that
 * need Yjs (crypto-design §6.2). If the store ever fails to write, the replica stops: what is in
 * memory is then ahead of what is stored, so the caller opens a new one.
 */
import {
  CHAIN_START,
  chainPositionOf,
  ClientIdRegistry,
  confirmClosedEnvelopes,
  CryptoError,
  envelopeHash,
  envelopeScope,
  mayWrite,
  openTreeEnvelope,
  parseEnvelopeHeader,
  ReplayGuard,
  sealEnvelope,
  type ConfirmedEnvelopes,
  type DeviceKey,
  type EnvelopeHeader,
  type EnvelopeKind,
  type MembershipView,
  type TreeKeyring,
} from '@tawi/crypto'
import { parseDeviceCertificate, type PushRejection } from '@tawi/crypto/wire'
import * as Y from 'yjs'
import { onLocalUpdate, openTreeDocs, type DocName } from '../doc'
import type { TreeDocs } from '../mapping'
import type { StreamHead } from '../protocol'
import type {
  ChainState,
  HeldEnvelope,
  InboxEntry,
  OutboxEntry,
  PendingUpdate,
  Quarantined,
  QuarantineReason,
  SyncState,
  SyncStore,
  SyncWrite,
} from './store'
import { startingClientIds, structClients } from './updates'
import { encodeSnapshotBody } from './snapshot'
import type { Warning, WarningCode } from './warnings'

/** What the device knows of who is in the tree, and its keys. */
export type Membership = {
  view: MembershipView
  keys: TreeKeyring
  /** Only with details access. */
  detailsKeys?: TreeKeyring
  /** At least every certificate the server holds for the tree's members. */
  certificates: readonly Uint8Array[]
}

export type LogUpdate = {
  entries: readonly Uint8Array[]
  certificates: readonly Uint8Array[]
}

/** The app's side of the membership log and the tree keys. */
export type MembershipSource = {
  current: () => Membership
  /**
   * Takes new log entries and certificates, fetches any new keys, and replays the log. Without an
   * argument it asks the server itself. Resolves with what `current()` now returns.
   */
  refresh: (update?: LogUpdate) => Promise<Membership>
}

export type ReplicaEvent =
  /** This device changed a document and the change is not sealed yet. */
  | { type: 'local' }
  /** Every local update is now in the store. */
  | { type: 'stored' }
  /** Another device's (or this one's echoed) update was applied: read the tree again. */
  | { type: 'applied'; doc: DocName; accountId: string; notMine: boolean; createdAt: number }
  | { type: 'inbox'; entry: InboxEntry }
  | { type: 'warning'; warning: Warning }
  /** Details access changed: close this replica and open a new one. */
  | { type: 'reopen' }
  /** The store would not write: the newest changes are not saved. Open a new replica. */
  | { type: 'failed'; error: unknown }

export type ReplicaOptions = {
  treeId: string
  device: { accountId: string; deviceId: string; deviceKey: DeviceKey }
  membership: MembershipSource
  store: SyncStore
  onEvent?: (event: ReplicaEvent) => void
  now?: () => number
  /** Local updates are merged into envelopes of at most about this many bytes. */
  maxBatchBytes?: number
}

const MAX_BATCH_BYTES = 128 * 1024
const MAX_BATCH_UPDATES = 1000
const REMOTE = Symbol('remote')
const DOC_NAMES = ['main', 'details'] as const

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((byte, i) => byte === b[i])

const hex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

/** How `ClientIdRegistry` names a device's signing key. */
const ownerName = (devicePublicKey: Uint8Array): string => {
  const registry = new ClientIdRegistry()
  registry.claim('main', devicePublicKey, [0], [0])
  return registry.owner('main', 0)!
}

type Verdict = { held: string } | 'done'

export const openReplica = async (options: ReplicaOptions) => {
  const { treeId, device, membership: source, store } = options
  const now = options.now ?? Date.now
  const listeners = new Set(options.onEvent ? [options.onEvent] : [])
  const emit = (event: ReplicaEvent): void => listeners.forEach((listener) => listener(event))
  const maxBatchBytes = options.maxBatchBytes ?? MAX_BATCH_BYTES
  const ownKey = device.deviceKey.publicKey

  const stored = await store.load()
  const hasDetails = source.current().detailsKeys !== undefined
  const docs: TreeDocs = openTreeDocs({
    main: stored.docs.main,
    ...(hasDetails ? { details: stored.docs.details } : {}),
  })
  let guard = new ReplayGuard(stored.state?.guard)
  const registry = new ClientIdRegistry(stored.state?.clientIds)
  let head = stored.state?.head ?? 0
  // Access gained since the last session: the server never sent the details envelopes.
  let fetchAll = hasDetails && stored.state?.details === false
  const chains: Partial<Record<EnvelopeKind, ChainState>> = { ...stored.state?.chains }
  let checkedEpoch = stored.state?.checkedEpoch ?? source.current().view.epoch
  const warnings = new Map((stored.state?.warnings ?? []).map((w) => [w.key, w]))
  let pending: PendingUpdate[] = stored.pending
  let outbox: OutboxEntry[] = stored.outbox
  const held = new Map<number, HeldEnvelope>(stored.held.map((h) => [h.seq, h]))
  const quarantine: Quarantined[] = stored.quarantine
  const inbox: InboxEntry[] = stored.inbox

  const snapshot = (): SyncState => ({
    head,
    guard: guard.toJSON(),
    clientIds: registry.toJSON(),
    chains,
    checkedEpoch,
    warnings: [...warnings.values()],
    // Recorded only once everything has been fetched again.
    details: hasDetails && !fetchAll,
  })

  // --- One thing at a time -----------------------------------------------------------------

  let queue: Promise<unknown> = Promise.resolve()
  let broken: unknown
  const run = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(() => {
      if (broken !== undefined) throw new Error('the replica stopped', { cause: broken })
      return task()
    })
    queue = result.catch(() => {})
    return result
  }
  /** Runs a task that changes memory step by step: failing half way stops the replica. */
  const apply = (task: () => Promise<void>): Promise<void> =>
    run(async () => {
      try {
        await task()
      } catch (error) {
        broken = error
        throw error
      }
    })
  const write = async (change: SyncWrite): Promise<void> => {
    try {
      await store.write({ ...change, state: snapshot() })
    } catch (error) {
      broken = error
      emit({ type: 'failed', error })
      throw error
    }
  }

  // Stored with the state in the next write.
  const warn = (code: WarningCode, key: string, accountId?: string): void => {
    const id = `${code}:${key}`
    if (warnings.has(id)) return
    const warning: Warning = { key: id, code, at: now(), ...(accountId ? { accountId } : {}) }
    warnings.set(id, warning)
    emit({ type: 'warning', warning })
  }

  // --- Local changes -----------------------------------------------------------------------

  /** Local updates not yet stored. */
  let unsaved: PendingUpdate[] = []
  let localId = 0
  const session = hex(crypto.getRandomValues(new Uint8Array(8)))
  const newId = (): string => `${session}-${(localId++).toString(36)}`

  const save = async (): Promise<void> => {
    if (unsaved.length === 0) return
    // Counted as unsaved until the store has it, so nothing reads as complete half way.
    const batch = unsaved.slice()
    await write({ addPending: batch, docs: batch.map(({ doc, update }) => ({ doc, update })) })
    unsaved = unsaved.slice(batch.length)
    pending.push(...batch)
    if (unsaved.length === 0) emit({ type: 'stored' })
  }

  const stopListening = onLocalUpdate(docs, (name, update, doc) => {
    // This session's client id is ours from the first struct, so nobody else can write under it.
    registry.claim(name, ownKey, [doc.clientID], [doc.clientID])
    unsaved.push({ id: newId(), doc: name, update })
    run(save).catch(() => {})
    emit({ type: 'local' })
  })

  // --- Sealing -----------------------------------------------------------------------------

  const keyFor = (kind: EnvelopeKind, current: Membership) =>
    (envelopeScope(kind) === 'details' ? current.detailsKeys : current.keys)?.current

  const maySend = (kind: EnvelopeKind, current: Membership): boolean => {
    const member = current.view.member(device.accountId)
    return (
      member !== undefined &&
      mayWrite(member.role, member.details, kind) &&
      keyFor(kind, current) !== undefined
    )
  }

  type Content = Pick<OutboxEntry, 'body' | 'clientIds' | 'stateVector' | 'createdAt'>

  const seal = (kind: EnvelopeKind, from: Content, current: Membership): OutboxEntry => {
    // Only these: `from` may be an earlier outbox entry.
    const { body, clientIds, stateVector, createdAt } = from
    const content = { body, clientIds, stateVector, createdAt }
    const envelope = sealEnvelope(keyFor(kind, current)!, device.deviceKey, {
      kind,
      deviceId: device.deviceId,
      after: chains[kind] ?? CHAIN_START,
      authorAccountId: device.accountId,
      logHead: current.view.head,
      ...content,
    })
    const { counter, hash } = chainPositionOf(envelope)
    chains[kind] = { counter, hash }
    return { id: newId(), kind, envelope, ...content }
  }

  const batches = (updates: PendingUpdate[]): PendingUpdate[][] => {
    const out: PendingUpdate[][] = []
    let size = 0
    for (const update of updates) {
      const last = out.at(-1)
      if (last && size + update.update.length <= maxBatchBytes && last.length < MAX_BATCH_UPDATES) {
        last.push(update)
        size += update.update.length
      } else {
        out.push([update])
        size = update.update.length
      }
    }
    return out
  }

  /** Seals what is pending into the outbox. Resolves with the number of envelopes made. */
  const flush = (): Promise<number> =>
    run(async () => {
      await save()
      if (pending.length === 0) return 0
      const current = source.current()
      const sealed: OutboxEntry[] = []
      const done: string[] = []
      for (const name of DOC_NAMES) {
        const own = pending.filter((p) => p.doc === name)
        const doc = docs[name]
        const kind = name === 'main' ? 'update' : 'details-update'
        if (own.length === 0) continue
        if (!doc || !maySend(kind, current)) {
          warn('cannot-send', 'access')
          continue
        }
        for (const batch of batches(own)) {
          const body =
            batch.length === 1 ? batch[0]!.update : Y.mergeUpdates(batch.map((p) => p.update))
          const content = {
            body,
            clientIds: [...structClients(body).keys()],
            stateVector: Y.encodeStateVector(doc),
            createdAt: now(),
          }
          sealed.push(seal(kind, content, current))
          done.push(...batch.map((p) => p.id))
        }
      }
      // The chain position and the outbox entry go in one transaction.
      await write({ addOutbox: sealed, removePending: done })
      outbox.push(...sealed)
      pending = pending.filter((p) => !done.includes(p.id))
      return sealed.length
    })

  /** Queues an inbox item (a suggestion, review or withdrawal) to be sent. */
  const sendInbox = (body: Uint8Array, details = false): Promise<void> =>
    run(async () => {
      const kind = details ? 'details-inbox' : 'inbox'
      const current = source.current()
      if (!maySend(kind, current)) throw new Error('not allowed to send this')
      const entry = seal(
        kind,
        { body, clientIds: [], stateVector: new Uint8Array(), createdAt: now() },
        current,
      )
      await write({ addOutbox: [entry] })
      outbox.push(entry)
      emit({ type: 'local' })
    })

  /**
   * Queues a snapshot of each document. A cache only: a new device may show it while it fetches
   * every update, and nothing in it is ever trusted by the acceptance rules.
   */
  const writeSnapshot = async (): Promise<void> => {
    await flush()
    const bodies = await Promise.all(
      DOC_NAMES.map(async (name) => {
        const doc = docs[name]
        return doc && { name, doc, body: await encodeSnapshotBody(doc, head) }
      }),
    )
    await run(async () => {
      const current = source.current()
      const entries = bodies.flatMap((item) => {
        if (!item) return []
        const kind = item.name === 'main' ? 'snapshot' : 'details-snapshot'
        if (!maySend(kind, current)) return []
        const content = {
          body: item.body,
          clientIds: [],
          stateVector: Y.encodeStateVector(item.doc),
          createdAt: now(),
        }
        return [seal(kind, content, current)]
      })
      await write({ addOutbox: entries })
      outbox.push(...entries)
    })
    emit({ type: 'local' })
  }

  // --- Receiving ---------------------------------------------------------------------------

  const accountOf = (deviceId: string, current: Membership): string | undefined =>
    current.certificates.map(parseDeviceCertificate).find((c) => c.deviceId === deviceId)?.accountId

  const refuse = (
    change: SyncWrite,
    seq: number,
    envelope: Uint8Array,
    reason: QuarantineReason,
    detail: string,
    accountId?: string,
  ): 'done' => {
    // Fetched again, refused again: once is enough.
    if (quarantine.some((q) => q.seq === seq && sameBytes(q.envelope, envelope))) return 'done'
    const entry: Quarantined = {
      seq,
      envelope,
      reason,
      detail,
      at: now(),
      ...(accountId ? { accountId } : {}),
    }
    quarantine.push(entry)
    ;(change.addQuarantine ??= []).push(entry)
    return 'done'
  }

  /**
   * Whether the log or the certificates grew, so that a refusal is worth a second look.
   * Undefined when the log cannot be fetched now.
   */
  const refreshed = async (before: Membership): Promise<boolean | undefined> => {
    try {
      const after = await source.refresh()
      return (
        after.view.head.seq > before.view.head.seq ||
        after.certificates.length > before.certificates.length
      )
    } catch {
      return undefined
    }
  }

  const open = (envelope: Uint8Array, current: Membership, confirmed?: ConfirmedEnvelopes) =>
    openTreeEnvelope(envelope, {
      view: current.view,
      keys: current.keys,
      ...(current.detailsKeys ? { detailsKeys: current.detailsKeys } : {}),
      certificates: current.certificates,
      kinds: current.detailsKeys
        ? ['update', 'snapshot', 'inbox', 'details-update', 'details-snapshot', 'details-inbox']
        : ['update', 'snapshot', 'inbox'],
      replayGuard: guard,
      clientIds: registry,
      startingClientIds: (body) => {
        const doc = docs[envelopeScope(parseEnvelopeHeader(envelope).kind)]
        try {
          return doc ? startingClientIds(doc, body) : []
        } catch {
          // Not an update at all. Refused below, once the envelope is open.
          return []
        }
      },
      ...(confirmed ? { confirmed } : {}),
    })

  const classify = (
    change: SyncWrite,
    seq: number,
    envelope: Uint8Array,
    header: EnvelopeHeader,
    error: unknown,
    current: Membership,
  ): 'done' => {
    const known = error instanceof CryptoError ? error : undefined
    const detail = error instanceof Error ? error.message : String(error)
    const accountId = known?.accountId ?? accountOf(header.deviceId, current)
    const where = `${header.deviceId}:${header.kind}`
    switch (known?.code) {
      case 'replay':
        return refuse(change, seq, envelope, 'replayed', detail, accountId)
      case 'broken-chain':
        warn('history-conflict', where, accountId)
        return refuse(change, seq, envelope, 'rewritten', detail, accountId)
      case 'unauthorised': {
        if (detail.includes('client id')) {
          warn('client-id', where, accountId)
          return refuse(change, seq, envelope, 'client-id', detail, accountId)
        }
        // A closed epoch's envelope from someone still in the tree: a rotation left work out.
        if (header.epoch < current.view.epoch && accountId && current.view.member(accountId)) {
          warn('work-left-out', `${header.epoch}:${where}`, accountId)
        }
        return refuse(change, seq, envelope, 'not-allowed', detail, accountId)
      }
      case 'fork':
        warn('different-members', header.deviceId, accountId)
        return refuse(change, seq, envelope, 'fork', detail, accountId)
      case 'decrypt-failed':
        if (known.accountId) {
          warn('different-members', header.deviceId, accountId)
          return refuse(change, seq, envelope, 'fork', detail, accountId)
        }
        return refuse(change, seq, envelope, 'damaged', detail, accountId)
      default:
        return refuse(change, seq, envelope, 'damaged', detail, accountId)
    }
  }

  /** Applies one envelope, or says why it has to wait. */
  const accept = async (
    change: SyncWrite,
    { seq, envelope }: { seq: number; envelope: Uint8Array },
    confirmed: ConfirmedEnvelopes | undefined,
    replayIsNews: boolean,
  ): Promise<Verdict> => {
    let header: EnvelopeHeader
    try {
      header = parseEnvelopeHeader(envelope)
    } catch (error) {
      return refuse(change, seq, envelope, 'damaged', String(error))
    }
    let current = source.current()
    let verdict
    for (let attempt = 0; ; attempt++) {
      try {
        verdict = open(envelope, current, confirmed)
      } catch (error) {
        const code = error instanceof CryptoError ? error.code : undefined
        if (code === 'replay' && !replayIsNews) return 'done'
        // Perhaps this device is behind: a new member, a promotion, a new phone or new keys.
        // A client-id refusal comes after the replay guard has moved, so it is final.
        const behind =
          code === 'unknown-epoch' ||
          code === 'wrong-context' ||
          (code === 'unauthorised' && !String(error).includes('client id'))
        if (behind && attempt === 0) {
          const grew = await refreshed(current)
          // Not refused on stale knowledge: it waits until the log can be fetched.
          if (grew === undefined) return { held: 'no-log' }
          if (grew) {
            current = source.current()
            continue
          }
        }
        if (code === 'unknown-epoch') return { held: 'no-key' }
        return classify(change, seq, envelope, header, error, current)
      }
      if (
        verdict.status === 'hold' &&
        (verdict.reason === 'epoch-ahead' || verdict.reason === 'log-behind') &&
        attempt === 0 &&
        (await refreshed(current))
      ) {
        current = source.current()
        continue
      }
      break
    }
    if (verdict.status === 'hold') return { held: verdict.reason }

    const { envelope: opened, accountId, notMine, devicePublicKey } = verdict
    const { kind, deviceId, epoch } = opened.header
    if (kind === 'inbox' || kind === 'details-inbox') {
      const entry = {
        seq,
        details: kind === 'details-inbox',
        accountId,
        body: opened.body,
        signed: { epoch, deviceId, devicePublicKey },
      }
      inbox.push(entry)
      ;(change.addInbox ??= []).push(entry)
      emit({ type: 'inbox', entry })
      return 'done'
    }
    // Snapshots are a cache: nothing in one is applied to the documents.
    if (kind !== 'update' && kind !== 'details-update') return 'done'

    const name = envelopeScope(kind)
    const doc = docs[name]!
    let clients: Map<number, number>
    try {
      clients = structClients(opened.body)
    } catch (error) {
      return refuse(change, seq, envelope, 'damaged', String(error), accountId)
    }
    // Every struct must be under a client id the envelope listed and this device owns.
    const sender = ownerName(devicePublicKey)
    const mine = sameBytes(devicePublicKey, ownKey)
    for (const [client, clock] of clients) {
      // Our own envelope, signed with our key, so its ids are ours. Older ids were never claimed
      // here: the first upload of a tree is the whole document, written before the engine ran.
      if (mine && opened.clientIds.includes(client) && registry.owner(name, client) === undefined) {
        registry.claim(name, ownKey, [client], [client])
      }
      const owner = registry.owner(name, client)
      if (opened.clientIds.includes(client) && owner === sender) continue
      const where = `${header.deviceId}:${kind}`
      // Not someone else's id: it continues changes this device never got.
      if (owner === undefined && Y.getState(doc.store, client) < clock) {
        warn('missing-changes', where, accountId)
        return refuse(change, seq, envelope, 'incomplete', 'continues missing changes', accountId)
      }
      warn('client-id', where, accountId)
      return refuse(
        change,
        seq,
        envelope,
        'client-id',
        'a struct under another client id',
        accountId,
      )
    }
    try {
      Y.applyUpdate(doc, opened.body, REMOTE)
    } catch (error) {
      return refuse(change, seq, envelope, 'damaged', String(error), accountId)
    }
    ;(change.docs ??= []).push({ doc: name, update: opened.body })
    emit({ type: 'applied', doc: name, accountId, notMine, createdAt: opened.createdAt })
    return 'done'
  }

  /** Tries everything that waited, in `seq` order, for as long as something moves. */
  const retryHeld = async (change: SyncWrite): Promise<void> => {
    let moved = true
    while (moved && held.size > 0) {
      moved = false
      const waiting = [...held.values()].sort((a, b) => a.seq - b.seq)
      const confirmed = confirm(waiting)
      for (const item of waiting) {
        const verdict = await accept(change, item, confirmed, true)
        if (verdict !== 'done') {
          held.set(item.seq, { ...item, reason: verdict.held })
          continue
        }
        held.delete(item.seq)
        ;(change.removeHeld ??= []).push(item.seq)
        moved = true
      }
    }
  }

  /** For envelopes of closed epochs: which of them lead to what a rotation recorded. */
  const confirm = (items: readonly { envelope: Uint8Array }[]): ConfirmedEnvelopes | undefined => {
    const { view } = source.current()
    const closed = items.filter(({ envelope }) => {
      try {
        return parseEnvelopeHeader(envelope).epoch < view.epoch
      } catch {
        return false
      }
    })
    return closed.length > 0
      ? confirmClosedEnvelopes(
          view,
          closed.map((item) => item.envelope),
        )
      : undefined
  }

  let reopenAsked = false
  const cutSeen = new Set<string>()

  /** The checks after the log changed (crypto-design §6.2). */
  const checkLog = (): void => {
    const current = source.current()
    const { view } = current
    for (const record of view.foreignKeyRecords()) {
      warn('foreign-key', String(record.seq))
    }
    for (const { kind, devicePublicKey, epoch } of guard.conflicts(view)) {
      if (sameBytes(devicePublicKey, ownKey) && !cutSeen.has(`${epoch}/${kind}`)) {
        // Others do not have what was left out, so nothing new may continue from it.
        cutSeen.add(`${epoch}/${kind}`)
        const doc = docs[envelopeScope(kind)]
        if (doc)
          doc.clientID = new Uint32Array(crypto.getRandomValues(new Uint8Array(4)).buffer)[0]!
      }
      const certificate = current.certificates
        .map(parseDeviceCertificate)
        .find((c) => sameBytes(c.devicePublicKey, devicePublicKey))
      warn('work-left-out', `${epoch}:${certificate?.deviceId}:${kind}`, certificate?.accountId)
    }
    checkedEpoch = view.epoch
    if ((current.detailsKeys !== undefined) !== hasDetails && !reopenAsked) {
      reopenAsked = true
      emit({ type: 'reopen' })
    }
  }

  const receive = (items: readonly { seq: number; envelope: Uint8Array }[], refetch: boolean) =>
    apply(async () => {
      await save()
      const change: SyncWrite = {}
      const fresh = items
        .filter((item) => (refetch || fetchAll || item.seq > head) && !held.has(item.seq))
        .sort((a, b) => a.seq - b.seq)
      const confirmed = confirm([...held.values(), ...fresh])
      for (const item of fresh) {
        const old = item.seq <= head
        // The server has it, so it leaves the outbox whatever happens next.
        const hash = envelopeHash(item.envelope)
        const own = outbox.find((entry) => sameBytes(envelopeHash(entry.envelope), hash))
        if (own) {
          outbox = outbox.filter((entry) => entry !== own)
          ;(change.removeOutbox ??= []).push(own.id)
        }
        const verdict = await accept(change, item, confirmed, !old)
        if (verdict !== 'done') {
          const waiting = { ...item, reason: verdict.held }
          held.set(item.seq, waiting)
          ;(change.addHeld ??= []).push(waiting)
        }
        head = Math.max(head, item.seq)
      }
      await retryHeld(change)
      checkLog()
      await write(change)
    })

  const membershipChanged = async (update: LogUpdate): Promise<void> => {
    await run(() => source.refresh(update))
    await apply(async () => {
      const change: SyncWrite = {}
      await retryHeld(change)
      checkLog()
      await write(change)
    })
  }

  /** Call after catching up: what is still missing is worth telling. */
  const reportMissing = () =>
    run(async () => {
      const current = source.current()
      for (const item of held.values()) {
        if (item.reason !== 'gap' && item.reason !== 'unconfirmed') continue
        const { deviceId, kind } = parseEnvelopeHeader(item.envelope)
        warn('missing-changes', `${deviceId}:${kind}`, accountOf(deviceId, current))
      }
      for (const name of DOC_NAMES) {
        if (docs[name]?.store.pendingStructs) warn('missing-changes', name)
      }
      fetchAll = false
      await write({})
    })

  /**
   * After a `work-left-out` or `history-conflict` warning has been shown: forgets the stream
   * positions and fetches everything again, so the affected streams carry on (crypto-design
   * §6.2). The documents keep what they hold. Reconnect afterwards.
   */
  const rebuild = () =>
    run(async () => {
      guard = new ReplayGuard()
      const removeHeld = [...held.keys()]
      held.clear()
      fetchAll = true
      head = 0
      await write({ removeHeld })
    })

  // --- Sending -----------------------------------------------------------------------------

  const acknowledged = (hash: Uint8Array) =>
    run(async () => {
      const own = outbox.find((entry) => sameBytes(envelopeHash(entry.envelope), hash))
      if (!own) return
      outbox = outbox.filter((entry) => entry !== own)
      await write({ removeOutbox: [own.id] })
    })

  /**
   * After `epoch-stale`, `counter`, `chain` or `role`: seals the outbox again after the heads the
   * server gave, in order, with the current keys. What this device may no longer send goes back
   * to pending, so that it does not hold up the rest. Call only once caught up, so that what the
   * server already has is no longer in the outbox. False when nothing can be sent.
   */
  const reseal = async (heads: readonly StreamHead[]): Promise<boolean> => {
    const current = await source.refresh()
    return run(async () => {
      checkLog()
      const allowed = outbox.filter((entry) => maySend(entry.kind, current))
      const refused = outbox.filter((entry) => !maySend(entry.kind, current))
      for (const kind of new Set(outbox.map((entry) => entry.kind))) {
        const server = heads.find((h) => h.kind === kind) ?? CHAIN_START
        const seen = guard.last(kind, treeId, ownKey)
        const floor = current.view.floor(current.view.epoch, ownKey, kind)
        const matches = (position: ChainState): boolean =>
          server.counter === position.counter && sameBytes(server.hash, position.hash)
        // Never write a second history: the server's head may be behind what this device saw
        // stored only when a rotation put it there.
        if (server.counter <= seen.counter && !matches(seen) && !matches(floor)) {
          warn('server-behind', `${kind}:${server.counter}`)
          await write({})
          return false
        }
        chains[kind] = { counter: server.counter, hash: server.hash }
      }
      // Updates wait as pending in case access returns. A snapshot is only a cache, and an
      // inbox item this device may not send is given up with the warning.
      const back: PendingUpdate[] = refused.flatMap((entry) =>
        entry.kind === 'update' || entry.kind === 'details-update'
          ? [{ id: entry.id, doc: envelopeScope(entry.kind), update: entry.body }]
          : [],
      )
      if (refused.length > 0) warn('cannot-send', 'access')
      outbox = allowed.map((entry) => seal(entry.kind, entry, current))
      pending.push(...back)
      await write({ replaceOutbox: outbox, addPending: back })
      return outbox.length > 0
    })
  }

  const rejected = (reason: PushRejection) =>
    run(async () => {
      warn('cannot-send', reason)
      await write({})
    })

  return {
    docs,
    treeId,
    /** The newest server sequence number received. */
    get head(): number {
      return head
    },
    /** What `hello` asks for: the server sends everything after it. */
    get since(): number {
      return fetchAll ? 0 : head
    },
    get logSeq(): number {
      return source.current().view.head.seq
    },
    flush,
    sendInbox,
    writeSnapshot,
    receive,
    membershipChanged,
    reportMissing,
    acknowledged,
    reseal,
    rejected,
    rebuild,
    subscribe: (listener: (event: ReplicaEvent) => void): (() => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /** True once the store has failed: close this replica and open a new one. */
    get stopped(): boolean {
      return broken !== undefined
    },
    /** Whether this device made changes that the store does not have yet. */
    hasUnsaved: (): boolean => unsaved.length > 0,
    /** Whether something waits for envelopes the server should have sent. */
    hasGaps: (): boolean =>
      [...held.values()].some((h) => h.reason === 'gap' || h.reason === 'unconfirmed'),
    nextOutgoing: (): OutboxEntry | undefined => outbox[0],
    outbox: (): readonly OutboxEntry[] => outbox,
    held: (): readonly HeldEnvelope[] => [...held.values()],
    quarantine: (): readonly Quarantined[] => quarantine,
    /** Every inbox item received. This device's own come in when it next connects. */
    inbox: (): readonly InboxEntry[] => inbox,
    warnings: (): Warning[] => [...warnings.values()],
    dismissWarning: (key: string): Promise<void> =>
      run(async () => {
        warnings.delete(key)
        await write({})
      }),
    /**
     * What `planRotation` needs from an owner. `complete` only when everything the server sent
     * has been opened and nothing of this device waits to be sent.
     */
    rotationInputs: () => ({
      replayGuard: guard,
      seenSeq: head,
      complete:
        held.size === 0 && outbox.length === 0 && pending.length === 0 && unsaved.length === 0,
    }),
    /** Resolves when every call made so far has finished. */
    idle: (): Promise<unknown> => run(save),
    close: async (): Promise<void> => {
      stopListening()
      await run(save)
    },
  }
}

export type Replica = Awaited<ReturnType<typeof openReplica>>
