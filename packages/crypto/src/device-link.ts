// Adding a device by QR scan (crypto-design §3.4). The new device shows its ephemeral X25519
// public key in a QR code; the old, unlocked device scans it and seals the UMK to that key. The
// server relays the sealed box but cannot swap the key, because the old device read it from the
// screen.
//
// The danger is a person talked into scanning someone else's code (crypto review H6). So a code
// lives for two minutes, only the "Add a new phone" screen may accept it, and sealing asks for the
// passkey or password again. The app's own rules are in docs/product/workflows.md.
//
// The other direction (review 2, F14): someone who photographs the code can answer it first with an
// account of their own, and the new phone cannot tell who sealed the box. So the new phone holds
// the key back until the person has confirmed the account name and safety code.
import { Reader, Writer, assertBytes, fromBase32, toBase32 } from './codec'
import { fail } from './errors'
import { Format, KdfContext, readPrefix, writePrefix } from './formats'
import { INTERNAL, SecretHandle, reveal } from './handles'
import {
  KEY_BYTES,
  PUBLIC_KEY_BYTES,
  boxPublicKey,
  equalBytes,
  kdf,
  openSealed,
  seal,
  sha256,
  zero,
} from './primitives'
import { DEVICE_LINK_QR_PREFIX, qrPayload } from './qr'
import { randomBytes } from './random'
import { type Identity, type PublicIdentity, openKeyBundle, safetyCode } from './identity'
import {
  type UnlockKey,
  type UserMasterKey,
  umkBytes,
  umkFromBytes,
  unwrapUserMasterKey,
} from './umk'

const REQUEST_ID_BYTES = 16
export const DEVICE_LINK_TTL_MS = 2 * 60 * 1000
// How far apart the two phones' clocks may be.
const CLOCK_SKEW_MS = 60 * 1000
const MAX_NAME_BYTES = 256

export class DeviceLinkRequest extends SecretHandle {
  readonly kind = 'device-link-request'
  // Private, so that printing or serialising the handle does not send it anywhere.
  readonly #publicKey: Uint8Array

  constructor(
    token: typeof INTERNAL,
    readonly requestId: Uint8Array,
    // Milliseconds since the Unix epoch, on the new device's clock.
    readonly expiresAt: number,
    publicKey: Uint8Array,
    secretKey: Uint8Array,
  ) {
    super(token, [secretKey])
    this.#publicKey = publicKey
  }

  // Reaches the old device only through the QR code. Never send it to the server.
  get publicKey(): Uint8Array {
    return this.#publicKey
  }
}

export function createDeviceLinkRequest(now = Date.now()): DeviceLinkRequest {
  const secretKey = randomBytes(KEY_BYTES)
  return new DeviceLinkRequest(
    INTERNAL,
    randomBytes(REQUEST_ID_BYTES),
    now + DEVICE_LINK_TTL_MS,
    boxPublicKey(secretKey),
    secretKey,
  )
}

// What lets only the new phone collect the answer. It registers the hash with the request id before
// it shows the code and sends the proof to collect. Both come from the secret key, which the code
// does not carry, so a photograph of the code collects nothing.
export function deviceLinkProof(request: DeviceLinkRequest): Uint8Array {
  return kdf(reveal(request), 1, KdfContext.linkProof)
}

export async function deviceLinkProofHash(request: DeviceLinkRequest): Promise<Uint8Array> {
  return sha256(deviceLinkProof(request))
}

export function deviceLinkQrText(request: DeviceLinkRequest): string {
  const payload = new Writer()
    .fixed(request.requestId, REQUEST_ID_BYTES)
    .fixed(request.publicKey, PUBLIC_KEY_BYTES)
    .u64(request.expiresAt)
    .finish()
  return DEVICE_LINK_QR_PREFIX + toBase32(payload)
}

export interface ScannedDeviceLink {
  requestId: Uint8Array
  publicKey: Uint8Array
  expiresAt: number
}

function assertFresh(expiresAt: number, now: number): void {
  // A code that claims to live longer than ours do is not from our app.
  if (!(now <= expiresAt && expiresAt <= now + DEVICE_LINK_TTL_MS + CLOCK_SKEW_MS)) {
    fail('expired')
  }
}

// Only the "Add a new phone" screen may call this, with what the live camera just read: never a
// picture, a link or pasted text. Every other parser rejects these codes with `wrong-purpose`.
export function parseDeviceLinkQrText(text: string, now = Date.now()): ScannedDeviceLink {
  const reader = new Reader(fromBase32(qrPayload(text, DEVICE_LINK_QR_PREFIX)))
  const scanned = {
    requestId: reader.fixed(REQUEST_ID_BYTES),
    publicKey: reader.fixed(PUBLIC_KEY_BYTES),
    expiresAt: reader.u64(),
  }
  reader.end()
  assertFresh(scanned.expiresAt, now)
  return scanned
}

export interface Reauthentication {
  // Derived from the passkey assertion or password the person gave just now.
  unlockKey: UnlockKey
  // The account's wrap for that method.
  wrappedUmk: Uint8Array
}

// Old device: seal the master key to the scanned key. There is no way to pass the master key in:
// `reauthenticate` must ask for the passkey or password again, and the key it unwraps is what gets
// sealed. The unlock key it returns is disposed.
export async function sealDeviceLink(options: {
  scanned: ScannedDeviceLink
  accountId: string
  // Shown on the new phone before it takes the account.
  accountName: string
  reauthenticate: () => Promise<Reauthentication>
  now?: () => number
}): Promise<Uint8Array> {
  const { scanned, accountId, accountName, reauthenticate, now = Date.now } = options
  assertBytes(scanned.requestId, REQUEST_ID_BYTES, 'requestId')
  assertBytes(scanned.publicKey, PUBLIC_KEY_BYTES, 'publicKey')
  assertFresh(scanned.expiresAt, now())
  const { unlockKey, wrappedUmk } = await reauthenticate()
  let umk: UserMasterKey
  try {
    umk = unwrapUserMasterKey(unlockKey, wrappedUmk, accountId)
  } finally {
    unlockKey.dispose()
  }
  try {
    // The person may have taken a while.
    assertFresh(scanned.expiresAt, now())
    const plaintext = writePrefix(new Writer(), Format.deviceLink)
      .id(accountId, 'accountId')
      .fixed(scanned.requestId, REQUEST_ID_BYTES)
      .fixed(umkBytes(umk), KEY_BYTES)
      .str(accountName, MAX_NAME_BYTES)
      .finish()
    try {
      return seal(plaintext, scanned.publicKey)
    } finally {
      zero(plaintext)
    }
  } finally {
    umk.dispose()
  }
}

export interface LinkedAccount {
  accountId: string
  userMasterKey: UserMasterKey
  identity: Identity
  previous: Identity[]
  retired: PublicIdentity[]
  keyBundleVersion: number
}

export interface PendingDeviceLink {
  accountId: string
  accountName: string
  // Must equal the one the old phone shows on its own profile.
  safetyCode: string
  // Call only after the person answered "Is this you?" with yes. Once.
  confirm(): LinkedAccount
  // Wipes the keys. The app then removes this device from the account.
  reject(): void
}

// New device: open the sealed master key and the account's key bundle. Nothing can be used until
// confirm(). The caller then creates a device key, certifies it with the identity and registers it.
export function openDeviceLink(
  request: DeviceLinkRequest,
  sealed: Uint8Array,
  options: { keyBundle: Uint8Array; now?: number },
): PendingDeviceLink {
  const { keyBundle, now = Date.now() } = options
  if (now > request.expiresAt + CLOCK_SKEW_MS) fail('expired')
  const plaintext = openSealed(sealed, request.publicKey, reveal(request))
  let accountId: string
  let accountName: string
  let userMasterKey: UserMasterKey
  try {
    const reader = new Reader(plaintext)
    readPrefix(reader, Format.deviceLink)
    accountId = reader.id()
    if (!equalBytes(reader.fixed(REQUEST_ID_BYTES), request.requestId)) fail('wrong-context')
    const umk = reader.fixed(KEY_BYTES)
    accountName = reader.str(MAX_NAME_BYTES)
    reader.end()
    userMasterKey = umkFromBytes(umk)
  } finally {
    zero(plaintext)
  }
  const { identity, previous, retired, version } = openKeyBundle(
    userMasterKey,
    keyBundle,
    accountId,
  )
  let open = true
  const settle = (): void => {
    if (!open) fail('invalid-argument', 'this link is already settled')
    open = false
  }
  return {
    accountId,
    accountName,
    safetyCode: safetyCode(identity.signPublicKey, identity.boxPublicKey),
    confirm() {
      settle()
      return { accountId, userMasterKey, identity, previous, retired, keyBundleVersion: version }
    },
    reject() {
      settle()
      userMasterKey.dispose()
      for (const one of [identity, ...previous]) one.dispose()
    },
  }
}
