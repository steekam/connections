// The link a keeper sends to ask a relative about their side of the family. The URL fragment
// carries a token that lets the holder leave one answer in the server's drop box, the public key
// the answer is sealed to, and the first name of the person asked about. The server gets only
// SHA-256(token) and the sealed answer.
import { Reader, Writer, concat, fromBase64Url, toBase64Url, utf8 } from './codec'
import { fail } from './errors'
import { Format, label, readPrefix, writePrefix } from './formats'
import { padTo, padToBucket, padmeLength, unpadBucket, unpadMarker } from './padding'
import {
  KEY_BYTES,
  PUBLIC_KEY_BYTES,
  SEALED_BOX_OVERHEAD,
  boxPublicKey,
  equalBytes,
  hash,
  openSealed,
  seal,
  sha256,
  zero,
} from './primitives'
import { randomBytes } from './random'

const FRAGMENT_VERSION = '1'
const MAX_NAME_BYTES = 256
const MAX_ANSWER_BYTES = 32_000
const ANSWER_VERSION = 2

export interface CreatedFormLink {
  // Goes after '#' in https://<app>/f#<fragment>.
  fragment: string
  // The secret key that opens answers, as text. It leaves the phone only sealed (form-record.ts).
  secret: string
  // Uploaded to the server.
  tokenHash: Uint8Array
}

export interface FormLink {
  // Bearer value the relative's browser presents with an answer.
  token: Uint8Array
  publicKey: Uint8Array
  firstName: string
}

export async function createFormLink(firstName: string): Promise<CreatedFormLink> {
  const token = randomBytes(KEY_BYTES)
  const secretKey = randomBytes(KEY_BYTES)
  const fragment = [
    FRAGMENT_VERSION,
    toBase64Url(token),
    toBase64Url(boxPublicKey(secretKey)),
    toBase64Url(utf8(firstName)),
  ].join('.')
  const secret = toBase64Url(secretKey)
  zero(secretKey)
  return { fragment, secret, tokenHash: await sha256(token) }
}

export function parseFormLink(fragment: string): FormLink {
  const text = fragment.startsWith('#') ? fragment.slice(1) : fragment
  const parts = text.split('.')
  if (parts.length !== 4) fail('malformed', 'form link')
  const [version, tokenText, keyText, nameText] = parts as [string, string, string, string]
  if (version !== FRAGMENT_VERSION) fail('unsupported-format')
  const token = fromBase64Url(tokenText)
  const publicKey = fromBase64Url(keyText)
  if (token.length !== KEY_BYTES || publicKey.length !== PUBLIC_KEY_BYTES) {
    fail('malformed', 'form link')
  }
  return { token, publicKey, firstName: new TextDecoder().decode(fromBase64Url(nameText)) }
}

// What the answer may say is checked by whoever opens it (`suggestionFromAnswer` in @tawi/domain).
export function sealFormAnswer(link: FormLink, answer: object): Uint8Array {
  const json = utf8(JSON.stringify(answer))
  if (json.length > MAX_ANSWER_BYTES) fail('invalid-argument', 'answer too long')
  const plaintext = new Writer().u8(Format.formAnswer).u8(ANSWER_VERSION).bytes32(json).finish()
  return seal(padToBucket(plaintext), link.publicKey)
}

export function openFormAnswer(secret: string, sealed: Uint8Array): unknown {
  const secretKey = fromBase64Url(secret)
  try {
    const reader = new Reader(unpadBucket(openSealed(sealed, boxPublicKey(secretKey), secretKey)))
    if (reader.u8() !== Format.formAnswer) fail('unsupported-format')
    const version = reader.u8()
    // Version 1 held only the relative's name.
    if (version === 1) {
      const from = reader.str(MAX_NAME_BYTES)
      reader.end()
      return { from }
    }
    if (version !== ANSWER_VERSION) fail('unsupported-format')
    const json = reader.bytes32(MAX_ANSWER_BYTES)
    reader.end()
    try {
      return JSON.parse(new TextDecoder().decode(json))
    } catch {
      return fail('malformed', 'form answer')
    }
  } finally {
    zero(secretKey)
  }
}

const PHOTO_HASH_BYTES = 32

const photoHash = (sealed: Uint8Array): Uint8Array =>
  hash(PHOTO_HASH_BYTES, concat(label('form-photo-hash'), sealed))

// A photo that goes with an answer, as a file of a Padmé size. Its hash travels in the sealed
// answer, so that the server cannot put another file in its place.
export function sealFormPhoto(
  link: FormLink,
  photo: Uint8Array,
): { sealed: Uint8Array; hash: string } {
  const plaintext = writePrefix(new Writer(), Format.formPhoto).raw(photo).finish()
  const padded = padTo(
    plaintext,
    padmeLength(plaintext.length + 1 + SEALED_BOX_OVERHEAD) - SEALED_BOX_OVERHEAD,
  )
  const sealed = seal(padded, link.publicKey)
  return { sealed, hash: toBase64Url(photoHash(sealed)) }
}

export function openFormPhoto(secret: string, sealed: Uint8Array, expected: string): Uint8Array {
  if (!equalBytes(photoHash(sealed), fromBase64Url(expected))) fail('wrong-context', 'photo hash')
  const secretKey = fromBase64Url(secret)
  try {
    const reader = new Reader(unpadMarker(openSealed(sealed, boxPublicKey(secretKey), secretKey)))
    readPrefix(reader, Format.formPhoto)
    return reader.rest()
  } finally {
    zero(secretKey)
  }
}

// 16 bytes naming the suggestion made from one answer. Collecting the answer again gives the same
// name, and the server, which knows the answer id, cannot work it out.
export function formSuggestionId(secret: string, answerId: string): Uint8Array {
  const secretKey = fromBase64Url(secret)
  try {
    return hash(16, concat(label('form-suggestion-id'), utf8(answerId)), secretKey)
  } finally {
    zero(secretKey)
  }
}
