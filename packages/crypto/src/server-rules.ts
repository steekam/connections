// What the sync server checks beyond a single push (data-schema §2.4 and §2.6). Pure code, no
// libsodium and no secrets: re-exported by `@tawi/crypto/wire`. WP-09 builds the Durable Object on
// these.
import { type Cutoff, type EnvelopeKind, sameBytes } from './log-wire'

export type RotationRejection = 'unseen-envelopes' | 'unknown-cutoff'

// Before the Durable Object applies a rotation. The caller holds pushes back from this check until
// the rotation is committed or refused.
export function checkRotation(
  rotation: {
    // The last sequence number the rotating owner had processed.
    seenSeq: number
    // From the `key rotated` entry.
    cutoffs: readonly Cutoff[]
  },
  stored: {
    // The last sequence number the server has assigned in this tree.
    lastSeq: number
    // The epoch being closed.
    epoch: number
    // The stored envelope with this counter, if any.
    envelopeAt(
      devicePublicKey: Uint8Array,
      kind: EnvelopeKind,
      counter: number,
    ): { epoch: number; hash: Uint8Array } | undefined
  },
): RotationRejection | undefined {
  // Anything accepted after the owner last looked would be cut off without anyone seeing it.
  if (rotation.seenSeq !== stored.lastSeq) return 'unseen-envelopes'
  // A cutoff that names no stored envelope would make readers hold that stream for good.
  for (const { devicePublicKey, kind, counter, hash } of rotation.cutoffs) {
    const envelope = stored.envelopeAt(devicePublicKey, kind, counter)
    if (envelope?.epoch !== stored.epoch || !sameBytes(envelope.hash, hash)) return 'unknown-cutoff'
  }
  return undefined
}

export const TRUSTEE_CANCELLATIONS = 2

// Whether a trusted-relative recovery request is cancelled. Any device of the account stops it
// alone; trustees need two, so that one faulty or coerced trustee cannot block recovery for good.
export function recoveryCancelled(cancellations: {
  byAccountDevice: boolean
  // Trustees of the request's set who cancelled.
  trusteeIds: readonly string[]
}): boolean {
  const { byAccountDevice, trusteeIds } = cancellations
  return byAccountDevice || new Set(trusteeIds).size >= TRUSTEE_CANCELLATIONS
}

export interface StoredEnvelope {
  seq: number
  kind: EnvelopeKind
  // Any stable name for the signing device.
  device: string
  counter: number
}

export interface StoredSnapshot {
  kind: 'snapshot' | 'details-snapshot'
  coversSeq: number
  receivedAt: number
  // The account that pushed it was an owner when the server accepted it.
  byOwner: boolean
}

export const UPDATE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000

// The updates the server may delete. Only an owner's snapshot lets anything go: an editor's could
// drop another member's words and have the originals pruned. The newest envelope of every stream
// stays, so that an owner can always record where each stream ends. Inbox items never go.
export function prunableUpdates(
  envelopes: readonly StoredEnvelope[],
  snapshots: readonly StoredSnapshot[],
  now: number,
): number[] {
  const bound = (kind: StoredSnapshot['kind']): number =>
    Math.max(
      0,
      ...snapshots
        .filter((s) => s.kind === kind && s.byOwner && now - s.receivedAt >= UPDATE_RETENTION_MS)
        .map((s) => s.coversSeq),
    )
  const bounds = new Map<EnvelopeKind, number>([
    ['update', bound('snapshot')],
    ['details-update', bound('details-snapshot')],
  ])
  const newest = new Map<string, number>()
  for (const { kind, device, counter } of envelopes) {
    const stream = `${device}/${kind}`
    newest.set(stream, Math.max(counter, newest.get(stream) ?? 0))
  }
  return envelopes
    .filter(
      ({ seq, kind, device, counter }) =>
        seq <= (bounds.get(kind) ?? 0) && counter < newest.get(`${device}/${kind}`)!,
    )
    .map(({ seq }) => seq)
}
