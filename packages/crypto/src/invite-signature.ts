// The newcomer's signature on a redeemed invite (crypto-design §7), made with a key that only the
// link gives. The inviting phone posts the public half in the tree's inbox, so that another owner,
// who never sees the link, can check that its holder sent these keys for this account.
import { Writer, assertBytes } from './codec'
import { ReservedSignPurpose, signingMessage } from './formats'
import { PUBLIC_KEY_BYTES, verifyDetached } from './primitives'

export interface InviteeKeys {
  accountId: string
  signPublicKey: Uint8Array
  boxPublicKey: Uint8Array
}

export function inviteeFields(writer: Writer, inviteId: string, invitee: InviteeKeys): Writer {
  assertBytes(invitee.signPublicKey, PUBLIC_KEY_BYTES, 'signPublicKey')
  assertBytes(invitee.boxPublicKey, PUBLIC_KEY_BYTES, 'boxPublicKey')
  return writer
    .id(inviteId, 'inviteId')
    .id(invitee.accountId, 'accountId')
    .fixed(invitee.signPublicKey, PUBLIC_KEY_BYTES)
    .fixed(invitee.boxPublicKey, PUBLIC_KEY_BYTES)
}

export function redemptionMessage(inviteId: string, invitee: InviteeKeys): Uint8Array {
  const payload = inviteeFields(new Writer(), inviteId, invitee).finish()
  return signingMessage(ReservedSignPurpose.inviteRedemption, payload)
}

export interface SignedRedemption {
  inviteId: string
  // From the invite record an owner signed, never from the server.
  invitePublicKey: Uint8Array
  // From the server.
  signature: Uint8Array
}

export function isSignedRedemption(invitee: InviteeKeys, signed: SignedRedemption): boolean {
  return verifyDetached(
    signed.signature,
    redemptionMessage(signed.inviteId, invitee),
    signed.invitePublicKey,
  )
}
