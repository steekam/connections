// Encrypted, signed envelopes for Yjs update batches, snapshots, inbox items and vault records
// (data-schema §2.3). Encrypt under the stream subkey, then sign header || ciphertext with the
// device key, so the server can check the signature without being able to read anything.
import { Reader, Writer, concat } from './codec'
import { fail } from './errors'
import { Format, ReservedSignPurpose, VERSION_1 } from './formats'
import { type DeviceKey, signAsDevice } from './identity'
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
  envelopeSigningMessage,
  parseEnvelope,
} from './wire'

export const MAX_CLIENT_IDS = 4096

export interface EnvelopeContent {
  authorAccountId: string
  // Milliseconds since the Unix epoch, as claimed by the author's device.
  createdAt: number
  // Yjs clientIDs whose structs the body contains (uint32 each).
  clientIds: readonly number[]
  // Opaque to this package: a merged Yjs update, a snapshot record or an inbox item.
  body: Uint8Array
}

export interface SealEnvelopeInput extends EnvelopeContent {
  kind: EnvelopeKind
  deviceId: string
  // Strictly increasing per (kind, stream, device), starting at 1. The sync package persists it.
  counter: number
}

function encodeContent(content: EnvelopeContent): Uint8Array {
  if (content.clientIds.length > MAX_CLIENT_IDS) fail('invalid-argument', 'too many clientIds')
  const writer = new Writer()
    .id(content.authorAccountId, 'authorAccountId')
    .u64(content.createdAt)
    .u32(content.clientIds.length)
  for (const clientId of content.clientIds) writer.u32(clientId)
  return writer.bytes32(content.body).finish()
}

function decodeContent(plaintext: Uint8Array): EnvelopeContent {
  const reader = new Reader(plaintext)
  const authorAccountId = reader.id()
  const createdAt = reader.u64()
  const count = reader.u32()
  if (count > MAX_CLIENT_IDS) fail('malformed', 'too many clientIds')
  const clientIds: number[] = []
  for (let i = 0; i < count; i++) clientIds.push(reader.u32())
  const body = reader.bytes32()
  reader.end()
  return { authorAccountId, createdAt, clientIds, body }
}

type EnvelopeKeys = TreeKey | VaultKey

function streamKey(key: EnvelopeKeys, kind: EnvelopeKind): Uint8Array {
  if (key instanceof TreeKey) {
    if (kind === 'vault') fail('invalid-argument', 'vault envelopes need a VaultKey')
    return treeSubkey(key, kind === 'inbox' ? 'inbox' : 'doc')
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

export interface OpenEnvelopeOptions {
  keys: TreeKeyring | VaultKey
  signer: EnvelopeSigner
  // Reject envelopes of other kinds.
  kinds?: readonly EnvelopeKind[]
  replayGuard?: ReplayGuard
}

export interface OpenedEnvelope extends EnvelopeContent {
  header: EnvelopeHeader
}

// Checks, in order: stream and kind, signer device, signature, replay counter, decryption,
// padding and author. Membership and role checks belong to the caller (crypto-design §6).
export function openEnvelope(envelope: Uint8Array, options: OpenEnvelopeOptions): OpenedEnvelope {
  const { header, headerBytes, ciphertext, signature } = parseEnvelope(envelope)
  const { keys, signer } = options
  const isTree = !(keys instanceof VaultKey)
  const expectedStream = isTree ? keys.treeId : keys.accountId
  if (header.streamId !== expectedStream) fail('wrong-context', 'stream')
  if (isTree === (header.kind === 'vault')) fail('wrong-context', 'kind')
  if (options.kinds !== undefined && !options.kinds.includes(header.kind)) {
    fail('wrong-context', 'kind')
  }
  if (header.deviceId !== signer.deviceId) fail('wrong-context', 'device')
  if (!verifyDetached(signature, envelopeSigningMessage(envelope), signer.publicKey)) {
    fail('bad-signature')
  }
  options.replayGuard?.check(header)
  const subkey = isTree
    ? streamKey(keys.require(header.epoch), header.kind)
    : streamKey(keys, header.kind)
  let content: EnvelopeContent
  try {
    const padded = aeadDecrypt(subkey, header.nonce, ciphertext, headerBytes)
    content = decodeContent(unpadBucket(padded))
    zero(padded)
  } finally {
    zero(subkey)
  }
  if (content.authorAccountId !== signer.accountId) fail('wrong-context', 'author')
  options.replayGuard?.accept(header)
  return { header, ...content }
}

// Remembers the highest counter seen per (kind, stream, device) and rejects anything not above
// it, which catches replayed and reordered envelopes. The sync package persists the state.
export class ReplayGuard {
  private readonly highest: Map<string, number>

  constructor(state: Readonly<Record<string, number>> = {}) {
    this.highest = new Map(Object.entries(state))
  }

  private static slot(header: EnvelopeHeader): string {
    return `${header.kind}/${header.streamId}/${header.deviceId}`
  }

  check(header: EnvelopeHeader): void {
    const last = this.highest.get(ReplayGuard.slot(header)) ?? 0
    if (header.counter <= last) fail('replay')
  }

  accept(header: EnvelopeHeader): void {
    this.check(header)
    this.highest.set(ReplayGuard.slot(header), header.counter)
  }

  toJSON(): Record<string, number> {
    return Object.fromEntries(this.highest)
  }
}
