// Thin wrappers over libsodium. Every other module reaches libsodium through here.
import { fail } from './errors'
import { randomBytes } from './random'
import { sodium } from './sodium'

export const KEY_BYTES = 32
export const NONCE_BYTES = 24
export const AEAD_TAG_BYTES = 16
export const SIGNATURE_BYTES = 64
export const PUBLIC_KEY_BYTES = 32
export const SEALED_BOX_OVERHEAD = 48

// XChaCha20-Poly1305 with a random 24-byte nonce.
export function aeadEncrypt(
  key: Uint8Array,
  plaintext: Uint8Array,
  ad: Uint8Array,
): { nonce: Uint8Array; ciphertext: Uint8Array } {
  const nonce = randomBytes(NONCE_BYTES)
  return { nonce, ciphertext: aeadEncryptWithNonce(key, nonce, plaintext, ad) }
}

export function aeadEncryptWithNonce(
  key: Uint8Array,
  nonce: Uint8Array,
  plaintext: Uint8Array,
  ad: Uint8Array,
): Uint8Array {
  return sodium().crypto_aead_xchacha20poly1305_ietf_encrypt(plaintext, ad, null, nonce, key)
}

export function aeadDecrypt(
  key: Uint8Array,
  nonce: Uint8Array,
  ciphertext: Uint8Array,
  ad: Uint8Array,
): Uint8Array {
  if (nonce.length !== NONCE_BYTES || ciphertext.length < AEAD_TAG_BYTES) fail('decrypt-failed')
  try {
    return sodium().crypto_aead_xchacha20poly1305_ietf_decrypt(null, ciphertext, ad, nonce, key)
  } catch {
    return fail('decrypt-failed')
  }
}

export function kdf(key: Uint8Array, id: number, context: string, length = KEY_BYTES): Uint8Array {
  return sodium().crypto_kdf_derive_from_key(length, id, context, key)
}

export function hash(length: number, message: Uint8Array, key?: Uint8Array): Uint8Array {
  return sodium().crypto_generichash(length, message, key ?? null)
}

export function seal(message: Uint8Array, recipientPublicKey: Uint8Array): Uint8Array {
  const lib = sodium()
  try {
    return lib.crypto_box_seal(message, recipientPublicKey)
  } catch {
    // libsodium refuses low-order points.
    return fail('invalid-argument', 'invalid public key')
  }
}

export function openSealed(
  sealed: Uint8Array,
  publicKey: Uint8Array,
  secretKey: Uint8Array,
): Uint8Array {
  if (sealed.length < SEALED_BOX_OVERHEAD) fail('decrypt-failed')
  try {
    return sodium().crypto_box_seal_open(sealed, publicKey, secretKey)
  } catch {
    return fail('decrypt-failed')
  }
}

export function signKeyPairFromSeed(seed: Uint8Array): {
  publicKey: Uint8Array
  secretKey: Uint8Array
} {
  const pair = sodium().crypto_sign_seed_keypair(seed)
  return { publicKey: pair.publicKey, secretKey: pair.privateKey }
}

export function boxPublicKey(secretKey: Uint8Array): Uint8Array {
  return sodium().crypto_scalarmult_base(secretKey)
}

export function signDetached(message: Uint8Array, secretKey: Uint8Array): Uint8Array {
  return sodium().crypto_sign_detached(message, secretKey)
}

export function verifyDetached(
  signature: Uint8Array,
  message: Uint8Array,
  publicKey: Uint8Array,
): boolean {
  if (signature.length !== SIGNATURE_BYTES || publicKey.length !== PUBLIC_KEY_BYTES) return false
  try {
    return sodium().crypto_sign_verify_detached(signature, message, publicKey)
  } catch {
    return false
  }
}

export function mac(message: Uint8Array, key: Uint8Array): Uint8Array {
  return sodium().crypto_auth(message, key)
}

export function verifyMac(tag: Uint8Array, message: Uint8Array, key: Uint8Array): boolean {
  if (tag.length !== 32) return false
  try {
    return sodium().crypto_auth_verify(tag, message, key)
  } catch {
    return false
  }
}

// Constant-time equality for equal-length inputs; different lengths are simply unequal.
export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  return sodium().memcmp(a, b)
}

export function zero(...buffers: Uint8Array[]): void {
  const lib = sodium()
  for (const buffer of buffers) lib.memzero(buffer)
}

// Synchronous, for the envelope chain.
export function sha512(data: Uint8Array): Uint8Array {
  return sodium().crypto_hash(data)
}

// WebCrypto SHA-256, for values the Worker must check (proof hashes) and the BIP39 checksum.
// The standard libsodium build has no SHA-256.
export async function sha256(data: Uint8Array): Promise<Uint8Array> {
  // Copy into a fresh ArrayBuffer-backed view, as WebCrypto rejects shared buffers.
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new Uint8Array(data))
  return new Uint8Array(digest)
}
