// Master key rotation (crypto-design §9.1). Removing a trustee, replacing a recovery kit, changing
// a password after a leak or losing an unlocked phone must leave old secrets useless, so the master
// key itself changes: new key, new key bundle, new wraps, new vault key.
import { fail } from './errors'
import { type Identity, generateIdentity, sealKeyBundle } from './identity'
import {
  type UnlockKey,
  type UnlockMethod,
  type UserMasterKey,
  generateUserMasterKey,
  wrapUserMasterKey,
} from './umk'

export interface MasterKeyRotation {
  userMasterKey: UserMasterKey
  // The same handle that was passed in, unless the identity was replaced.
  identity: Identity
  keyBundle: Uint8Array
  keyBundleVersion: number
  // In the order of `unlockKeys`.
  wraps: { method: UnlockMethod; wrappedUmk: Uint8Array }[]
}

// `unlockKeys` holds one freshly derived key for every unlock method that stays. A method that is
// not listed must be deleted on the server in the same request. Trusted-relative recovery needs a
// new share set made with the returned identity (createSocialRecovery), then a wrap of the returned
// master key under its unlock key.
export function rotateMasterKey(options: {
  accountId: string
  identity: Identity
  // The version of the bundle being replaced.
  keyBundleVersion: number
  unlockKeys: readonly UnlockKey[]
  // For a lost unlocked phone or a suspected account takeover: that device held the identity keys.
  // Other members learn the new identity from a membership log entry made after a fresh QR scan.
  replaceIdentity: boolean
}): MasterKeyRotation {
  const { accountId, unlockKeys } = options
  if (unlockKeys.length === 0) fail('invalid-argument', 'at least one unlock method must remain')
  const userMasterKey = generateUserMasterKey()
  const identity = options.replaceIdentity ? generateIdentity() : options.identity
  const keyBundleVersion = options.keyBundleVersion + 1
  return {
    userMasterKey,
    identity,
    keyBundle: sealKeyBundle(userMasterKey, identity, accountId, keyBundleVersion),
    keyBundleVersion,
    wraps: unlockKeys.map((unlockKey) => ({
      method: unlockKey.method,
      wrappedUmk: wrapUserMasterKey(unlockKey, userMasterKey, accountId),
    })),
  }
}
