/**
 * Snapshots are a cache (brief 32): a new device may show one while it fetches every update.
 * Nothing in a snapshot is applied to the documents it syncs, and nothing in it, counters and
 * client-id owners included, reaches the acceptance rules.
 */
import { ClientIdRegistry, openTreeEnvelope, parseEnvelopeHeader, ReplayGuard } from '@tawi/crypto'
import * as Y from 'yjs'
import type { Membership } from './replica'

const VERSION = 1

const transform = async (
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> => {
  const piped = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(stream)
  return new Uint8Array(await new Response(piped).arrayBuffer())
}

/** u8 version, u64 coversSeq, then the deflated document state. */
export const encodeSnapshotBody = async (doc: Y.Doc, coversSeq: number): Promise<Uint8Array> => {
  const state = await transform(Y.encodeStateAsUpdate(doc), new CompressionStream('deflate-raw'))
  const body = new Uint8Array(9 + state.length)
  body[0] = VERSION
  new DataView(body.buffer).setBigUint64(1, BigInt(coversSeq))
  body.set(state, 9)
  return body
}

export type SnapshotPreview = {
  /** A document of its own, to show and then throw away. */
  doc: Y.Doc
  coversSeq: number
  accountId: string
  /** Prefer snapshots made by owners. */
  fromOwner: boolean
}

/**
 * Verifies a snapshot envelope and opens it for display. Undefined when it cannot be checked
 * (for example one sealed before a rotation) or is not one.
 */
export const openSnapshot = async (
  envelope: Uint8Array,
  membership: Membership,
): Promise<SnapshotPreview | undefined> => {
  const { kind } = parseEnvelopeHeader(envelope)
  if (kind !== 'snapshot' && kind !== 'details-snapshot') return undefined
  const guard = new ReplayGuard()
  const verdict = openTreeEnvelope(envelope, {
    view: membership.view,
    keys: membership.keys,
    ...(membership.detailsKeys ? { detailsKeys: membership.detailsKeys } : {}),
    certificates: membership.certificates,
    kinds: [kind],
    // Thrown away afterwards, so that the snapshot moves nothing.
    replayGuard: guard,
    clientIds: new ClientIdRegistry(),
    startingClientIds: () => [],
  })
  if (verdict.status !== 'accepted') return undefined
  const { body } = verdict.envelope
  if (body.length < 9 || body[0] !== VERSION) return undefined
  const coversSeq = Number(new DataView(body.buffer, body.byteOffset + 1, 8).getBigUint64(0))
  const doc = new Y.Doc()
  Y.applyUpdate(doc, await transform(body.slice(9), new DecompressionStream('deflate-raw')))
  return { doc, coversSeq, accountId: verdict.accountId, fromOwner: verdict.role === 'owner' }
}
