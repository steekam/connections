/**
 * What an owner says about an invite they made, for the tree's other owners: an item in the tree's
 * encrypted inbox, signed by their phone. Anyone who may write to the inbox can post one, so it
 * counts only while an owner's phone stands behind it.
 */
import { isSignedRedemption, type InviteeKeys, type MembershipView } from '@tawi/crypto'
import { MemberRole } from '@tawi/domain'
import type { InboxEntry } from '@tawi/sync/engine'
import { Result, Schema } from 'effect'
import { decodeRecord } from '../data/sync-codec'

const InviteRecord = Schema.Struct({
  type: Schema.Literal('invite'),
  inviteId: Schema.String,
  role: MemberRole,
  /** What the owner calls the person invited. */
  name: Schema.String,
  expiresAt: Schema.Number,
  /** Checks the newcomer's signature (`inviteSignPublicKey` in @tawi/crypto). */
  publicKey: Schema.Uint8Array,
})
export type InviteRecord = typeof InviteRecord.Type

/** The invite was cancelled, or someone it brought was let in or turned away. */
const InviteClosed = Schema.Struct({
  type: Schema.Literal('invite-closed'),
  inviteId: Schema.String,
})
export type InviteClosed = typeof InviteClosed.Type

const decode = Schema.decodeUnknownResult(Schema.Union([InviteRecord, InviteClosed]))

/**
 * Whether the phone that signed this belongs to someone who is an owner now. Its keys must be the
 * ones the log gives that owner now too: a stolen phone's are not, once they were taken out and
 * invited again.
 */
const fromOwner = ({ accountId, signed }: InboxEntry, view: MembershipView): boolean => {
  const member = view.member(accountId)
  const then = signed && view.grant(accountId, signed.epoch)
  if (member?.role !== 'owner' || !then) return false
  const now = member.identity.signPublicKey
  return (
    then.signPublicKey.every((byte, i) => byte === now[i]) &&
    !view.isRevoked({ accountId, ...signed }, view.epoch)
  )
}

const ownersItems = (inbox: readonly InboxEntry[], view: MembershipView) =>
  inbox.flatMap((entry) => {
    try {
      const item = decode(decodeRecord<unknown>(entry.body))
      return Result.isSuccess(item) && fromOwner(entry, view) ? [item.success] : []
    } catch {
      return []
    }
  })

/** Someone the server says is waiting to join. Nothing here is known to be true. */
export type Redemption = {
  inviteId: string
  role: MemberRole
  keys: InviteeKeys
  signature: Uint8Array | null
}

/**
 * The invite that a waiting newcomer used, if an owner really made it, it still stands and gives
 * that role, and whoever held its link signed this account and these keys. The order of the inbox
 * does not matter, so a server cannot undo a cancelled invite by shuffling it.
 */
export const inviteOf = (
  { inviteId, role, keys, signature }: Redemption,
  inbox: readonly InboxEntry[],
  view: MembershipView,
): InviteRecord | undefined => {
  if (!signature) return undefined
  const items = ownersItems(inbox, view).filter((item) => item.inviteId === inviteId)
  if (items.some((item) => item.type === 'invite-closed')) return undefined
  return items.find(
    (item): item is InviteRecord =>
      item.type === 'invite' &&
      item.role === role &&
      item.expiresAt > Date.now() &&
      isSignedRedemption(keys, { inviteId, invitePublicKey: item.publicKey, signature }),
  )
}
