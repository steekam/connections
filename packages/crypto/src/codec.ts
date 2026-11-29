// Byte encoding helpers shared by every format. Pure code: no libsodium, no secrets.
// Layout rules (FORMATS.md §1): integers are big-endian, strings are UTF-8 with a u16 length prefix.
import { fail } from './errors'

const utf8Encoder = new TextEncoder()
const utf8Decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

export const MAX_ID_LENGTH = 64
const ID_PATTERN = /^[0-9A-Za-z_-]+$/

export function utf8(text: string): Uint8Array {
  return utf8Encoder.encode(text)
}

export function assertId(value: string, name: string): void {
  if (value.length === 0 || value.length > MAX_ID_LENGTH || !ID_PATTERN.test(value)) {
    fail('invalid-argument', `${name} must be 1-${MAX_ID_LENGTH} characters of [0-9A-Za-z_-]`)
  }
}

export function assertBytes(value: Uint8Array, length: number, name: string): void {
  if (!(value instanceof Uint8Array) || value.length !== length) {
    fail('invalid-argument', `${name} must be ${length} bytes`)
  }
}

export function concat(...parts: readonly Uint8Array[]): Uint8Array {
  let length = 0
  for (const part of parts) length += part.length
  const out = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

export class Writer {
  private readonly parts: Uint8Array[] = []

  u8(value: number): this {
    if (!Number.isInteger(value) || value < 0 || value > 0xff) fail('invalid-argument', 'u8')
    this.parts.push(Uint8Array.of(value))
    return this
  }

  u16(value: number): this {
    if (!Number.isInteger(value) || value < 0 || value > 0xffff) fail('invalid-argument', 'u16')
    this.parts.push(Uint8Array.of(value >>> 8, value & 0xff))
    return this
  }

  u32(value: number): this {
    if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) fail('invalid-argument', 'u32')
    const out = new Uint8Array(4)
    new DataView(out.buffer).setUint32(0, value)
    this.parts.push(out)
    return this
  }

  u64(value: number): this {
    if (!Number.isSafeInteger(value) || value < 0) fail('invalid-argument', 'u64')
    const out = new Uint8Array(8)
    new DataView(out.buffer).setBigUint64(0, BigInt(value))
    this.parts.push(out)
    return this
  }

  fixed(value: Uint8Array, length: number): this {
    if (value.length !== length) fail('invalid-argument', `expected ${length} bytes`)
    this.parts.push(value)
    return this
  }

  bytes32(value: Uint8Array): this {
    if (value.length > 0xffffffff) fail('invalid-argument', 'too long')
    this.u32(value.length)
    this.parts.push(value)
    return this
  }

  str(value: string, maxBytes = 0xffff): this {
    const encoded = utf8(value)
    if (encoded.length > maxBytes) fail('invalid-argument', `string longer than ${maxBytes} bytes`)
    this.u16(encoded.length)
    this.parts.push(encoded)
    return this
  }

  id(value: string, name: string): this {
    assertId(value, name)
    return this.str(value, MAX_ID_LENGTH)
  }

  raw(value: Uint8Array): this {
    this.parts.push(value)
    return this
  }

  finish(): Uint8Array {
    return concat(...this.parts)
  }
}

export class Reader {
  private offset = 0
  private readonly view: DataView

  constructor(private readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  }

  get position(): number {
    return this.offset
  }

  get remaining(): number {
    return this.buf.length - this.offset
  }

  private need(length: number): void {
    if (length < 0 || this.offset + length > this.buf.length) fail('malformed', 'truncated')
  }

  u8(): number {
    this.need(1)
    return this.view.getUint8(this.offset++)
  }

  u16(): number {
    this.need(2)
    const value = this.view.getUint16(this.offset)
    this.offset += 2
    return value
  }

  u32(): number {
    this.need(4)
    const value = this.view.getUint32(this.offset)
    this.offset += 4
    return value
  }

  u64(): number {
    this.need(8)
    const value = this.view.getBigUint64(this.offset)
    this.offset += 8
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) fail('malformed', 'u64 out of range')
    return Number(value)
  }

  fixed(length: number): Uint8Array {
    this.need(length)
    // Always a copy: Node's Buffer.slice returns a view, and callers zero what they get.
    const out = new Uint8Array(this.buf.subarray(this.offset, this.offset + length))
    this.offset += length
    return out
  }

  bytes32(maxLength = 0xffffffff): Uint8Array {
    const length = this.u32()
    if (length > maxLength) fail('malformed', 'field too long')
    return this.fixed(length)
  }

  str(maxBytes = 0xffff): string {
    const length = this.u16()
    if (length > maxBytes) fail('malformed', 'string too long')
    const raw = this.fixed(length)
    try {
      return utf8Decoder.decode(raw)
    } catch {
      return fail('malformed', 'invalid UTF-8')
    }
  }

  id(): string {
    const value = this.str(MAX_ID_LENGTH)
    if (value.length === 0 || !ID_PATTERN.test(value)) fail('malformed', 'invalid id')
    return value
  }

  rest(): Uint8Array {
    return this.fixed(this.remaining)
  }

  end(): void {
    if (this.remaining !== 0) fail('malformed', 'trailing bytes')
  }
}

// RFC 4648 base32, upper case, no padding. Used in QR payloads because QR alphanumeric mode
// holds only upper-case letters, digits and a few symbols.
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function toBase32(data: Uint8Array): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of data) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  return out
}

export function fromBase32(text: string): Uint8Array {
  const out = new Uint8Array(Math.floor((text.length * 5) / 8))
  let bits = 0
  let value = 0
  let index = 0
  for (const char of text) {
    const digit = BASE32_ALPHABET.indexOf(char)
    if (digit < 0) fail('malformed', 'invalid base32')
    value = ((value << 5) | digit) & 0xfff
    bits += 5
    if (bits >= 8) {
      out[index++] = (value >>> (bits - 8)) & 0xff
      bits -= 8
    }
  }
  // Reject non-canonical encodings: leftover bits must be zero and fewer than 5.
  if (bits >= 5 || (value & ((1 << bits) - 1)) !== 0) fail('malformed', 'non-canonical base32')
  return out
}

// RFC 4648 base64url without padding. Canonical only: the unused low bits must be zero.
const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

export function toBase64Url(data: Uint8Array): string {
  let out = ''
  let i = 0
  for (; i + 2 < data.length; i += 3) {
    const n = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!
    out +=
      BASE64URL_ALPHABET[n >>> 18]! +
      BASE64URL_ALPHABET[(n >>> 12) & 63]! +
      BASE64URL_ALPHABET[(n >>> 6) & 63]! +
      BASE64URL_ALPHABET[n & 63]!
  }
  const left = data.length - i
  if (left === 1) {
    const n = data[i]! << 16
    out += BASE64URL_ALPHABET[n >>> 18]! + BASE64URL_ALPHABET[(n >>> 12) & 63]!
  } else if (left === 2) {
    const n = (data[i]! << 16) | (data[i + 1]! << 8)
    out +=
      BASE64URL_ALPHABET[n >>> 18]! +
      BASE64URL_ALPHABET[(n >>> 12) & 63]! +
      BASE64URL_ALPHABET[(n >>> 6) & 63]!
  }
  return out
}

export function fromBase64Url(text: string): Uint8Array {
  if (text.length % 4 === 1) fail('malformed', 'invalid base64url length')
  const out = new Uint8Array(Math.floor((text.length * 3) / 4))
  let bits = 0
  let value = 0
  let index = 0
  for (const char of text) {
    const digit = BASE64URL_ALPHABET.indexOf(char)
    if (digit < 0) fail('malformed', 'invalid base64url')
    value = ((value << 6) | digit) & 0xfff
    bits += 6
    if (bits >= 8) {
      out[index++] = (value >>> (bits - 8)) & 0xff
      bits -= 8
    }
  }
  if ((value & ((1 << bits) - 1)) !== 0) fail('malformed', 'non-canonical base64url')
  return out
}
