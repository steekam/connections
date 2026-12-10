/**
 * What the engine keeps on the device between sessions, for one tree. The app implements it over
 * IndexedDB and encrypts every value with the local key: the pending and outbox entries hold
 * plaintext updates.
 */
import type { EnvelopeKind, ReplayGuardState } from '@tawi/crypto'
import type { DocName } from '../doc'
import type { Warning } from './warnings'

/** A local update not yet sealed. */
export type PendingUpdate = { id: string; doc: DocName; update: Uint8Array }

/** An envelope waiting for the server, with what is needed to seal it again. */
export type OutboxEntry = {
  id: string
  kind: EnvelopeKind
  envelope: Uint8Array
  body: Uint8Array
  clientIds: number[]
  stateVector: Uint8Array
  createdAt: number
}

/** Received and not applicable yet. */
export type HeldEnvelope = { seq: number; envelope: Uint8Array; reason: string }

export type QuarantineReason =
  /** Bytes that do not verify, decrypt or parse. */
  | 'damaged'
  | 'replayed'
  /** Another history of the author's stream than the one this device holds. */
  | 'rewritten'
  | 'not-allowed'
  /** Writes under a Yjs client id that is not the sender's. */
  | 'client-id'
  /** The author saw another membership log. */
  | 'fork'
  /** Builds on changes this device never got. */
  | 'incomplete'

/** An envelope that was refused. Kept, never dropped, so it can be looked at. */
export type Quarantined = {
  seq: number
  envelope: Uint8Array
  reason: QuarantineReason
  detail: string
  accountId?: string
  at: number
}

/** A verified inbox item (a suggestion, review or withdrawal), still encoded. */
export type InboxEntry = {
  seq: number
  details: boolean
  accountId: string
  body: Uint8Array
  /** What it was signed with, to check that it still speaks for the account. Older rows lack it. */
  signed?: { epoch: number; deviceId: string; devicePublicKey: Uint8Array }
}

export type ChainState = { counter: number; hash: Uint8Array }

export type SyncState = {
  /** The newest server sequence number received. */
  head: number
  guard: ReplayGuardState
  /** `ClientIdRegistry` state. */
  clientIds: Record<string, string>
  /** Where each stream this device writes stands, sealed envelopes included. */
  chains: Partial<Record<EnvelopeKind, ChainState>>
  /** The log epoch `ReplayGuard.conflicts` was last run for. */
  checkedEpoch: number
  warnings: Warning[]
  /** Whether this device had details access: if it gains it, everything is fetched again. */
  details: boolean
}

export type StoredSync = {
  state?: SyncState
  /** Updates that rebuild each document, oldest first. */
  docs: Record<DocName, Uint8Array[]>
  pending: PendingUpdate[]
  /** In the order to send. */
  outbox: OutboxEntry[]
  held: HeldEnvelope[]
  quarantine: Quarantined[]
  inbox: InboxEntry[]
}

export type SyncWrite = {
  state?: SyncState
  docs?: { doc: DocName; update: Uint8Array }[]
  addPending?: PendingUpdate[]
  removePending?: string[]
  /** Appended after what is there. */
  addOutbox?: OutboxEntry[]
  removeOutbox?: string[]
  /** The whole outbox, sealed again. */
  replaceOutbox?: OutboxEntry[]
  addHeld?: HeldEnvelope[]
  /** By `seq`, applied before `addHeld`. */
  removeHeld?: number[]
  addQuarantine?: Quarantined[]
  addInbox?: InboxEntry[]
}

export type SyncStore = {
  load: () => Promise<StoredSync>
  /** All of it or none of it: one IndexedDB transaction. */
  write: (change: SyncWrite) => Promise<void>
}

const empty = (): StoredSync => ({
  docs: { main: [], details: [] },
  pending: [],
  outbox: [],
  held: [],
  quarantine: [],
  inbox: [],
})

/** For tests and tools. Keeps copies, as a database would. */
export const memoryStore = (): SyncStore => {
  const data = empty()
  return {
    load: async () => structuredClone(data),
    write: async (change) => {
      const copy = structuredClone(change)
      if (copy.state) data.state = copy.state
      for (const { doc, update } of copy.docs ?? []) data.docs[doc].push(update)
      const without = <T, K>(list: T[], keys: readonly K[] | undefined, of: (item: T) => K): T[] =>
        keys ? list.filter((item) => !keys.includes(of(item))) : list
      data.pending = without(data.pending, copy.removePending, (p) => p.id)
      data.pending.push(...(copy.addPending ?? []))
      data.outbox = without(copy.replaceOutbox ?? data.outbox, copy.removeOutbox, (e) => e.id)
      data.outbox.push(...(copy.addOutbox ?? []))
      data.held = without(data.held, copy.removeHeld, (h) => h.seq)
      data.held.push(...(copy.addHeld ?? []))
      data.quarantine.push(...(copy.addQuarantine ?? []))
      data.inbox.push(...(copy.addInbox ?? []))
    },
  }
}
