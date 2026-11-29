/**
 * A tree's sync server in memory, with the rules the Durable Object applies (data-schema §2.4),
 * and queues that a test delivers by hand, one message at a time. It also misbehaves on request.
 */
import { CHAIN_START, envelopeHash, type ChainPosition, type EnvelopeKind } from '@tawi/crypto'
import {
  checkEnvelopePush,
  checkRotation,
  envelopeScope,
  logMembers,
  parseDeviceCertificate,
  parseEnvelopeHeader,
  parseLogEntry,
  type StreamName,
} from '@tawi/crypto/wire'
import type { ClientMessage, ServerMessage, Transport } from '../protocol'

type Stored = {
  seq: number
  envelope: Uint8Array
  kind: EnvelopeKind
  epoch: number
  counter: number
  device: string
  cutOff: boolean
}

type Link = {
  accountId: string
  deviceId: string
  /** Client to server, and server to client. */
  up: ClientMessage[]
  down: ServerMessage[]
  live: boolean
  open: boolean
  receive: (message: ServerMessage) => unknown
  closed: () => unknown
}

export type Delivery = { seq: number; envelope: Uint8Array }

const BATCH = 100

const key = (bytes: Uint8Array): string => Array.from(bytes).join(',')

export const createFakeServer = (treeId: string) => {
  const entries: Uint8Array[] = []
  const certificates = new Map<string, Uint8Array>()
  const envelopes: Stored[] = []
  const heads = new Map<string, ChainPosition>()
  const links = new Set<Link>()
  let epoch = 1
  let seq = 0

  const deviceKey = (deviceId: string): Uint8Array =>
    parseDeviceCertificate(certificates.get(deviceId)!).devicePublicKey

  const head = (device: Uint8Array, kind: EnvelopeKind): ChainPosition =>
    heads.get(`${key(device)}/${kind}`) ?? CHAIN_START

  const visible = (link: Link, stored: Stored): boolean =>
    envelopeScope(stored.kind) === 'main' ||
    logMembers(entries).get(link.accountId)?.details === true

  const logAfter = (logSeq: number): ServerMessage => ({
    type: 'log',
    entries: entries.filter((entry) => parseLogEntry(entry).seq > logSeq),
    certificates: [...certificates.values()],
  })

  const self = {
    entries,
    certificates,
    envelopes,
    get seq(): number {
      return seq
    },
    get epoch(): number {
      return epoch
    },
    /** While true, pushes are refused as during a rotation. */
    rotating: false,
    /** What a dishonest server does to a delivery: change it, drop it or repeat it. */
    deliveries: undefined as
      | ((items: Delivery[], to: { accountId: string; deviceId: string }) => Delivery[])
      | undefined,
    pushes: 0,

    /** Appends log entries that need no rotation, and tells the connected devices. */
    append(...added: Uint8Array[]): void {
      const before = entries.length
      entries.push(...added)
      const from = before === 0 ? 0 : parseLogEntry(entries[before - 1]!).seq
      for (const link of links) if (link.live) link.down.push(logAfter(from))
    },

    register(certificate: Uint8Array): void {
      certificates.set(parseDeviceCertificate(certificate).deviceId, certificate)
    },

    /** Applies a rotation as data-schema §2.4.1 says. Returns why not, if not. */
    rotate(
      rotation: { logEntries: Uint8Array[]; epoch: number },
      seenSeq: number,
      dropped: StreamName[] = [],
    ): string | undefined {
      const last = parseLogEntry(rotation.logEntries.at(-1)!).event
      if (last.type !== 'key-rotated') throw new Error('not a rotation')
      const newest = new Map<string, Stored>()
      for (const stored of envelopes) {
        if (stored.epoch === epoch && !stored.cutOff) {
          newest.set(`${stored.device}/${stored.kind}`, stored)
        }
      }
      const byKey = new Map([...certificates.keys()].map((id) => [key(deviceKey(id)), id]))
      const refusal = checkRotation(
        { seenSeq, cutoffs: last.cutoffs, dropped },
        {
          lastSeq: seq,
          epoch,
          heads: [...newest.values()].map((stored) => ({
            devicePublicKey: deviceKey(stored.device),
            kind: stored.kind,
            counter: stored.counter,
            hash: envelopeHash(stored.envelope),
          })),
          envelopeAt(devicePublicKey, kind, counter) {
            const device = byKey.get(key(devicePublicKey))
            const found = envelopes.find(
              (s) => s.device === device && s.kind === kind && s.counter === counter && !s.cutOff,
            )
            return found && { epoch: found.epoch, hash: envelopeHash(found.envelope) }
          },
        },
      )
      if (refusal) return refusal
      // Streams that had gone past their cutoff are set back to it; nothing is deleted.
      for (const stored of newest.values()) {
        const device = deviceKey(stored.device)
        const cutoff = last.cutoffs.find(
          (c) => c.kind === stored.kind && key(c.devicePublicKey) === key(device),
        )
        let back: ChainPosition = cutoff ?? CHAIN_START
        for (const other of envelopes) {
          if (other.device !== stored.device || other.kind !== stored.kind) continue
          if (other.epoch === epoch && other.counter > (cutoff?.counter ?? 0)) other.cutOff = true
          if (!cutoff && other.epoch < epoch && !other.cutOff && other.counter > back.counter) {
            back = { counter: other.counter, hash: envelopeHash(other.envelope) }
          }
        }
        heads.set(`${key(device)}/${stored.kind}`, { counter: back.counter, hash: back.hash })
      }
      epoch = rotation.epoch
      self.append(...rotation.logEntries)
      for (const link of links) {
        if (!logMembers(entries).has(link.accountId)) self.drop(link)
      }
      return undefined
    },

    /** Stores and sends an envelope without any check, as a dishonest server can. */
    inject(envelope: Uint8Array): number {
      const header = parseEnvelopeHeader(envelope)
      const stored: Stored = {
        seq: ++seq,
        envelope,
        kind: header.kind,
        epoch: header.epoch,
        counter: header.counter,
        device: header.deviceId,
        cutOff: false,
      }
      envelopes.push(stored)
      // To everyone, whatever they are entitled to.
      for (const link of links) {
        if (!link.live) continue
        link.down.push({ type: 'envelopes', items: [{ seq: stored.seq, envelope }] })
      }
      return stored.seq
    },

    drop(link: Link): void {
      if (!link.open) return
      link.open = link.live = false
      link.up.length = link.down.length = 0
      links.delete(link)
      link.closed()
    },

    /** Closes every connection, as a network failure does: queued messages are lost. */
    disconnect(deviceId?: string): void {
      for (const link of [...links]) {
        if (deviceId === undefined || link.deviceId === deviceId) self.drop(link)
      }
    },

    transport(session: { accountId: string; deviceId: string }): Transport {
      return {
        connect: async ({ message, closed }) => {
          const link: Link = {
            ...session,
            up: [],
            down: [],
            live: false,
            open: true,
            receive: message,
            closed,
          }
          links.add(link)
          return {
            send: (sent) => {
              if (!link.open) return
              link.up.push(structuredClone(sent))
              self.sent?.()
            },
            close: () => {
              link.open = link.live = false
              links.delete(link)
            },
          }
        },
      }
    },

    /** Called when a client sends, for tests that deliver automatically. */
    sent: undefined as (() => void) | undefined,

    /** How many queues have something to deliver. */
    queued(): number {
      return [...links].reduce(
        (n, l) => n + (l.up.length > 0 ? 1 : 0) + (l.down.length > 0 ? 1 : 0),
        0,
      )
    },

    /** Delivers the oldest message of one queue, chosen by number. False when all are empty. */
    async step(choose = 0): Promise<boolean> {
      const queues = [...links].flatMap((link) => [
        ...(link.up.length > 0 ? [{ link, up: true }] : []),
        ...(link.down.length > 0 ? [{ link, up: false }] : []),
      ])
      const picked = queues[choose % Math.max(queues.length, 1)]
      if (!picked) return false
      const { link, up } = picked
      if (up) handle(link, link.up.shift()!)
      else await link.receive(link.down.shift()!)
      return true
    },

    /** Delivers until nothing is left to deliver. */
    async settle(): Promise<void> {
      for (let steps = 0; await self.step(); steps++) {
        if (steps > 100_000) throw new Error('the devices never stop talking')
      }
    },
  }

  const items = (link: Link, list: Stored[]): Delivery[] => {
    const out = list
      .filter((stored) => visible(link, stored))
      .map(({ seq: at, envelope }) => ({ seq: at, envelope }))
    return self.deliveries ? self.deliveries(out, link) : out
  }

  const send = (link: Link, list: Stored[]): void => {
    const out = items(link, list)
    for (let i = 0; i < out.length; i += BATCH) {
      link.down.push({ type: 'envelopes', items: out.slice(i, i + BATCH) })
    }
  }

  const handle = (link: Link, message: ClientMessage): void => {
    if (message.type === 'hello') {
      link.down.push(logAfter(message.logSeq))
      send(
        link,
        envelopes.filter((stored) => stored.seq > message.lastSeq),
      )
      link.down.push({ type: 'caught-up', seq })
      link.live = true
      return
    }
    self.pushes++
    const { envelope } = message
    const header = parseEnvelopeHeader(envelope)
    const member = logMembers(entries).get(link.accountId)
    const device = deviceKey(link.deviceId)
    const rejection = checkEnvelopePush(header, {
      treeId,
      sessionDeviceId: link.deviceId,
      deviceRevoked: false,
      role: member?.role ?? 'viewer',
      details: member?.details ?? false,
      currentEpoch: epoch,
      last: head(device, header.kind),
      rotating: self.rotating,
      held: false,
      certified: member !== undefined,
    })
    const hash = envelopeHash(envelope)
    if (rejection) {
      const kinds = [
        ...new Set(envelopes.filter((s) => s.device === link.deviceId).map((s) => s.kind)),
      ]
      link.down.push({
        type: 'rejected',
        hash,
        reason: member ? rejection : 'role',
        heads: kinds.flatMap((kind) => (kind === 'vault' ? [] : [{ kind, ...head(device, kind) }])),
      })
      return
    }
    const stored: Stored = {
      seq: ++seq,
      envelope,
      kind: header.kind,
      epoch: header.epoch,
      counter: header.counter,
      device: link.deviceId,
      cutOff: false,
    }
    envelopes.push(stored)
    heads.set(`${key(device)}/${header.kind}`, { counter: header.counter, hash })
    link.down.push({ type: 'ack', seq, hash })
    for (const other of links) if (other.live) send(other, [stored])
  }

  return self
}

export type FakeServer = ReturnType<typeof createFakeServer>
