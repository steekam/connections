// What a trustee, or the owner, signs to say "this recovery request is real" (trusted-recovery.md).
// No libsodium here: the Worker rebuilds this message to check the signature (`@tawi/crypto/wire`).
//
// layout: 12 01 | accountId id | signerAccountId id | setId[16] | request public key[32]
// signed with the identity key, under the purpose `recovery-approval` (a trustee) or
// `recovery-owner-ok` (the owner, whose signer is the account itself).
import { Writer, assertBytes, fromBase64Url } from './codec'
import { fail } from './errors'
import { Format, ReservedSignPurpose, signingMessage, writePrefix } from './formats'

const SET_ID_BYTES = 16
const REQUEST_KEY_BYTES = 32

export type ApprovalKind = 'trustee' | 'owner'

export interface RecoveryApprovalFields {
  // The account being recovered.
  accountId: string
  // The trustee's own account. For the owner's approval it is `accountId` again.
  signerAccountId: string
  // base64url, as `createSocialRecovery` returns it.
  setId: string
  requestPublicKey: Uint8Array
}

export function recoveryApprovalMessage(
  kind: ApprovalKind,
  fields: RecoveryApprovalFields,
): Uint8Array {
  const { accountId, signerAccountId, setId, requestPublicKey } = fields
  if (kind === 'owner' && signerAccountId !== accountId) {
    fail('invalid-argument', 'the owner signs as the account')
  }
  if (kind === 'trustee' && signerAccountId === accountId) {
    fail('invalid-argument', 'the owner cannot be a trustee')
  }
  assertBytes(requestPublicKey, REQUEST_KEY_BYTES, 'requestPublicKey')
  const id = fromBase64Url(setId)
  if (id.length !== SET_ID_BYTES) fail('malformed', 'set id')
  const body = writePrefix(new Writer(), Format.recoveryApproval)
    .id(accountId, 'accountId')
    .id(signerAccountId, 'signerAccountId')
    .fixed(id, SET_ID_BYTES)
    .fixed(requestPublicKey, REQUEST_KEY_BYTES)
    .finish()
  return signingMessage(
    kind === 'owner'
      ? ReservedSignPurpose.recoveryOwnerApproval
      : ReservedSignPurpose.recoveryApproval,
    body,
  )
}
