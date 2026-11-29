// Chunked file encryption with crypto_secretstream_xchacha20poly1305. The plaintext is padded so
// that the finished file has a Padmé length, cut into 64 KiB chunks, and the last chunk carries
// TAG_FINAL, so truncation, reordering and appended data all fail. Every chunk authenticates the
// same associated data.
import { concat } from './codec'
import { CryptoError, fail } from './errors'
import { padTo, padmeLength, unpadMarker } from './padding'
import { zero } from './primitives'
import { sodium } from './sodium'

// libsodium.js allocates the secretstream state, which holds key material, and never frees it. Its
// public API cannot, so we reach into the Emscripten module to wipe and free it.
interface Emscripten {
  libsodium: {
    HEAPU8: Uint8Array
    _free(address: number): void
    _crypto_secretstream_xchacha20poly1305_statebytes(): number
  }
}

function freeState(state: unknown): void {
  const { libsodium } = sodium() as unknown as Emscripten
  // The typings call it a StateAddress object, but the value is the address itself.
  const address = state as number
  const size = libsodium._crypto_secretstream_xchacha20poly1305_statebytes()
  libsodium.HEAPU8.fill(0, address, address + size)
  libsodium._free(address)
}

export const CHUNK_BYTES = 64 * 1024
export const STREAM_HEADER_BYTES = 24
const CHUNK_OVERHEAD = 17

function streamBytes(plaintextLength: number): number {
  const chunks = Math.ceil(plaintextLength / CHUNK_BYTES)
  return STREAM_HEADER_BYTES + plaintextLength + chunks * CHUNK_OVERHEAD
}

// The padded plaintext length that makes the whole file, `prefixBytes` plus the stream, exactly a
// Padmé length. The server accepts only such sizes for blobs.
export function paddedPlaintextLength(dataLength: number, prefixBytes: number): number {
  let total = padmeLength(prefixBytes + streamBytes(dataLength + 1))
  for (;;) {
    const body = total - prefixBytes - STREAM_HEADER_BYTES
    const chunks = Math.ceil(body / (CHUNK_BYTES + CHUNK_OVERHEAD))
    const plaintextLength = body - chunks * CHUNK_OVERHEAD
    // A few totals fall just past a full chunk and cannot be produced; take the next size.
    if (plaintextLength > (chunks - 1) * CHUNK_BYTES) return plaintextLength
    total = padmeLength(total + 1)
  }
}

// Returns the stream only; the caller writes its `prefixBytes` of file header in front.
export function encryptStream(
  key: Uint8Array,
  data: Uint8Array,
  ad: Uint8Array,
  prefixBytes: number,
): Uint8Array {
  const lib = sodium()
  const padded = padTo(data, paddedPlaintextLength(data.length, prefixBytes))
  const { state, header } = lib.crypto_secretstream_xchacha20poly1305_init_push(key)
  const parts: Uint8Array[] = [header]
  try {
    for (let offset = 0; offset < padded.length; offset += CHUNK_BYTES) {
      const end = Math.min(offset + CHUNK_BYTES, padded.length)
      const tag =
        end === padded.length
          ? lib.crypto_secretstream_xchacha20poly1305_TAG_FINAL
          : lib.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE
      parts.push(
        lib.crypto_secretstream_xchacha20poly1305_push(
          state,
          padded.subarray(offset, end),
          ad,
          tag,
        ),
      )
    }
    return concat(...parts)
  } finally {
    zero(padded)
    freeState(state)
  }
}

export function decryptStream(key: Uint8Array, encrypted: Uint8Array, ad: Uint8Array): Uint8Array {
  const lib = sodium()
  if (encrypted.length < STREAM_HEADER_BYTES + CHUNK_OVERHEAD) fail('decrypt-failed')
  let state: ReturnType<typeof lib.crypto_secretstream_xchacha20poly1305_init_pull>
  try {
    state = lib.crypto_secretstream_xchacha20poly1305_init_pull(
      encrypted.subarray(0, STREAM_HEADER_BYTES),
      key,
    )
  } catch {
    return fail('decrypt-failed')
  }
  const chunks: Uint8Array[] = []
  let offset = STREAM_HEADER_BYTES
  let finished = false
  try {
    while (offset < encrypted.length) {
      if (finished) fail('decrypt-failed')
      const end = Math.min(offset + CHUNK_BYTES + CHUNK_OVERHEAD, encrypted.length)
      const result = lib.crypto_secretstream_xchacha20poly1305_pull(
        state,
        encrypted.subarray(offset, end),
        ad,
      )
      if (result === false) fail('decrypt-failed')
      if (result.tag === lib.crypto_secretstream_xchacha20poly1305_TAG_FINAL) {
        finished = true
      } else if (result.tag !== lib.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE) {
        fail('decrypt-failed')
      } else if (end - offset !== CHUNK_BYTES + CHUNK_OVERHEAD) {
        fail('decrypt-failed')
      }
      chunks.push(result.message)
      offset = end
    }
  } catch (error) {
    zero(...chunks)
    if (error instanceof CryptoError) throw error
    return fail('decrypt-failed')
  } finally {
    freeState(state)
  }
  if (!finished) {
    zero(...chunks)
    return fail('decrypt-failed')
  }
  const padded = concat(...chunks)
  zero(...chunks)
  try {
    return unpadMarker(padded)
  } finally {
    zero(padded)
  }
}
