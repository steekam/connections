/**
 * The account on this phone: making one, opening it, bringing one over, the recovery page and
 * adding another phone. Keys live only in this module's memory and are lost on lock.
 */
import {
  createDeviceLinkRequest,
  createPasswordUnlock,
  derivePasskeyUnlock,
  deriveVaultKey,
  derivePasswordUnlock,
  deviceLinkProof,
  deviceLinkProofHash,
  deviceLinkQrText,
  generateDeviceKey,
  generateIdentity,
  generateLocalKey,
  generateRecoveryKit,
  generateUserMasterKey,
  init,
  issueDeviceCertificate,
  openDeviceLink,
  openKeyBundle,
  parseDeviceLinkQrText,
  recoveryKitFromQrText,
  recoveryKitKeys,
  recoveryKitQrText,
  recoveryKitWords,
  safetyCode,
  sealDeviceLink,
  sealKeyBundle,
  sign,
  unwrapDeviceKey,
  unwrapLocalKey,
  unwrapUserMasterKey,
  wrapDeviceKey,
  wrapLocalKey,
  wrapUserMasterKey,
  type DeviceKey,
  type Identity,
  type LocalKey,
  type LinkedTree,
  type PendingDeviceLink,
  type RecoveryKit,
  type UnlockKey,
  type UserMasterKey,
  type VaultKey,
} from '@tawi/crypto'
import type { AccountId, DeviceId, FreshProof } from '@tawi/api-contract'
import { newId } from '@tawi/domain'
import type { AccountRow } from '../data/db'
import { loadMembership } from '../data/membership'
import {
  currentDevice,
  db,
  deviceRecord,
  familyVault,
  openFamily,
  updateDevice,
} from '../state/family'
import { action, timing } from '../support/telemetry'
import { api, refusal } from './api'
import { createLocalVault } from './local-vault'
import { createPasskey, usePasskey } from './passkey'

type Unlocked = {
  row: AccountRow
  umk: UserMasterKey
  localKey: LocalKey
  deviceKey: DeviceKey
}

let unlocked: Unlocked | undefined

const current = (): Unlocked => {
  if (!unlocked) throw new Error('locked')
  return unlocked
}

const b64url = (data: Uint8Array): string =>
  btoa(String.fromCharCode(...data))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

export const accountRow = () => db.account.get('local')

/** How the person will open this phone. */
export type LockChoice = { password: string } | { passkey: true }

type Wraps = Pick<AccountRow, 'password' | 'passkey'>

const passwordWrap = async (
  umk: UserMasterKey,
  accountId: string,
  password: string,
  onServer: boolean,
) => {
  const { unlockKey, authKey, params } = await createPasswordUnlock(password)
  const wrappedUmk = wrapUserMasterKey(unlockKey, umk, accountId)
  return { authKey, row: { ...params, wrappedUmk, onServer } }
}

const passkeyWrap = (
  umk: UserMasterKey,
  accountId: string,
  passkey: { credentialId: Uint8Array; prf: Uint8Array },
  onServer: boolean,
) => {
  const wrappedUmk = wrapUserMasterKey(derivePasskeyUnlock(passkey.prf), umk, accountId)
  passkey.prf.fill(0)
  return { credentialId: passkey.credentialId, wrappedUmk, onServer }
}

/** A way to open this phone that the server does not need to know. */
const localWraps = async (
  umk: UserMasterKey,
  accountId: string,
  name: string,
  choice: LockChoice,
): Promise<Wraps> =>
  'password' in choice
    ? { password: (await passwordWrap(umk, accountId, choice.password, false)).row }
    : {
        passkey: passkeyWrap(umk, accountId, await createPasskey(accountId, name), false),
      }

const newDevice = (accountId: string, identity: Identity) => {
  const deviceId = newId('device')
  const deviceKey = generateDeviceKey()
  const certificate = issueDeviceCertificate(identity, {
    accountId,
    deviceId,
    devicePublicKey: deviceKey.publicKey,
    createdAt: Date.now(),
  })
  return { deviceId, deviceKey, certificate }
}

/** Writes what unlock needs, then opens the family. */
const keep = async (
  accountId: string,
  umk: UserMasterKey,
  keyBundle: Uint8Array,
  device: ReturnType<typeof newDevice>,
  wraps: Wraps,
  initial: { name?: string; kit?: string; kitSaved?: boolean },
): Promise<void> => {
  const { deviceId, deviceKey, certificate } = device
  const localKey = generateLocalKey()
  const row: AccountRow = {
    id: 'local',
    accountId,
    deviceId,
    certificate,
    wrappedDeviceKey: wrapDeviceKey(localKey, deviceKey, deviceId),
    wrappedLocalKey: wrapLocalKey(umk, localKey, deviceId),
    keyBundle,
    ...wraps,
  }
  // A phone with no account row holds nothing it can still open: a row left behind by a write that
  // outlived a cleared database is sealed under a key that is gone, and would fail every unlock.
  await db.transaction('rw', db.tables, async () => {
    await Promise.all(db.tables.map((table) => table.clear()))
    await db.account.put(row)
  })
  unlocked = { row, umk, localKey, deviceKey }
  await openFamily(createLocalVault(localKey), accountId, initial)
}

export type SignUp = { name: string } & ({ passkey: true } | { login: string; password: string })

export const createAccount = (input: SignUp): Promise<void> =>
  action('sign-up', () => makeAccount(input))

const makeAccount = async (input: SignUp): Promise<void> => {
  await init()
  const accountId = newId('account')
  const umk = generateUserMasterKey()
  const identity = generateIdentity()
  const keyBundle = sealKeyBundle(umk, identity, accountId, 1)
  const device = newDevice(accountId, identity)
  const payload = {
    id: accountId as unknown as AccountId,
    signPk: identity.signPublicKey,
    boxPk: identity.boxPublicKey,
    keyBundle,
    device: {
      id: device.deviceId as unknown as DeviceId,
      signPk: device.deviceKey.publicKey,
      certificate: device.certificate,
    },
  }
  let wraps: Wraps
  if ('passkey' in input) {
    const { challenge } = await api((client) => client.sessions.passkeyOptions())
    const passkey = await createPasskey(accountId, input.name, challenge)
    const wrap = passkeyWrap(umk, accountId, passkey, true)
    await api((client) =>
      client.accounts.create({
        payload: {
          ...payload,
          passkey: {
            clientDataJson: passkey.clientDataJson,
            attestationObject: passkey.attestationObject,
            wrappedUmk: wrap.wrappedUmk,
          },
        },
      }),
    )
    wraps = { passkey: wrap }
  } else {
    const { login, password } = input
    const { authKey, row } = await passwordWrap(umk, accountId, password, true)
    await api((client) =>
      client.accounts.create({
        payload: {
          ...payload,
          password: {
            login,
            kdfSalt: row.salt,
            kdfOpslimit: row.opslimit,
            kdfMemlimit: row.memlimit,
            authKey,
            wrappedUmk: row.wrappedUmk,
          },
          ...(login.includes('@') ? { email: login } : {}),
        },
      }),
    )
    wraps = { password: row }
  }
  identity.dispose()
  await keep(accountId, umk, keyBundle, device, wraps, { name: input.name, kitSaved: false })
}

/** What this phone signs with, for the sync engine and the membership log. */
export const signer = () => {
  const { row, deviceKey } = current()
  return {
    accountId: row.accountId,
    deviceId: row.deviceId,
    deviceKey,
    certificate: row.certificate,
  }
}

/** The account's identity keys. Dispose them when done. */
export const myIdentity = (): Identity => {
  const { row, umk } = current()
  return openKeyBundle(umk, row.keyBundle, row.accountId).identity
}

/** The key that locks the account's vault on the server. Dispose it when done. */
export const vaultKey = (): VaultKey => {
  const { row, umk } = current()
  return deriveVaultKey(umk, row.accountId)
}

/** The unlock key for one of this phone's own methods. */
const reauthenticate = async (
  row: AccountRow,
  password: string | undefined,
): Promise<{ unlockKey: UnlockKey; wrappedUmk: Uint8Array }> => {
  if (password !== undefined && row.password) {
    const { salt, opslimit, memlimit, wrappedUmk } = row.password
    const { unlockKey } = await derivePasswordUnlock(password, { salt, opslimit, memlimit })
    return { unlockKey, wrappedUmk }
  }
  const { credentialId, wrappedUmk } = row.passkey!
  const { prf } = await usePasskey({ credentialId })
  const unlockKey = derivePasskeyUnlock(prf!)
  prf!.fill(0)
  return { unlockKey, wrappedUmk }
}

/** Opens the phone. No password means the passkey. Works without internet. */
export const unlock = (password?: string): Promise<void> =>
  action('unlock', () => unlockWith(password))

const unlockWith = async (password?: string): Promise<void> => {
  await init()
  const row = (await accountRow())!
  // Stretching the password is slow on purpose, so it is timed apart from the rest.
  const stretching = performance.now()
  const { unlockKey, wrappedUmk } = await reauthenticate(row, password)
  timing('unlock', performance.now() - stretching)
  const umk = unwrapUserMasterKey(unlockKey, wrappedUmk, row.accountId)
  const localKey = unwrapLocalKey(umk, row.wrappedLocalKey, row.deviceId)
  const deviceKey = unwrapDeviceKey(localKey, row.wrappedDeviceKey, row.deviceId)
  unlocked = { row, umk, localKey, deviceKey }
  await openFamily(createLocalVault(localKey), row.accountId)
}

/** A full session for this phone, signing in with the device key when the old one has ended. */
export const ensureSession = async (): Promise<void> => {
  const { row, deviceKey } = current()
  try {
    await api((client) => client.accounts.me())
  } catch (error) {
    if (refusal(error) !== 'Unauthorized') throw error
    const { challenge } = await api((client) => client.sessions.passkeyOptions())
    await api((client) =>
      client.sessions.device({
        payload: {
          deviceId: row.deviceId as DeviceId,
          challenge,
          signature: sign(deviceKey, 'session', challenge),
        },
      }),
    )
  }
}

// --- Bringing an account to this phone -------------------------------------------------------

/** Signed in, but this phone has no way to open itself yet. */
export type Arrival = {
  accountId: string
  umk: UserMasterKey
  keyBundle: Uint8Array
  name?: string
  kit?: string
  /** Shared families the old phone holds, to be opened once this phone is locked. */
  trees?: LinkedTree[]
}

/** A locked phone never takes in another account over the one it holds. */
const refuseOtherAccount = async (accountId: string): Promise<void> => {
  const here = await accountRow()
  if (!here || here.accountId === accountId) return
  await api((client) => client.sessions.signOut())
  throw new Error('other-account')
}

/** Back into the copy this phone already holds, with a new way to open it. */
const reopen = async (
  here: AccountRow,
  { accountId, umk, name = '', kit }: Arrival,
  lock: LockChoice | { wraps: Wraps },
): Promise<void> => {
  const localKey = unwrapLocalKey(umk, here.wrappedLocalKey, here.deviceId)
  const deviceKey = unwrapDeviceKey(localKey, here.wrappedDeviceKey, here.deviceId)
  const wraps = 'wraps' in lock ? lock.wraps : await localWraps(umk, accountId, name, lock)
  const row = { ...here, ...wraps }
  await db.account.put(row)
  unlocked = { row, umk, localKey, deviceKey }
  await openFamily(createLocalVault(localKey), accountId)
  if (kit) updateDevice({ kit, kitSaved: true, kitDraft: undefined })
}

/**
 * Registers this phone and keeps the account on it. True when the phone already held the account,
 * locked: then nothing is brought over, and its own copy is open again.
 */
export const finishArrival = async (
  arrival: Arrival,
  lock: LockChoice | { wraps: Wraps },
): Promise<boolean> => {
  const { accountId, umk, keyBundle, name = '', kit } = arrival
  await refuseOtherAccount(accountId)
  const here = await accountRow()
  if (here) {
    await reopen(here, arrival, lock)
    return true
  }
  const wraps = 'wraps' in lock ? lock.wraps : await localWraps(umk, accountId, name, lock)
  const { identity } = openKeyBundle(umk, keyBundle, accountId)
  const device = newDevice(accountId, identity)
  identity.dispose()
  await api((client) =>
    client.devices.enrol({
      payload: {
        id: device.deviceId as unknown as DeviceId,
        signPk: device.deviceKey.publicKey,
        certificate: device.certificate,
      },
    }),
  )
  const me = await api((client) => client.accounts.me())
  await keep(accountId, umk, keyBundle, device, wraps, {
    name,
    ...(kit ? { kit } : {}),
    kitSaved: me.hasRecoveryKit,
  })
  return false
}

export const signInWithPassword = (login: string, password: string): Promise<void> =>
  action('sign-in', () => passwordSignIn(login, password))

const passwordSignIn = async (login: string, password: string): Promise<void> => {
  await init()
  const params = await api((client) => client.sessions.passwordParams({ payload: { login } }))
  const kdf = {
    salt: params.kdfSalt,
    opslimit: params.kdfOpslimit,
    memlimit: params.kdfMemlimit,
  }
  const { unlockKey, authKey } = await derivePasswordUnlock(password, kdf)
  const session = await api((client) => client.sessions.password({ payload: { login, authKey } }))
  const umk = unwrapUserMasterKey(unlockKey, session.wrappedUmk, session.accountId)
  await finishArrival(
    { accountId: session.accountId, umk, keyBundle: session.keyBundle },
    {
      wraps: { password: { ...kdf, wrappedUmk: session.wrappedUmk, onServer: true } },
    },
  )
}

export const signInWithPasskey = (): Promise<void> => action('sign-in', passkeySignIn)

const passkeySignIn = async (): Promise<void> => {
  await init()
  const { challenge } = await api((client) => client.sessions.passkeyOptions())
  const { assertion, prf } = await usePasskey({ challenge })
  const session = await api((client) => client.sessions.passkey({ payload: assertion }))
  if (!prf || !session.wrappedUmk) throw new Error('passkey-cannot-unlock')
  const umk = unwrapUserMasterKey(derivePasskeyUnlock(prf), session.wrappedUmk, session.accountId)
  prf.fill(0)
  await finishArrival(
    { accountId: session.accountId, umk, keyBundle: session.keyBundle },
    {
      wraps: {
        passkey: {
          credentialId: assertion.credentialId,
          wrappedUmk: session.wrappedUmk,
          onServer: true,
        },
      },
    },
  )
}

export const signInWithKit = (kit: RecoveryKit): Promise<Arrival> =>
  action('sign-in', () => kitSignIn(kit))

const kitSignIn = async (kit: RecoveryKit): Promise<Arrival> => {
  await init()
  const { kitId, authKey, unlockKey } = recoveryKitKeys(kit)
  const session = await api((client) => client.recovery.kit({ payload: { kitId, authKey } }))
  await refuseOtherAccount(session.accountId)
  return {
    accountId: session.accountId,
    umk: unwrapUserMasterKey(unlockKey, session.wrappedUmk, session.accountId),
    keyBundle: session.keyBundle,
    kit: recoveryKitQrText(kit),
  }
}

// --- The recovery page -----------------------------------------------------------------------

/**
 * A page to save: the one already shown, if it was never saved, unless a fresh one is asked for.
 * It is kept in the device record, sealed like everything else on this phone.
 */
export const newRecoveryPage = async (afresh = false) => {
  await init()
  const draft = afresh ? undefined : currentDevice()?.kitDraft
  const kit = draft ? recoveryKitFromQrText(draft) : generateRecoveryKit()
  const qrText = recoveryKitQrText(kit)
  if (!draft) updateDevice({ kitDraft: qrText })
  return { kit, words: await recoveryKitWords(kit), qrText }
}

/** The page this phone saved, to show again. Undefined when this phone does not hold it. */
export const savedRecoveryPage = async () => {
  const text = deviceRecord()?.kit
  if (!text) return undefined
  await init()
  const kit = recoveryKitFromQrText(text)
  return { kit, words: await recoveryKitWords(kit), qrText: text }
}

/**
 * Replacing an earlier page needs proof: the old page's code when this phone has it, otherwise
 * the person's password or passkey.
 */
export const saveRecoveryPage = async (kit: RecoveryKit, password?: string): Promise<void> => {
  const { row, umk } = current()
  const { kitId, authKey, unlockKey } = recoveryKitKeys(kit)
  const wrappedUmk = wrapUserMasterKey(unlockKey, umk, row.accountId)
  await ensureSession()
  const { hasRecoveryKit } = await api((client) => client.accounts.me())
  let proof: typeof FreshProof.Type | undefined
  const old = deviceRecord()?.kit
  if (hasRecoveryKit && old) {
    proof = {
      method: 'recovery-kit' as const,
      ...recoveryKitKeys(recoveryKitFromQrText(old)),
    }
  } else if (hasRecoveryKit && password !== undefined && row.password?.onServer) {
    const { salt, opslimit, memlimit } = row.password
    const derived = await derivePasswordUnlock(password, { salt, opslimit, memlimit })
    proof = { method: 'password' as const, authKey: derived.authKey }
  } else if (hasRecoveryKit && row.passkey?.onServer) {
    const { challenge } = await api((client) => client.sessions.passkeyOptions())
    const { assertion } = await usePasskey({ credentialId: row.passkey.credentialId, challenge })
    proof = { method: 'passkey' as const, ...assertion }
  }
  await api((client) =>
    client.accounts.recoveryKit({
      payload: { kitId, authKey, wrappedUmk, ...(proof ? { proof } : {}) },
    }),
  )
  updateDevice({ kit: recoveryKitQrText(kit), kitSaved: true, kitDraft: undefined })
}

/** Whether a fresh proof will ask for the password: no saved page, and a password opens this phone. */
export const proofNeedsPassword = async (): Promise<boolean> => {
  const row = await accountRow()
  return !deviceRecord()?.kit && !!row?.password?.onServer
}

/**
 * Proof that the person is here now, for changes a session alone must not make: the saved recovery
 * page when this phone has it, otherwise the password or passkey that opens this phone.
 */
export const freshProof = async (password?: string): Promise<typeof FreshProof.Type> => {
  const { row } = current()
  const kit = deviceRecord()?.kit
  if (kit) return { method: 'recovery-kit', ...recoveryKitKeys(recoveryKitFromQrText(kit)) }
  if (password !== undefined && row.password?.onServer) {
    const { salt, opslimit, memlimit } = row.password
    const derived = await derivePasswordUnlock(password, { salt, opslimit, memlimit })
    return { method: 'password', authKey: derived.authKey }
  }
  if (row.passkey?.onServer) {
    const { challenge } = await api((client) => client.sessions.passkeyOptions())
    const { assertion } = await usePasskey({ credentialId: row.passkey.credentialId, challenge })
    return { method: 'passkey', ...assertion }
  }
  throw new Error('no-proof')
}

/** The account's master key under a trusted-person set's key, for the server to keep. */
export const wrapForTrustedPeople = (unlockKey: UnlockKey): Uint8Array => {
  const { row, umk } = current()
  return wrapUserMasterKey(unlockKey, umk, row.accountId)
}

// --- Adding a phone --------------------------------------------------------------------------

/** The new phone: a code to show, and a way to wait for the old phone's answer. */
export const startPairing = async () => {
  await init()
  const request = createDeviceLinkRequest()
  const requestId = b64url(request.requestId)
  const proofHash = await deviceLinkProofHash(request)
  await api((client) => client.devices.pairingCreate({ payload: { requestId, proofHash } }))
  return {
    qrText: deviceLinkQrText(request),
    expiresAt: request.expiresAt,
    /** Nothing until the old phone has answered. */
    async collect(): Promise<(PendingDeviceLink & { keyBundle: Uint8Array }) | undefined> {
      try {
        const answer = await api((client) =>
          client.devices.pairingCollect({
            params: { requestId },
            payload: { proof: deviceLinkProof(request) },
          }),
        )
        const pending = openDeviceLink(request, answer.sealed, { keyBundle: answer.keyBundle })
        return Object.assign(pending, { keyBundle: answer.keyBundle })
      } catch (error) {
        if (refusal(error) === 'NotFound') return undefined
        throw error
      }
    },
  }
}

/** This account's safety code, shown on both phones. */
export const mySafetyCode = (): string => {
  const { row, umk } = current()
  const { identity } = openKeyBundle(umk, row.keyBundle, row.accountId)
  const code = safetyCode(identity.signPublicKey, identity.boxPublicKey)
  identity.dispose()
  return code
}

/** Throws unless `text` is a live "new phone" code. */
export const readPhoneCode = async (text: string) => {
  await init()
  return parseDeviceLinkQrText(text)
}

/**
 * The shared family this phone holds, with the newest membership log head it has verified: what
 * the new phone needs to tell the real log from one the server made up.
 */
const sharedTrees = async (): Promise<LinkedTree[]> => {
  const device = deviceRecord()
  if (!device?.shared || !device.treeId) return []
  const stored = await loadMembership(db, familyVault(), device.treeId)
  if (!stored?.anchor.head) return []
  return [
    {
      treeId: device.treeId,
      head: stored.anchor.head,
      ...(device.meId ? { meId: device.meId } : {}),
    },
  ]
}

/** The old phone: asks for the fingerprint or password again, then sends the account. */
export const sendToNewPhone = async (
  scanned: ReturnType<typeof parseDeviceLinkQrText>,
  password?: string,
): Promise<void> => {
  const { row } = current()
  await ensureSession()
  const sealed = await sealDeviceLink({
    scanned,
    accountId: row.accountId,
    accountName: deviceRecord()?.name || 'My family',
    trees: await sharedTrees(),
    reauthenticate: () => reauthenticate(row, password),
  })
  await api((client) =>
    client.devices.pairingAnswer({
      params: { requestId: b64url(scanned.requestId) },
      payload: { sealed },
    }),
  )
}

export const myPhones = async () => {
  await ensureSession()
  return api((client) => client.devices.list())
}

export const removePhone = async (deviceId: string): Promise<void> => {
  await ensureSession()
  await api((client) => client.devices.revoke({ params: { deviceId: deviceId as DeviceId } }))
}
