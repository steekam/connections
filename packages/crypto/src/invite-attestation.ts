// Invites made by an editor (brief 30 and 31). Only the inviter holds the link secret, so the
// editor checks the newcomer's binding MAC and posts their keys to the tree's inbox: an
// attestation, signed like any envelope by the editor's device. It never carries the link secret,
// which every member could read there. An owner admits on that attestation after comparing the
// newcomer's safety code, with no more than the editor holds.
import type { EnvelopeVerdict } from './acceptance'
import { Reader, Writer } from './codec'
import { fail } from './errors'
import { Format, readPrefix, writePrefix } from './formats'
import { INTERNAL } from './handles'
import { type InviteKeys, type InviteRole, verifyInviteBinding } from './invite'
import type { InviteeKeys } from './invite-signature'
import { type MemberRole, ROLE_CODES } from './log-wire'
import type { MembershipView } from './membership'
import { PUBLIC_KEY_BYTES } from './primitives'
import { VerifiedIdentity, confirmSafetyCode } from './verified-identity'

const ROLES = new Map<number, MemberRole>([
  [ROLE_CODES.viewer, 'viewer'],
  [ROLE_CODES.editor, 'editor'],
  [ROLE_CODES.owner, 'owner'],
])

// The inviter's side: the body of a (plain) inbox envelope. It fails on a bad binding MAC.
export function createInviteAttestation(
  keys: InviteKeys,
  options: {
    treeId: string
    invitee: InviteeKeys
    bindingMac: Uint8Array
    // The role of the invite, from the inviter's vault record.
    role: InviteRole
  },
): Uint8Array {
  const { treeId, invitee, bindingMac, role } = options
  const verified = verifyInviteBinding(keys, invitee, bindingMac)
  return writePrefix(new Writer(), Format.inviteAttestation)
    .id(keys.inviteId, 'inviteId')
    .id(treeId, 'treeId')
    .id(verified.accountId, 'accountId')
    .fixed(verified.signPublicKey, PUBLIC_KEY_BYTES)
    .fixed(verified.boxPublicKey, PUBLIC_KEY_BYTES)
    .u8(ROLE_CODES[role])
    .finish()
}

interface Parsed {
  inviteId: string
  invitee: VerifiedIdentity
  role: MemberRole
}

function parse(body: Uint8Array, treeId: string): Parsed {
  const reader = new Reader(body)
  readPrefix(reader, Format.inviteAttestation)
  const inviteId = reader.id()
  if (reader.id() !== treeId) fail('wrong-context', 'another tree')
  const accountId = reader.id()
  const signPublicKey = reader.fixed(PUBLIC_KEY_BYTES)
  const boxPublicKey = reader.fixed(PUBLIC_KEY_BYTES)
  const role = ROLES.get(reader.u8())
  reader.end()
  if (role === undefined) return fail('malformed', 'bad role')
  const invitee = new VerifiedIdentity(INTERNAL, 'invite', accountId, signPublicKey, boxPublicKey)
  return { inviteId, invitee, role }
}

export interface InviteAttestation {
  inviteId: string
  accountId: string
  // The editor or owner who vouches.
  attestedBy: string
  // The most the newcomer may be given: no more than the invite offered or the inviter holds.
  maxRole: MemberRole
  maxDetails: boolean
}

type Accepted = Extract<EnvelopeVerdict, { status: 'accepted' }>

function capped(verdict: Accepted, view: MembershipView) {
  if (verdict.envelope.header.kind !== 'inbox') fail('wrong-context', 'not an inbox item')
  const { inviteId, invitee, role } = parse(verdict.envelope.body, view.treeId)
  const inviter = view.member(verdict.accountId)
  if (inviter === undefined || inviter.role === 'viewer') {
    return fail('unauthorised', 'only an editor or owner may invite')
  }
  if (view.member(invitee.accountId) !== undefined) fail('invalid-argument', 'already a member')
  const maxRole = ROLE_CODES[role] < ROLE_CODES[inviter.role] ? role : inviter.role
  const attestation: InviteAttestation = {
    inviteId,
    accountId: invitee.accountId,
    attestedBy: verdict.accountId,
    maxRole,
    maxDetails: inviter.details,
  }
  return { invitee, attestation }
}

// What to show the owner about an inbox item that openTreeEnvelope accepted.
export function readInviteAttestation(verdict: Accepted, view: MembershipView): InviteAttestation {
  return capped(verdict, view).attestation
}

// The owner's decision. `heardSafetyCode` is the newcomer's, as they read it out, so the owner
// checks that the editor passed on the right keys. The result goes into a `member added` event.
export function admitInvitee(
  verdict: Accepted,
  view: MembershipView,
  options: { heardSafetyCode: string; role: MemberRole; details: boolean },
): { member: VerifiedIdentity; role: MemberRole; details: boolean } {
  const { invitee, attestation } = capped(verdict, view)
  const { role, details, heardSafetyCode } = options
  if (ROLE_CODES[role] > ROLE_CODES[attestation.maxRole] || (details && !attestation.maxDetails)) {
    fail('unauthorised', 'more than the inviter holds')
  }
  return { member: confirmSafetyCode(invitee, heardSafetyCode), role, details }
}
