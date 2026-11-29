// Encrypted, signed envelopes for Yjs update batches, snapshots, inbox items and vault records
// (data-schema §2.3). Encrypt under the stream subkey, then sign header || ciphertext with the
// device key, so the server can check the signature without being able to read anything. Each
// header carries the hash of the previous envelope of the same kind from the same device, so a
// stream cannot be rewritten once someone has recorded where it ended. acceptance.ts decides which
// envelopes a client applies.
import { Reader, Writer, concat, fromBase64Url, toBase64Url } from './codec'
import { fail } from './errors'
import { Format, ReservedSignPurpose, VERSION_1, label } from './formats'
import { type DeviceKey, signAsDevice } from './identity'
import type { LogHead } from './membership'
import { unpadBucket, padToBucket } from './padding'
import {
  aeadDecrypt,
  aeadEncryptWithNonce,
  equalBytes,
  sha512,
  verifyDetached,
  zero,
} from './primitives'
import { randomBytes } from './random'
import { TreeKey, type TreeKeyring, treeSubkey } from './tree-keys'
import { VaultKey } from './umk'
import { reveal } from './handles'
import {
  CHAIN_START,
  type ChainPosition,
  type Cutoff,
  type KeyScope,
  envelopeScope,
} from './log-wire'
import {
  ENVELOPE_KIND_CODES,
  ENVELOPE_NONCE_BYTES,
  type EnvelopeHeader,
  type EnvelopeKind,
  envelopeSigningMessage,
  parseEnvelope,
} from './wire'

export const MAX_CLIENT_IDS = 4096

// For vault records, which have no membership log.
export const NO_LOG_HEAD: LogHead = Object.freeze({ seq: 0, hash: new Uint8Array(32) })

// What the next envelope of the same stream carries as `prevHash`.
export function envelopeHash(envelope: Uint8Array): Uint8Array {
  return sha512(concat(label('envelope-hash'), envelope)).slice(0, 32)
}

// Where a stream stands after this envelope: pass it as `after` to seal the next one.
export function chainPositionOf(envelope: Uint8Array): ChainPosition {
  return { counter: parseEnvelope(envelope).header.counter, hash: envelopeHash(envelope) }
}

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
  // The previous envelope of this (kind, stream, device), or CHAIN_START: the new one gets the next
  // counter and that envelope's hash. The sync package persists the new position
  // (chainPositionOf) in one transaction before sending and sends in order from one tab. The server
  // accepts only an envelope that follows the last one it stored.
  after: Readonly<ChainPosition>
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
  const { after } = input
  const counter = after.counter + 1
  if (!Number.isSafeInteger(counter) || counter < 1) fail('invalid-argument', 'counter')
  if ((counter === 1) !== equalBytes(after.hash, CHAIN_START.hash)) {
    fail('invalid-argument', 'the previous hash does not fit the counter')
  }
  const isTree = key instanceof TreeKey
  const header = new Writer()
    .u8(Format.envelope)
    .u8(VERSION_1)
    .u8(ENVELOPE_KIND_CODES[input.kind])
    .u8(0)
    .id(isTree ? key.treeId : key.accountId, 'streamId')
    .id(input.deviceId, 'deviceId')
    .u32(isTree ? key.epoch : 0)
    .u64(counter)
    .fixed(after.hash, 32)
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

// Seals several envelopes of one stream, each following the one before. Use it to seal an outbox
// again after `epoch-stale`: changing one envelope changes every later `prevHash`.
export function sealChain(
  key: EnvelopeKeys,
  deviceKey: DeviceKey,
  after: Readonly<ChainPosition>,
  inputs: readonly Omit<SealEnvelopeInput, 'after'>[],
): Uint8Array[] {
  let position = after
  return inputs.map((input) => {
    const envelope = sealEnvelope(key, deviceKey, { ...input, after: position })
    position = chainPositionOf(envelope)
    return envelope
  })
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

// Checks stream and kind, then decrypts and unpads. It proves nothing about who wrote: the caller
// has verified the signature, or goes on to call decryptEnvelope.
export function readEnvelopeContent(
  envelope: Uint8Array,
  options: Omit<DecryptEnvelopeOptions, 'signer'>,
): OpenedEnvelope {
  const { header, headerBytes, ciphertext } = parseEnvelope(envelope)
  const { keys, detailsKeys, kinds } = options
  const isTree = !(keys instanceof VaultKey)
  const expectedStream = isTree ? keys.treeId : keys.accountId
  if (header.streamId !== expectedStream) fail('wrong-context', 'stream')
  if (isTree === (header.kind === 'vault')) fail('wrong-context', 'kind')
  if (!kinds.includes(header.kind)) fail('wrong-context', 'kind')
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
  return { header, ...content }
}

// Checks signer device, signature, decryption, padding and author, besides the above. Not exported
// from the package: openTreeEnvelope and openVaultEnvelope add the membership, replay and
// ownership checks.
export function decryptEnvelope(
  envelope: Uint8Array,
  options: DecryptEnvelopeOptions,
): OpenedEnvelope {
  const { header, signature } = parseEnvelope(envelope)
  const { signer } = options
  if (header.deviceId !== signer.deviceId) fail('wrong-context', 'device')
  if (!verifyDetached(signature, envelopeSigningMessage(envelope), signer.publicKey)) {
    fail('bad-signature')
  }
  const opened = readEnvelopeContent(envelope, options)
  if (opened.authorAccountId !== signer.accountId) fail('wrong-context', 'author')
  return opened
}

export function openEnvelope(envelope: Uint8Array, options: OpenEnvelopeOptions): OpenedEnvelope {
  const opened = decryptEnvelope(envelope, options)
  options.replayGuard.accept(opened.header, options.signer.publicKey, envelopeHash(envelope))
  return opened
}

// The newest envelope accepted from one stream, and the epoch it was sealed in.
export interface StreamPosition extends ChainPosition {
  epoch: number
}

export interface ReplayGuardState {
  // By `kind/streamId/base64url(signing key)`; the hash is base64url.
  streams: Record<string, { counter: number; epoch: number; hash: string }>
  // The newest envelope accepted from each stream in each epoch, under the same keys.
  epochs: Record<string, Record<string, { counter: number; hash: string }>>
  // Documents this reader loaded from a snapshot.
  fromSnapshot: KeyScope[]
}

// Counters are consecutive and chained per (kind, stream, signing key), so a reader notices a
// replayed, a reordered, a withheld and a rewritten envelope. A `gap` means one is missing: fetch
// again before warning. `broken-chain` means this reader holds another history of the stream than
// the author wrote: warn, and rebuild the document with a fresh guard. Snapshots need only rise,
// because a reader fetches only the newest ones.
//
// Everything in here comes from envelopes the reader verified itself. Nothing may be copied into it
// from a snapshot's contents or from the server. The sync package persists it.
export class ReplayGuard {
  private readonly streams = new Map<string, StreamPosition>()
  private readonly epochs = new Map<string, Map<number, ChainPosition>>()
  private readonly fromSnapshot: Set<KeyScope>

  constructor(state?: ReplayGuardState) {
    this.fromSnapshot = new Set(state?.fromSnapshot)
    for (const [slot, { counter, epoch, hash }] of Object.entries(state?.streams ?? {})) {
      this.streams.set(slot, { counter, epoch, hash: fromBase64Url(hash) })
    }
    for (const [slot, epochs] of Object.entries(state?.epochs ?? {})) {
      this.epochs.set(
        slot,
        new Map(
          Object.entries(epochs).map(([epoch, { counter, hash }]) => [
            Number(epoch),
            { counter, hash: fromBase64Url(hash) },
          ]),
        ),
      )
    }
  }

  private static slot(kind: EnvelopeKind, streamId: string, signerPublicKey: Uint8Array): string {
    return `${kind}/${streamId}/${toBase64Url(signerPublicKey)}`
  }

  // The newest envelope accepted, or counter 0.
  last(kind: EnvelopeKind, streamId: string, signerPublicKey: Uint8Array): StreamPosition {
    const position = this.streams.get(ReplayGuard.slot(kind, streamId, signerPublicKey))
    return position === undefined
      ? { ...CHAIN_START, hash: new Uint8Array(32), epoch: 0 }
      : { ...position, hash: new Uint8Array(position.hash) }
  }

  // Call when the reader loads a document from a snapshot and so never sees the earlier updates:
  // each update stream of that document may then begin at whatever envelope comes first. The
  // membership log still bounds where that can be (acceptance.ts), and from there the chain holds.
  // Other streams (inbox items are never covered by a snapshot) still start at 1.
  startFromSnapshot(scope: KeyScope): void {
    this.fromSnapshot.add(scope)
  }

  check(header: EnvelopeHeader, signerPublicKey: Uint8Array): void {
    const last = this.last(header.kind, header.streamId, signerPublicKey)
    if (header.counter <= last.counter) fail('replay')
    if (header.counter === last.counter + 1) {
      if (!equalBytes(header.prevHash, last.hash)) fail('broken-chain')
      return
    }
    if (header.kind.endsWith('snapshot')) return
    const begins =
      last.counter === 0 &&
      header.kind.endsWith('update') &&
      this.fromSnapshot.has(envelopeScope(header.kind))
    if (!begins) fail('gap')
  }

  accept(header: EnvelopeHeader, signerPublicKey: Uint8Array, hash: Uint8Array): void {
    this.check(header, signerPublicKey)
    const slot = ReplayGuard.slot(header.kind, header.streamId, signerPublicKey)
    const position = { counter: header.counter, hash: new Uint8Array(hash) }
    this.streams.set(slot, { ...position, epoch: header.epoch })
    const epochs = this.epochs.get(slot) ?? new Map<number, ChainPosition>()
    this.epochs.set(slot, epochs.set(header.epoch, position))
  }

  // Gives up on the envelopes before this one, only after the person has been warned that they are
  // lost. It never goes back.
  skipTo(header: EnvelopeHeader, signerPublicKey: Uint8Array): void {
    const last = this.last(header.kind, header.streamId, signerPublicKey)
    if (header.counter - 1 <= last.counter) return
    this.streams.set(ReplayGuard.slot(header.kind, header.streamId, signerPublicKey), {
      counter: header.counter - 1,
      epoch: 0,
      hash: new Uint8Array(header.prevHash),
    })
  }

  // Streams in which this reader accepted something the log's rotations did not record: the author
  // wrote two histories and the server showed this reader the other one, or a rotation left the
  // stream out or cut it short (review 3, H1), and then new devices refuse what this one holds.
  // Check after every rotation. If any, warn the person and keep what this device holds; only then
  // rebuild the document with a fresh guard.
  conflicts(log: {
    treeId: string
    // The current epoch. Every earlier one is closed.
    epoch: number
    cutoffs(): (Cutoff & { epoch: number })[]
  }): { kind: EnvelopeKind; devicePublicKey: Uint8Array; epoch: number }[] {
    const found = new Map<
      string,
      { kind: EnvelopeKind; devicePublicKey: Uint8Array; epoch: number }
    >()
    const report = (kind: EnvelopeKind, devicePublicKey: Uint8Array, epoch: number): void => {
      found.set(`${epoch}/${kind}/${toBase64Url(devicePublicKey)}`, {
        kind,
        devicePublicKey,
        epoch,
      })
    }
    const cutoffs = log.cutoffs()
    const recorded = new Map(
      cutoffs.map((cutoff) => [
        `${cutoff.epoch}/${ReplayGuard.slot(cutoff.kind, log.treeId, cutoff.devicePublicKey)}`,
        cutoff,
      ]),
    )
    // Everything accepted in a closed epoch must lie at or before that epoch's cutoff.
    for (const [slot, epochs] of this.epochs) {
      const [kind, stream, key] = slot.split('/') as [EnvelopeKind, string, string]
      if (stream !== log.treeId) continue
      for (const [epoch, position] of epochs) {
        if (epoch >= log.epoch) continue
        const cutoff = recorded.get(`${epoch}/${slot}`)
        if (cutoff === undefined || position.counter > cutoff.counter) {
          report(kind, fromBase64Url(key), epoch)
        }
      }
    }
    // And where the reader holds the very counter a rotation recorded, it must be that envelope.
    for (const { epoch, kind, devicePublicKey, counter, hash } of cutoffs) {
      const slot = ReplayGuard.slot(kind, log.treeId, devicePublicKey)
      const held = [this.last(kind, log.treeId, devicePublicKey)].concat(
        [...(this.epochs.get(slot)?.values() ?? [])].map((one) => ({ ...one, epoch })),
      )
      if (held.some((one) => one.counter === counter && !equalBytes(one.hash, hash))) {
        report(kind, devicePublicKey, epoch)
      }
    }
    return [...found.values()]
  }

  // The streams of one tree whose newest accepted envelope was sealed in `epoch`.
  streamsOf(
    streamId: string,
    epoch: number,
  ): (StreamPosition & { kind: EnvelopeKind; devicePublicKey: Uint8Array })[] {
    return [...this.streams]
      .filter(([, position]) => position.epoch === epoch)
      .map(([slot, position]) => {
        const [kind, stream, key] = slot.split('/') as [EnvelopeKind, string, string]
        return { stream, kind, devicePublicKey: fromBase64Url(key), ...position }
      })
      .filter((entry) => entry.stream === streamId)
      .map(({ kind, devicePublicKey, counter, epoch: sealed, hash }) => ({
        kind,
        devicePublicKey,
        counter,
        epoch: sealed,
        hash: new Uint8Array(hash),
      }))
  }

  toJSON(): ReplayGuardState {
    return {
      streams: Object.fromEntries(
        [...this.streams].map(([slot, { counter, epoch, hash }]) => [
          slot,
          { counter, epoch, hash: toBase64Url(hash) },
        ]),
      ),
      epochs: Object.fromEntries(
        [...this.epochs].map(([slot, epochs]) => [
          slot,
          Object.fromEntries(
            [...epochs].map(([epoch, { counter, hash }]) => [
              epoch,
              { counter, hash: toBase64Url(hash) },
            ]),
          ),
        ]),
      ),
      fromSnapshot: [...this.fromSnapshot],
    }
  }
}
