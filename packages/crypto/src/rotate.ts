// Master key rotation (crypto-design §9.1): new key, new key bundle, new wraps, new vault key.
//
// A new master key alone revokes nobody. Whoever holds an old secret with a copy of the old wrap
// and bundle already has the identity keys, and those open every later tree key wrap and certify
// new devices (review 2, F5). So every rotation that is meant to shut someone out also replaces the
// identity (brief 31); only routine hygiene keeps it, and the app never presents that as revoking
// anyone. The caller names the reason and cannot choose otherwise.
import { fail } from './errors'
import {
  type Identity,
  type OpenedKeyBundle,
  type PublicIdentity,
  generateIdentity,
  sealKeyBundle,
} from './identity'
import {
  type UnlockKey,
  type UnlockMethod,
  type UserMasterKey,
  generateUserMasterKey,
  wrapUserMasterKey,
} from './umk'

export type RotationReason =
  | 'lost-device'
  | 'leaked-password'
  | 'trustee-removed'
  | 'recovery-kit-replaced'
  | 'after-recovery'
  // Routine. Revokes nobody.
  | 'hygiene'

const REPLACES_IDENTITY: Record<RotationReason, boolean> = {
  'lost-device': true,
  'leaked-password': true,
  'trustee-removed': true,
  'recovery-kit-replaced': true,
  'after-recovery': true,
  hygiene: false,
}

export interface MasterKeyRotation {
  userMasterKey: UserMasterKey
  // The same handle that was passed in, unless the identity was replaced.
  identity: Identity
  previous: Identity[]
  retired: PublicIdentity[]
  identityReplaced: boolean
  keyBundle: Uint8Array
  keyBundleVersion: number
  // In the order of `unlockKeys`.
  wraps: { method: UnlockMethod; wrappedUmk: Uint8Array }[]
}

// `current` is what openKeyBundle returned, so that no earlier identity can be left behind.
// `unlockKeys` holds one freshly derived key for every unlock method that stays. A method that is
// not listed must be deleted on the server in the same request. Trusted-relative recovery needs a
// new share set made with the returned identity (createSocialRecovery), then a wrap of the returned
// master key under its unlock key.
//
// After a replaced identity: each tree's owner records the new one (`identity changed`, after a
// fresh QR scan), and until a tree's log does, this device keeps using the old identity there
// (identityForTree). Drop old secrets only with retireMovedIdentities.
export function rotateMasterKey(options: {
  accountId: string
  current: OpenedKeyBundle
  unlockKeys: readonly UnlockKey[]
  reason: RotationReason
}): MasterKeyRotation {
  const { accountId, current, unlockKeys, reason } = options
  if (unlockKeys.length === 0) fail('invalid-argument', 'at least one unlock method must remain')
  const identityReplaced = REPLACES_IDENTITY[reason]
  if (identityReplaced === undefined) fail('invalid-argument', 'reason')
  const userMasterKey = generateUserMasterKey()
  const identity = identityReplaced ? generateIdentity() : current.identity
  const previous = identityReplaced
    ? [current.identity, ...current.previous]
    : [...current.previous]
  const history = { previous, retired: [...current.retired] }
  const keyBundleVersion = current.version + 1
  return {
    userMasterKey,
    identity,
    ...history,
    identityReplaced,
    keyBundle: sealKeyBundle(userMasterKey, identity, accountId, keyBundleVersion, history),
    keyBundleVersion,
    wraps: unlockKeys.map((unlockKey) => ({
      method: unlockKey.method,
      wrappedUmk: wrapUserMasterKey(unlockKey, userMasterKey, accountId),
    })),
  }
}
