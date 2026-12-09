// The link a keeper sends to ask a relative about their side of the family. The URL fragment
// carries a token that lets the holder leave one answer in the server's drop box, the public key
// the answer is sealed to, and the first name of the person asked about. The server gets only
// SHA-256(token) and the sealed answer.
import { Reader, Writer, concat, fromBase64Url, toBase64Url, utf8 } from './codec'
import { fail } from './errors'
import { Format, label, readPrefix, writePrefix } from './formats'
import { padToBucket, unpadBucket } from './padding'
import {
  KEY_BYTES,
  PUBLIC_KEY_BYTES,
  boxPublicKey,
  hash,
  openSealed,
  seal,
  sha256,
  zero,
} from './primitives'
import { randomBytes } from './random'

const FRAGMENT_VERSION = '1'
const MAX_NAME_BYTES = 256

export interface CreatedFormLink {
  // Goes after '#' in https://<app>/f#<fragment>.
  fragment: string
  // The secret key that opens answers, as text. Keep it in the vault; it is never sent.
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

export interface FormAnswer {
  // The name the relative typed for themselves.
  from: string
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

export function sealFormAnswer(link: FormLink, answer: FormAnswer): Uint8Array {
  const plaintext = writePrefix(new Writer(), Format.formAnswer)
    .str(answer.from, MAX_NAME_BYTES)
    .finish()
  return seal(padToBucket(plaintext), link.publicKey)
}

export function openFormAnswer(secret: string, sealed: Uint8Array): FormAnswer {
  const secretKey = fromBase64Url(secret)
  try {
    const reader = new Reader(unpadBucket(openSealed(sealed, boxPublicKey(secretKey), secretKey)))
    readPrefix(reader, Format.formAnswer)
    const from = reader.str(MAX_NAME_BYTES)
    reader.end()
    return { from }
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
