// The link that asks someone to be a trusted person (trusted-recovery.md). It is an invite link
// with a spoken code (invite.ts): the same secret in the URL fragment, the same code mixed in, the
// same MAC that binds the helper's keys to the person who held the link. This file adds one thing:
// a small sealed note, so that the helper's phone can say who is asking and holds the owner's keys
// from the link (not from the server). The helper then asks the owner for their safety code.
//
// note = 13 01 | inviteId id | nonce[24]
//        | AEAD(link key, pad(ownerAccountId id | ownerName str | owner sign pk[32] | owner box pk[32]), ad = header)
import { Reader, Writer, assertId, concat } from './codec'
import type { Identity } from './identity'
import { INTERNAL } from './handles'
import { VerifiedIdentity } from './verified-identity'
import { fail } from './errors'
import { Format, readPrefix, writePrefix } from './formats'
import { reveal } from './handles'
import {
  type InviteKeys,
  SPOKEN_CODE_DIGITS,
  inviteProofHash,
  parseInviteFragment,
  unlockInvite,
} from './invite'
import { padToBucket, unpadBucket } from './padding'
import { NONCE_BYTES, PUBLIC_KEY_BYTES, aeadDecrypt, aeadEncrypt, zero } from './primitives'
import { randomBelow, randomBytes } from './random'
import { toBase64Url } from './codec'

const MAX_NAME_BYTES = 256

export interface HelperInviteNote {
  ownerAccountId: string
  ownerName: string
  // The owner's keys as the link carried them. Still to be confirmed with the owner's safety code
  // (`confirmSafetyCode`) before the helper's phone accepts a share.
  owner: VerifiedIdentity
}

export interface CreatedHelperInvite {
  // Goes after '#' in https://<app>/h#<fragment>.
  fragment: string
  // Read aloud to the helper; never sent with the link.
  spokenCode: string
  // Uploaded to the server.
  proofHash: Uint8Array
  sealedNote: Uint8Array
  // The keeper's phone keeps these to check the helper's binding later.
  keys: InviteKeys
}

function noteHeader(inviteId: string): Uint8Array {
  return writePrefix(new Writer(), Format.helperNote).id(inviteId, 'inviteId').finish()
}

export async function createHelperInvite(options: {
  inviteId: string
  ownerAccountId: string
  ownerName: string
  owner: Identity
}): Promise<CreatedHelperInvite> {
  const { inviteId, ownerAccountId, ownerName, owner } = options
  assertId(inviteId, 'inviteId')
  if (new TextEncoder().encode(ownerName).length > MAX_NAME_BYTES) {
    fail('invalid-argument', 'name too long')
  }
  const secret = randomBytes(32)
  const fragment = `1c.${inviteId}.${toBase64Url(secret)}`
  zero(secret)
  let spokenCode = ''
  for (let i = 0; i < SPOKEN_CODE_DIGITS; i++) spokenCode += String(randomBelow(10))
  const link = parseInviteFragment(fragment)
  const keys = await unlockInvite(link, spokenCode)
  link.dispose()
  const header = noteHeader(inviteId)
  const plain = padToBucket(
    new Writer()
      .id(ownerAccountId, 'ownerAccountId')
      .str(ownerName)
      .fixed(owner.signPublicKey, PUBLIC_KEY_BYTES)
      .fixed(owner.boxPublicKey, PUBLIC_KEY_BYTES)
      .finish(),
  )
  const { nonce, ciphertext } = aeadEncrypt(reveal(keys, 0), plain, header)
  zero(plain)
  return {
    fragment,
    spokenCode,
    proofHash: await inviteProofHash(keys),
    sealedNote: concat(header, nonce, ciphertext),
    keys,
  }
}

export function openHelperNote(keys: InviteKeys, sealedNote: Uint8Array): HelperInviteNote {
  const reader = new Reader(sealedNote)
  readPrefix(reader, Format.helperNote)
  if (reader.id() !== keys.inviteId) fail('wrong-context')
  const header = sealedNote.slice(0, reader.position)
  const nonce = reader.fixed(NONCE_BYTES)
  const padded = aeadDecrypt(reveal(keys, 0), nonce, reader.rest(), header)
  try {
    const body = new Reader(unpadBucket(padded))
    const ownerAccountId = body.id()
    const ownerName = body.str()
    const signPublicKey = body.fixed(PUBLIC_KEY_BYTES)
    const boxPublicKey = body.fixed(PUBLIC_KEY_BYTES)
    body.end()
    return {
      ownerAccountId,
      ownerName,
      owner: new VerifiedIdentity(INTERNAL, 'invite', ownerAccountId, signPublicKey, boxPublicKey),
    }
  } finally {
    zero(padded)
  }
}
