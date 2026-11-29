// Encrypted, signed envelopes for Yjs update batches, snapshots, inbox items and vault records
// (data-schema §2.3). Encrypt under the stream subkey, then sign header || ciphertext with the
// device key, so the server can check the signature without being able to read anything.
// acceptance.ts decides which envelopes a client applies.
import { Reader, Writer, concat, toBase64Url } from './codec'
import { fail } from './errors'
import { Format, ReservedSignPurpose, VERSION_1 } from './formats'
import { type DeviceKey, signAsDevice } from './identity'
import type { LogHead } from './membership'
import { unpadBucket, padToBucket } from './padding'
import { aeadDecrypt, aeadEncryptWithNonce, verifyDetached, zero } from './primitives'
import { randomBytes } from './random'
import { TreeKey, type TreeKeyring, treeSubkey } from './tree-keys'
import { VaultKey } from './umk'
import { reveal } from './handles'
import {
  ENVELOPE_KIND_CODES,
  ENVELOPE_NONCE_BYTES,
  type EnvelopeHeader,
  type EnvelopeKind,
  envelopeScope,
  envelopeSigningMessage,
  parseEnvelope,
} from './wire'

export const MAX_CLIENT_IDS = 4096

// For vault records, which have no membership log.
export const NO_LOG_HEAD: LogHead = Object.freeze({ seq: 0, hash: new Uint8Array(32) })

export interface EnvelopeContent {
  authorAccountId: string
  // Milliseconds since the Unix epoch, as claimed by the author's device.
  createdAt: number
  // The membership log head the author had seen, so that readers notice a hidden entry.
  logHead: LogHead
  // Yjs clientIDs whose structs the body contains (uint32 each).
  clientIds: readonly number[]
  // The author's Yjs state vector after the change, so that readers notice missing updates. Opaque
  // to this package; may be empty.
  stateVector: Uint8Array
  // Opaque to this package: a merged Yjs update, a snapshot record or an inbox item.
  body: Uint8Array
}

export interface SealEnvelopeInput extends EnvelopeContent {
  kind: EnvelopeKind
  deviceId: string
  // Consecutive per (kind, stream, device), starting at 1. The sync package allocates and persists
  // it in one transaction before sending, sends in order from one tab, and reuses it when it seals
  // the same content again after a rejected push. The server accepts only previous + 1.
  counter: number
}

function encodeContent(content: EnvelopeContent): Uint8Array {
  if (content.clientIds.length > MAX_CLIENT_IDS) fail('invalid-argument', 'too many clientIds')
  const writer = new Writer()
    .id(content.authorAccountId, 'authorAccountId')
    .u64(content.createdAt)
    .u64(content.logHead.seq)
    .fixed(content.logHead.hash, 32)
    .u32(content.clientIds.length)
  for (const clientId of content.clientIds) writer.u32(clientId)
  return writer.bytes32(content.stateVector).bytes32(content.body).finish()
}

function decodeContent(plaintext: Uint8Array): EnvelopeContent {
  const reader = new Reader(plaintext)
  const authorAccountId = reader.id()
  const createdAt = reader.u64()
  const logHead = { seq: reader.u64(), hash: reader.fixed(32) }
  const count = reader.u32()
  if (count > MAX_CLIENT_IDS) fail('malformed', 'too many clientIds')
  const clientIds: number[] = []
  for (let i = 0; i < count; i++) clientIds.push(reader.u32())
  const stateVector = reader.bytes32()
  const body = reader.bytes32()
  reader.end()
  return { authorAccountId, createdAt, logHead, clientIds, stateVector, body }
}

type EnvelopeKeys = TreeKey | VaultKey

function streamKey(key: EnvelopeKeys, kind: EnvelopeKind): Uint8Array {
  if (key instanceof TreeKey) {
    if (kind === 'vault') fail('invalid-argument', 'vault envelopes need a VaultKey')
    if (key.scope !== envelopeScope(kind)) fail('invalid-argument', 'wrong key for this kind')
    return treeSubkey(key, kind.endsWith('inbox') ? 'inbox' : 'doc')
  }
  if (kind !== 'vault') fail('invalid-argument', 'tree envelopes need a TreeKey')
  return reveal(key).slice()
}

export function sealEnvelope(
  key: EnvelopeKeys,
  deviceKey: DeviceKey,
  input: SealEnvelopeInput,
): Uint8Array {
  if (!Number.isSafeInteger(input.counter) || input.counter < 1) fail('invalid-argument', 'counter')
  const isTree = key instanceof TreeKey
  const header = new Writer()
    .u8(Format.envelope)
    .u8(VERSION_1)
    .u8(ENVELOPE_KIND_CODES[input.kind])
    .u8(0)
    .id(isTree ? key.treeId : key.accountId, 'streamId')
    .id(input.deviceId, 'deviceId')
    .u32(isTree ? key.epoch : 0)
    .u64(input.counter)
    .fixed(randomBytes(ENVELOPE_NONCE_BYTES), ENVELOPE_NONCE_BYTES)
    .finish()
  const nonce = header.slice(header.length - ENVELOPE_NONCE_BYTES)
  const subkey = streamKey(key, input.kind)
  const padded = padToBucket(encodeContent(input))
  let ciphertext: Uint8Array
  try {
    ciphertext = aeadEncryptWithNonce(subkey, nonce, padded, header)
  } finally {
    zero(subkey, padded)
  }
  const signed = concat(header, ciphertext)
  return concat(signed, signAsDevice(deviceKey, ReservedSignPurpose.envelope, signed))
}

export interface EnvelopeSigner {
  deviceId: string
  // The device's Ed25519 key, taken from a device certificate the caller has already verified.
  publicKey: Uint8Array
  accountId: string
}

export interface DecryptEnvelopeOptions {
  keys: TreeKeyring | VaultKey
  // The details keyring, for the details kinds.
  detailsKeys?: TreeKeyring
  signer: EnvelopeSigner
  // The kinds this channel expects. Anything else is rejected: a viewer may send inbox items, which
  // must never be applied to the document.
  kinds: readonly EnvelopeKind[]
}

export interface OpenEnvelopeOptions extends DecryptEnvelopeOptions {
  replayGuard: ReplayGuard
}

export interface OpenedEnvelope extends EnvelopeContent {
  header: EnvelopeHeader
}

// Checks stream and kind, signer device, signature, decryption, padding and author. Not exported
// from the package: openTreeEnvelope and openVaultEnvelope add the membership, replay and
// ownership checks.
export function decryptEnvelope(
  envelope: Uint8Array,
  options: DecryptEnvelopeOptions,
): OpenedEnvelope {
  const { header, headerBytes, ciphertext, signature } = parseEnvelope(envelope)
  const { keys, detailsKeys, signer } = options
  const isTree = !(keys instanceof VaultKey)
  const expectedStream = isTree ? keys.treeId : keys.accountId
  if (header.streamId !== expectedStream) fail('wrong-context', 'stream')
  if (isTree === (header.kind === 'vault')) fail('wrong-context', 'kind')
  if (!options.kinds.includes(header.kind)) fail('wrong-context', 'kind')
  if (header.deviceId !== signer.deviceId) fail('wrong-context', 'device')
  if (!verifyDetached(signature, envelopeSigningMessage(envelope), signer.publicKey)) {
    fail('bad-signature')
  }
  let subkey: Uint8Array
  if (isTree) {
    const ring = envelopeScope(header.kind) === 'details' ? detailsKeys : keys
    if (ring === undefined) return fail('unknown-epoch', 'no details key')
    subkey = streamKey(ring.require(header.epoch), header.kind)
  } else {
    subkey = streamKey(keys, header.kind)
  }
  let content: EnvelopeContent
  try {
    const padded = aeadDecrypt(subkey, header.nonce, ciphertext, headerBytes)
    content = decodeContent(unpadBucket(padded))
    zero(padded)
  } finally {
    zero(subkey)
  }
  if (content.authorAccountId !== signer.accountId) fail('wrong-context', 'author')
  return { header, ...content }
}

export function openEnvelope(envelope: Uint8Array, options: OpenEnvelopeOptions): OpenedEnvelope {
  const opened = decryptEnvelope(envelope, options)
  options.replayGuard.accept(opened.header, options.signer.publicKey)
  return opened
}

// Counters are consecutive per (kind, stream, signing key), so a reader notices a replayed, a
// reordered and a withheld envelope. A `gap` means one is missing: fetch again before warning.
// Snapshots are the exception, because a reader fetches only the newest ones: they need only rise.
// The sync package persists the state.
export class ReplayGuard {
  private readonly highest: Map<string, number>

  constructor(state: Readonly<Record<string, number>> = {}) {
    this.highest = new Map(Object.entries(state))
  }

  private static slot(kind: EnvelopeKind, streamId: string, signerPublicKey: Uint8Array): string {
    return `${kind}/${streamId}/${toBase64Url(signerPublicKey)}`
  }

  // The highest counter accepted, or 0.
  last(kind: EnvelopeKind, streamId: string, signerPublicKey: Uint8Array): number {
    return this.highest.get(ReplayGuard.slot(kind, streamId, signerPublicKey)) ?? 0
  }

  check(header: EnvelopeHeader, signerPublicKey: Uint8Array): void {
    const last = this.last(header.kind, header.streamId, signerPublicKey)
    if (header.counter <= last) fail('replay')
    if (!header.kind.endsWith('snapshot') && header.counter > last + 1) fail('gap')
  }

  accept(header: EnvelopeHeader, signerPublicKey: Uint8Array): void {
    this.check(header, signerPublicKey)
    this.highest.set(
      ReplayGuard.slot(header.kind, header.streamId, signerPublicKey),
      header.counter,
    )
  }

  // Raises a counter without seeing the envelopes: to the counters a snapshot covers, or past a gap
  // after the person has been warned. It never lowers one.
  advanceTo(
    kind: EnvelopeKind,
    streamId: string,
    signerPublicKey: Uint8Array,
    counter: number,
  ): void {
    if (counter <= this.last(kind, streamId, signerPublicKey)) return
    this.highest.set(ReplayGuard.slot(kind, streamId, signerPublicKey), counter)
  }

  toJSON(): Record<string, number> {
    return Object.fromEntries(this.highest)
  }
}
