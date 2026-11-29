// The user master key (UMK), the unlock keys that wrap it, and the keys derived from it:
// the vault key and the device-local key that encrypts IndexedDB.
import { Reader, Writer, concat } from './codec'
import { fail } from './errors'
import { Format, KdfContext, readPrefix, writePrefix } from './formats'
import { INTERNAL, SecretHandle, reveal } from './handles'
import { KEY_BYTES, NONCE_BYTES, aeadDecrypt, aeadEncrypt, kdf, zero } from './primitives'
import { randomBytes } from './random'

export class UserMasterKey extends SecretHandle {
  readonly kind = 'user-master-key'
}

export function generateUserMasterKey(): UserMasterKey {
  return new UserMasterKey(INTERNAL, [randomBytes(KEY_BYTES)])
}

export function umkFromBytes(bytes: Uint8Array): UserMasterKey {
  if (bytes.length !== KEY_BYTES) fail('malformed')
  return new UserMasterKey(INTERNAL, [bytes])
}

export function umkBytes(umk: UserMasterKey): Uint8Array {
  return reveal(umk)
}

export type UnlockMethod = 'password' | 'passkey' | 'recovery-kit' | 'social'

const METHOD_CODES: Record<UnlockMethod, number> = {
  password: 1,
  passkey: 2,
  'recovery-kit': 3,
  social: 4,
}

// A key-encryption key produced by one unlock method. It can only wrap or unwrap a UMK.
export class UnlockKey extends SecretHandle {
  readonly kind = 'unlock-key'

  constructor(
    token: typeof INTERNAL,
    readonly method: UnlockMethod,
    key: Uint8Array,
  ) {
    super(token, [key])
  }
}

export function unlockKeyFromBytes(method: UnlockMethod, key: Uint8Array): UnlockKey {
  return new UnlockKey(INTERNAL, method, key)
}

function umkWrapHeader(method: UnlockMethod, accountId: string): Uint8Array {
  return writePrefix(new Writer(), Format.umkWrap)
    .u8(METHOD_CODES[method])
    .id(accountId, 'accountId')
    .finish()
}

export function wrapUserMasterKey(
  unlockKey: UnlockKey,
  umk: UserMasterKey,
  accountId: string,
): Uint8Array {
  const header = umkWrapHeader(unlockKey.method, accountId)
  const { nonce, ciphertext } = aeadEncrypt(reveal(unlockKey), reveal(umk), header)
  return concat(header, nonce, ciphertext)
}

export function unwrapUserMasterKey(
  unlockKey: UnlockKey,
  wrapped: Uint8Array,
  accountId: string,
): UserMasterKey {
  const reader = new Reader(wrapped)
  readPrefix(reader, Format.umkWrap)
  const method = reader.u8()
  const wrappedAccount = reader.id()
  if (method !== METHOD_CODES[unlockKey.method] || wrappedAccount !== accountId) {
    fail('wrong-context')
  }
  const header = wrapped.slice(0, reader.position)
  const nonce = reader.fixed(NONCE_BYTES)
  const plaintext = aeadDecrypt(reveal(unlockKey), nonce, reader.rest(), header)
  return umkFromBytes(plaintext)
}

// ---------------------------------------------------------------------------------------------
// Vault key: encrypts the account's private vault stream (envelope kind "vault").

export class VaultKey extends SecretHandle {
  readonly kind = 'vault-key'

  constructor(
    token: typeof INTERNAL,
    readonly accountId: string,
    key: Uint8Array,
  ) {
    super(token, [key])
  }
}

export function deriveVaultKey(umk: UserMasterKey, accountId: string): VaultKey {
  return new VaultKey(INTERNAL, accountId, kdf(reveal(umk), 1, KdfContext.vault))
}

// ---------------------------------------------------------------------------------------------
// Device-local key: random per device, encrypts IndexedDB records. Stored wrapped under
// kdf(UMK, 2, "local___"); the app may wrap that ciphertext again with a non-extractable
// WebCrypto key.

export class LocalKey extends SecretHandle {
  readonly kind = 'local-key'
}

export function generateLocalKey(): LocalKey {
  return new LocalKey(INTERNAL, [randomBytes(KEY_BYTES)])
}

export const KeyWrapKind = {
  localKey: 1,
  deviceKey: 2,
} as const

type KeyWrapKindCode = (typeof KeyWrapKind)[keyof typeof KeyWrapKind]

export function wrapKey(
  kek: Uint8Array,
  kind: KeyWrapKindCode,
  contextId: string,
  secret: Uint8Array,
): Uint8Array {
  const header = writePrefix(new Writer(), Format.keyWrap)
    .u8(kind)
    .id(contextId, 'contextId')
    .finish()
  const { nonce, ciphertext } = aeadEncrypt(kek, secret, header)
  return concat(header, nonce, ciphertext)
}

export function unwrapKey(
  kek: Uint8Array,
  kind: KeyWrapKindCode,
  contextId: string,
  wrapped: Uint8Array,
): Uint8Array {
  const reader = new Reader(wrapped)
  readPrefix(reader, Format.keyWrap)
  if (reader.u8() !== kind || reader.id() !== contextId) fail('wrong-context')
  const header = wrapped.slice(0, reader.position)
  const nonce = reader.fixed(NONCE_BYTES)
  const secret = aeadDecrypt(kek, nonce, reader.rest(), header)
  if (secret.length !== KEY_BYTES) fail('malformed')
  return secret
}

export function wrapLocalKey(umk: UserMasterKey, localKey: LocalKey, deviceId: string): Uint8Array {
  const kek = kdf(reveal(umk), 2, KdfContext.wrapLocal)
  try {
    return wrapKey(kek, KeyWrapKind.localKey, deviceId, reveal(localKey))
  } finally {
    zero(kek)
  }
}

export function unwrapLocalKey(
  umk: UserMasterKey,
  wrapped: Uint8Array,
  deviceId: string,
): LocalKey {
  const kek = kdf(reveal(umk), 2, KdfContext.wrapLocal)
  try {
    return new LocalKey(INTERNAL, [unwrapKey(kek, KeyWrapKind.localKey, deviceId, wrapped)])
  } finally {
    zero(kek)
  }
}

export function localKeyBytes(localKey: LocalKey): Uint8Array {
  return reveal(localKey)
}

// Local records: AEAD under the local key, bound to a caller-chosen slot name such as
// "docs:<treeId>", so a record copied into another slot fails to decrypt.
export function encryptLocal(localKey: LocalKey, slot: string, plaintext: Uint8Array): Uint8Array {
  const header = writePrefix(new Writer(), Format.localData).str(slot, 256).finish()
  const { nonce, ciphertext } = aeadEncrypt(reveal(localKey), plaintext, header)
  return concat(header, nonce, ciphertext)
}

export function decryptLocal(localKey: LocalKey, slot: string, record: Uint8Array): Uint8Array {
  const reader = new Reader(record)
  readPrefix(reader, Format.localData)
  if (reader.str(256) !== slot) fail('wrong-context')
  const header = record.slice(0, reader.position)
  const nonce = reader.fixed(NONCE_BYTES)
  return aeadDecrypt(reveal(localKey), nonce, reader.rest(), header)
}
