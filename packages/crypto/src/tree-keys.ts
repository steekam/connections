// Per-tree symmetric keys with epochs, wrapping to member public keys, the keyring of older
// epochs, key commitments, rotation on member removal, and per-blob key sealing.
import { Reader, Writer, assertBytes, assertId, concat } from './codec'
import { fail } from './errors'
import { Format, KdfContext, label, readPrefix, writePrefix } from './formats'
import { INTERNAL, SecretHandle, reveal } from './handles'
import { type Identity, identityBoxSecret } from './identity'
import type { KeyScope } from './log-wire'
import {
  KEY_BYTES,
  NONCE_BYTES,
  aeadDecrypt,
  aeadEncrypt,
  equalBytes,
  hash,
  kdf,
  openSealed,
  seal,
  zero,
} from './primitives'
import { randomBytes } from './random'
import { type VerifiedIdentity, assertVerified } from './verified-identity'

export const MAX_EPOCH = 0xffffffff

// A tree has two keys per epoch: `main` for the tree, and `details` for the restricted fields of
// living people, held only by members allowed to see them (brief 29).
const SCOPE_CODES: Record<KeyScope, number> = { main: 1, details: 2 }

function readScope(reader: Reader): KeyScope {
  const code = reader.u8()
  if (code === SCOPE_CODES.main) return 'main'
  if (code === SCOPE_CODES.details) return 'details'
  return fail('malformed', 'unknown key scope')
}

export class TreeKey extends SecretHandle {
  readonly kind = 'tree-key'

  constructor(
    token: typeof INTERNAL,
    readonly treeId: string,
    readonly epoch: number,
    key: Uint8Array,
    readonly scope: KeyScope,
  ) {
    super(token, [key])
  }
}

function assertEpoch(epoch: number): void {
  if (!Number.isInteger(epoch) || epoch < 1 || epoch > MAX_EPOCH) fail('invalid-argument', 'epoch')
}

export function treeKeyFromBytes(
  treeId: string,
  epoch: number,
  key: Uint8Array,
  scope: KeyScope = 'main',
): TreeKey {
  assertId(treeId, 'treeId')
  assertEpoch(epoch)
  if (key.length !== KEY_BYTES) fail('malformed')
  return new TreeKey(INTERNAL, treeId, epoch, key, scope)
}

export function treeKeyBytes(key: TreeKey): Uint8Array {
  return reveal(key)
}

export function generateTreeKey(treeId: string, epoch = 1): TreeKey {
  return treeKeyFromBytes(treeId, epoch, randomBytes(KEY_BYTES))
}

export function generateDetailsKey(treeId: string, epoch = 1): TreeKey {
  return treeKeyFromBytes(treeId, epoch, randomBytes(KEY_BYTES), 'details')
}

export type TreeSubkey = 'doc' | 'inbox' | 'ref' | 'ring' | 'blob-key'

const SUBKEYS: Record<TreeSubkey, [number, string]> = {
  doc: [1, KdfContext.treeDoc],
  inbox: [2, KdfContext.treeInbox],
  ref: [3, KdfContext.treeRef],
  ring: [4, KdfContext.treeRing],
  'blob-key': [5, KdfContext.treeBlobKey],
}

export function treeSubkey(key: TreeKey, which: TreeSubkey): Uint8Array {
  const [id, context] = SUBKEYS[which]
  return kdf(reveal(key), id, context)
}

// Commitment to a tree key, published in the owner-signed KeyRotated / MemberAdded log events.
// A member checks the key they unwrapped against it, so a server cannot hand them a key of its
// own choosing (sealed boxes are anonymous).
export function treeKeyCommitment(key: TreeKey): Uint8Array {
  const message = new Writer()
    .raw(label('tree-key-commitment'))
    .u8(SCOPE_CODES[key.scope])
    .id(key.treeId, 'treeId')
    .u32(key.epoch)
    .finish()
  return hash(32, message, reveal(key))
}

function encodeWrapPlaintext(key: TreeKey): Uint8Array {
  return writePrefix(new Writer(), Format.treeKeyWrap)
    .u8(SCOPE_CODES[key.scope])
    .id(key.treeId, 'treeId')
    .u32(key.epoch)
    .fixed(reveal(key), KEY_BYTES)
    .finish()
}

function decodeWrapPlaintext(plaintext: Uint8Array): TreeKey {
  const reader = new Reader(plaintext)
  readPrefix(reader, Format.treeKeyWrap)
  const scope = readScope(reader)
  const treeId = reader.id()
  const epoch = reader.u32()
  const key = reader.fixed(KEY_BYTES)
  reader.end()
  return treeKeyFromBytes(treeId, epoch, key, scope)
}

// crypto_box_seal of the tree key, its tree id and epoch to a recipient's X25519 key.
export function wrapTreeKey(key: TreeKey, recipient: VerifiedIdentity): Uint8Array {
  assertVerified(recipient)
  const plaintext = encodeWrapPlaintext(key)
  try {
    return seal(plaintext, recipient.boxPublicKey)
  } finally {
    zero(plaintext)
  }
}

export interface UnwrapExpectation {
  treeId: string
  epoch: number
  scope?: KeyScope
  // From the owner-signed membership log (treeKeyCommitment). Required: a sealed box is anonymous,
  // so without it a server could substitute a tree key that it knows.
  commitment: Uint8Array
}

export function unwrapTreeKey(
  identity: Identity,
  wrapped: Uint8Array,
  expected: UnwrapExpectation,
): TreeKey {
  assertBytes(expected.commitment, KEY_BYTES, 'commitment')
  const plaintext = openSealed(wrapped, identity.boxPublicKey, identityBoxSecret(identity))
  let key: TreeKey
  try {
    key = decodeWrapPlaintext(plaintext)
  } finally {
    zero(plaintext)
  }
  if (
    key.treeId !== expected.treeId ||
    key.epoch !== expected.epoch ||
    key.scope !== (expected.scope ?? 'main')
  ) {
    key.dispose()
    return fail('wrong-context')
  }
  if (!equalBytes(treeKeyCommitment(key), expected.commitment)) {
    key.dispose()
    return fail('wrong-context', 'key commitment mismatch')
  }
  return key
}

// ---------------------------------------------------------------------------------------------
// Keyring: the keys of every earlier epoch, encrypted under the current epoch's ring subkey.

function copyTreeKey(key: TreeKey): TreeKey {
  return treeKeyFromBytes(key.treeId, key.epoch, new Uint8Array(reveal(key)), key.scope)
}

// A keyring owns copies of its keys, so disposing a keyring never affects the keys or the keyring
// it was built from. This matters when a rotation loses a race and is thrown away.
export class TreeKeyring {
  private readonly keys: Map<number, TreeKey>
  readonly current: TreeKey
  readonly scope: KeyScope

  constructor(
    token: typeof INTERNAL,
    readonly treeId: string,
    current: TreeKey,
    older: readonly TreeKey[],
  ) {
    if (token !== INTERNAL) fail('invalid-argument', 'keyrings are created by @tawi/crypto only')
    this.current = copyTreeKey(current)
    this.scope = current.scope
    this.keys = new Map([[current.epoch, this.current]])
    for (const key of older) {
      if (
        key.treeId !== treeId ||
        key.scope !== current.scope ||
        key.epoch >= current.epoch ||
        this.keys.has(key.epoch)
      ) {
        fail('malformed', 'bad keyring entry')
      }
      this.keys.set(key.epoch, copyTreeKey(key))
    }
  }

  get currentEpoch(): number {
    return this.current.epoch
  }

  get epochs(): number[] {
    return [...this.keys.keys()].sort((a, b) => a - b)
  }

  get(epoch: number): TreeKey | undefined {
    return this.keys.get(epoch)
  }

  require(epoch: number): TreeKey {
    const key = this.keys.get(epoch)
    if (key === undefined) return fail('unknown-epoch')
    return key
  }

  dispose(): void {
    for (const key of this.keys.values()) key.dispose()
  }
}

// A keyring holding only the given key (for example at epoch 1, or a view-mode link).
export function keyringOf(key: TreeKey): TreeKeyring {
  return new TreeKeyring(INTERNAL, key.treeId, key, [])
}

function keyringHeader(scope: KeyScope, treeId: string, epoch: number): Uint8Array {
  return writePrefix(new Writer(), Format.keyring)
    .u8(SCOPE_CODES[scope])
    .id(treeId, 'treeId')
    .u32(epoch)
    .finish()
}

export function sealKeyring(keyring: TreeKeyring): Uint8Array {
  const { current } = keyring
  const older = keyring.epochs.filter((epoch) => epoch !== current.epoch)
  const writer = new Writer().u32(older.length)
  for (const epoch of older) writer.u32(epoch).fixed(reveal(keyring.require(epoch)), KEY_BYTES)
  const plaintext = writer.finish()
  const header = keyringHeader(keyring.scope, keyring.treeId, current.epoch)
  const ringKey = treeSubkey(current, 'ring')
  try {
    const { nonce, ciphertext } = aeadEncrypt(ringKey, plaintext, header)
    return concat(header, nonce, ciphertext)
  } finally {
    zero(ringKey, plaintext)
  }
}

// The commitments of the membership log; a MembershipView is one.
export interface KeyCommitments {
  commitment(epoch: number, scope: KeyScope): Uint8Array | undefined
}

// Opens the keyring that belongs to `current` and returns a TreeKeyring holding a copy of
// `current` and every older key. It must hold exactly the epochs before the current one, each
// matching the log's commitment, so that a member helping the server cannot feed a newcomer false
// history. Disposing the keyring disposes them all, but not `current`.
export function openKeyring(
  current: TreeKey,
  sealed: Uint8Array,
  log: KeyCommitments,
): TreeKeyring {
  const reader = new Reader(sealed)
  readPrefix(reader, Format.keyring)
  if (
    readScope(reader) !== current.scope ||
    reader.id() !== current.treeId ||
    reader.u32() !== current.epoch
  ) {
    fail('wrong-context')
  }
  const header = sealed.slice(0, reader.position)
  const nonce = reader.fixed(NONCE_BYTES)
  const ringKey = treeSubkey(current, 'ring')
  let plaintext: Uint8Array
  try {
    plaintext = aeadDecrypt(ringKey, nonce, reader.rest(), header)
  } finally {
    zero(ringKey)
  }
  const older: TreeKey[] = []
  try {
    const body = new Reader(plaintext)
    const count = body.u32()
    if (count !== current.epoch - 1) fail('malformed', 'keyring must hold every earlier epoch')
    for (let i = 0; i < count; i++) {
      const epoch = body.u32()
      if (epoch !== i + 1) fail('malformed', 'keyring epochs')
      const key = treeKeyFromBytes(current.treeId, epoch, body.fixed(KEY_BYTES), current.scope)
      older.push(key)
      const commitment = log.commitment(epoch, current.scope)
      if (commitment === undefined || !equalBytes(treeKeyCommitment(key), commitment)) {
        fail('wrong-context', 'key commitment mismatch')
      }
    }
    body.end()
    return new TreeKeyring(INTERNAL, current.treeId, current, older)
  } finally {
    // The keyring holds its own copies.
    for (const key of older) key.dispose()
    zero(plaintext)
  }
}

export interface Rotation {
  keyring: TreeKeyring
  sealedKeyring: Uint8Array
  commitment: Uint8Array
  wraps: { recipientId: string; wrappedKey: Uint8Array }[]
}

// Starts epoch e+1 (crypto-design §9) for one scope; rotate the main and details keyrings together.
// `recipients` must be the remaining members of that scope (view.recipients), including the rotating owner, and must not include anyone being removed. The old keyring is left
// untouched: dispose it once the server accepts the rotation, or dispose the new one if it does not.
export function rotateTreeKey(
  keyring: TreeKeyring,
  recipients: readonly VerifiedIdentity[],
): Rotation {
  if (keyring.currentEpoch >= MAX_EPOCH) fail('invalid-argument', 'epoch overflow')
  if (recipients.length === 0) fail('invalid-argument', 'no recipients')
  const seen = new Set<string>()
  for (const recipient of recipients) {
    assertVerified(recipient)
    if (seen.has(recipient.accountId)) fail('invalid-argument', 'duplicate recipient')
    seen.add(recipient.accountId)
  }
  const next = treeKeyFromBytes(
    keyring.treeId,
    keyring.currentEpoch + 1,
    randomBytes(KEY_BYTES),
    keyring.scope,
  )
  const older = keyring.epochs.map((epoch) => keyring.require(epoch))
  const rotated = new TreeKeyring(INTERNAL, keyring.treeId, next, older)
  next.dispose()
  try {
    return {
      keyring: rotated,
      sealedKeyring: sealKeyring(rotated),
      commitment: treeKeyCommitment(rotated.current),
      wraps: recipients.map((recipient) => ({
        recipientId: recipient.accountId,
        wrappedKey: wrapTreeKey(rotated.current, recipient),
      })),
    }
  } catch (error) {
    rotated.dispose()
    throw error
  }
}

// ---------------------------------------------------------------------------------------------
// Blob keys: random per photo or document. The MediaAsset record stores the key sealed under
// the tree key, so the plaintext document never holds a raw key.

export class BlobKey extends SecretHandle {
  readonly kind = 'blob-key'
}

export function generateBlobKey(): BlobKey {
  return new BlobKey(INTERNAL, [randomBytes(KEY_BYTES)])
}

export function blobKeyBytes(key: BlobKey): Uint8Array {
  return reveal(key)
}

function blobKeyHeader(scope: KeyScope, treeId: string, blobId: string, epoch: number): Uint8Array {
  return writePrefix(new Writer(), Format.blobKey)
    .u8(SCOPE_CODES[scope])
    .id(treeId, 'treeId')
    .id(blobId, 'blobId')
    .u32(epoch)
    .finish()
}

export function sealBlobKey(treeKey: TreeKey, blobKey: BlobKey, blobId: string): Uint8Array {
  const header = blobKeyHeader(treeKey.scope, treeKey.treeId, blobId, treeKey.epoch)
  const subkey = treeSubkey(treeKey, 'blob-key')
  try {
    const { nonce, ciphertext } = aeadEncrypt(subkey, reveal(blobKey), header)
    return concat(header, nonce, ciphertext)
  } finally {
    zero(subkey)
  }
}

export function openBlobKey(keyring: TreeKeyring, sealed: Uint8Array, blobId: string): BlobKey {
  const reader = new Reader(sealed)
  readPrefix(reader, Format.blobKey)
  if (
    readScope(reader) !== keyring.scope ||
    reader.id() !== keyring.treeId ||
    reader.id() !== blobId
  ) {
    fail('wrong-context')
  }
  const epoch = reader.u32()
  const header = sealed.slice(0, reader.position)
  const nonce = reader.fixed(NONCE_BYTES)
  const subkey = treeSubkey(keyring.require(epoch), 'blob-key')
  try {
    const key = aeadDecrypt(subkey, nonce, reader.rest(), header)
    if (key.length !== KEY_BYTES) fail('malformed')
    return new BlobKey(INTERNAL, [key])
  } finally {
    zero(subkey)
  }
}
