// Starting a new tree key epoch (crypto-design §9): the one way to build a rotation. It takes the
// verified log and the changes that call for it, and works out who gets the new keys, where every
// stream of the closing epoch ends and which log entries say so. No caller lists recipients, so no
// caller can leave a removed member on the list.
import type { ReplayGuard } from './envelope'
import { fail } from './errors'
import { type DeviceKey, type Identity, verifyDeviceCertificate } from './identity'
import { type Cutoff, type KeyScope, type MemberRole, ROLE_CODES } from './log-wire'
import {
  type LogHead,
  type Member,
  type MembershipView,
  type NewLogEvent,
  createLogEntry,
  logHeadOf,
} from './membership'
import { INTERNAL } from './handles'
import { equalBytes } from './primitives'
import { type TreeKeyring, rotateTreeKey, treeKeyCommitment } from './tree-keys'
import { VerifiedIdentity, assertForTree } from './verified-identity'
import { parseDeviceCertificate } from './wire'

// What takes something away, and so needs the new keys.
export type RotationChange =
  | { type: 'member-removed'; accountId: string }
  | { type: 'role-changed'; accountId: string; role: MemberRole; details: boolean }
  | { type: 'device-revoked'; accountId: string; deviceId: string; devicePublicKey: Uint8Array }
  // Another member's new identity, from a fresh scan of their QR code.
  | { type: 'identity-changed'; identity: VerifiedIdentity }
  // The signing owner's own new identity, with this device's certificate under it. The change is
  // signed with the old certificate and everything after it with the new one.
  | { type: 'own-identity-changed'; identity: Identity; certificate: Uint8Array }

export interface PlannedRotation {
  epoch: number
  // The changes and then `key rotated`, in order. Upload all of them in one request.
  logEntries: Uint8Array[]
  cutoffs: Cutoff[]
  // The keyrings of the new epoch. Dispose the old ones once the server accepts, or these if it
  // does not.
  keys: TreeKeyring
  detailsKeys: TreeKeyring
  sealedKeyrings: { main: Uint8Array; details: Uint8Array }
  wraps: { recipientId: string; scope: KeyScope; wrappedKey: Uint8Array }[]
}

function assertCurrent(view: MembershipView, ring: TreeKeyring, scope: KeyScope): void {
  const commitment = view.commitment(view.epoch, scope)!
  if (
    ring.treeId !== view.treeId ||
    ring.scope !== scope ||
    ring.currentEpoch !== view.epoch ||
    !equalBytes(treeKeyCommitment(ring.current), commitment)
  ) {
    fail('stale', 'not the current keys of this log')
  }
}

// The members as they will be after the changes.
function membersAfter(
  view: MembershipView,
  signerAccountId: string,
  changes: readonly RotationChange[],
): Member[] {
  const members = new Map(view.members().map((member) => [member.accountId, member]))
  const require = (accountId: string): Member =>
    members.get(accountId) ?? fail('invalid-argument', 'not a member')
  for (const change of changes) {
    switch (change.type) {
      case 'member-removed':
        require(change.accountId)
        if (change.accountId === signerAccountId) fail('invalid-argument', 'another owner must')
        members.delete(change.accountId)
        break
      case 'role-changed': {
        const member = require(change.accountId)
        const reduced =
          ROLE_CODES[change.role] < ROLE_CODES[member.role] || (member.details && !change.details)
        if (!reduced) fail('invalid-argument', 'a promotion needs no rotation: append it alone')
        if (change.accountId === signerAccountId) fail('invalid-argument', 'another owner must')
        members.set(change.accountId, { ...member, role: change.role, details: change.details })
        break
      }
      case 'device-revoked':
        require(change.accountId)
        break
      case 'identity-changed': {
        assertForTree(change.identity, view.treeId)
        const member = require(change.identity.accountId)
        members.set(member.accountId, { ...member, identity: change.identity })
        break
      }
      case 'own-identity-changed': {
        const { signPublicKey, boxPublicKey } = change.identity
        const certified = verifyDeviceCertificate(change.certificate, signPublicKey)
        if (certified.accountId !== signerAccountId) fail('wrong-context', 'certificate')
        const identity = new VerifiedIdentity(
          INTERNAL,
          'own',
          signerAccountId,
          signPublicKey,
          boxPublicKey,
        )
        members.set(signerAccountId, { ...require(signerAccountId), identity })
        break
      }
    }
  }
  return [...members.values()]
}

// `replayGuard` is the owner's own, after it has opened every envelope the server holds for this
// tree, including this device's own: the newest one of each stream becomes its cutoff. Resolve
// every hold first. Send the server's last sequence number the guard has seen with the request, so
// that nothing accepted in between is cut off (data-schema §2.4).
export async function planRotation(options: {
  view: MembershipView
  keys: TreeKeyring
  detailsKeys: TreeKeyring
  changes: readonly RotationChange[]
  replayGuard: ReplayGuard
  // An owner's device.
  signer: { deviceKey: DeviceKey; certificate: Uint8Array }
  at: number
}): Promise<PlannedRotation> {
  const { view, keys, detailsKeys, changes, replayGuard, signer, at } = options
  assertCurrent(view, keys, 'main')
  assertCurrent(view, detailsKeys, 'details')
  const signerAccountId = parseDeviceCertificate(signer.certificate).accountId
  if (view.member(signerAccountId)?.role !== 'owner') fail('unauthorised', 'only owners rotate')
  const members = membersAfter(view, signerAccountId, changes)
  const cutoffs: Cutoff[] = replayGuard
    .streamsOf(view.treeId, view.epoch)
    .map(({ devicePublicKey, kind, counter, hash }) => ({ devicePublicKey, kind, counter, hash }))

  const main = rotateTreeKey(
    keys,
    members.map((member) => member.identity),
  )
  const details = rotateTreeKey(
    detailsKeys,
    members.filter((member) => member.details).map((member) => member.identity),
  )

  const logEntries: Uint8Array[] = []
  let head: LogHead = view.head
  let { certificate } = signer
  const append = async (event: NewLogEvent): Promise<void> => {
    const entry = createLogEntry({
      treeId: view.treeId,
      after: head,
      deviceKey: signer.deviceKey,
      certificate,
      at,
      event,
    })
    logEntries.push(entry)
    head = await logHeadOf(entry)
  }
  for (const change of changes) {
    if (change.type !== 'own-identity-changed') await append(change)
    else {
      await append({ type: 'identity-changed', accountId: signerAccountId, own: change.identity })
      certificate = change.certificate
    }
  }
  await append({
    type: 'key-rotated',
    treeKey: main.keyring.current,
    detailsKey: details.keyring.current,
    cutoffs,
  })

  return {
    epoch: view.epoch + 1,
    logEntries,
    cutoffs,
    keys: main.keyring,
    detailsKeys: details.keyring,
    sealedKeyrings: { main: main.sealedKeyring, details: details.sealedKeyring },
    wraps: (['main', 'details'] as const).flatMap((scope) =>
      (scope === 'main' ? main : details).wraps.map((wrap) => ({ ...wrap, scope })),
    ),
  }
}
