// Adding a device by QR scan (crypto-design §3.4). The new device shows its ephemeral X25519
// public key in a QR code; the old, unlocked device scans it and seals the UMK to that key. The
// server relays the sealed box but cannot swap the key, because the old device read it from the
// screen.
//
// The danger is a person talked into scanning someone else's code (crypto review H6). So a code
// lives for two minutes, only the "Add a new phone" screen may accept it, and sealing asks for the
// passkey or password again. The app's own rules are in docs/product/workflows.md.
import { Reader, Writer, assertBytes, fromBase32, toBase32 } from './codec'
import { fail } from './errors'
import { Format, readPrefix, writePrefix } from './formats'
import { INTERNAL, SecretHandle, reveal } from './handles'
import {
  KEY_BYTES,
  PUBLIC_KEY_BYTES,
  boxPublicKey,
  equalBytes,
  openSealed,
  seal,
  zero,
} from './primitives'
import { DEVICE_LINK_QR_PREFIX, qrPayload } from './qr'
import { randomBytes } from './random'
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
  reauthenticate: () => Promise<Reauthentication>
  now?: () => number
}): Promise<Uint8Array> {
  const { scanned, accountId, reauthenticate, now = Date.now } = options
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

// New device: open the sealed UMK. The caller then opens the key bundle with it, creates a device
// key, certifies it with the identity key and registers it.
export function openDeviceLink(
  request: DeviceLinkRequest,
  sealed: Uint8Array,
  now = Date.now(),
): { accountId: string; userMasterKey: UserMasterKey } {
  if (now > request.expiresAt + CLOCK_SKEW_MS) fail('expired')
  const plaintext = openSealed(sealed, request.publicKey, reveal(request))
  try {
    const reader = new Reader(plaintext)
    readPrefix(reader, Format.deviceLink)
    const accountId = reader.id()
    if (!equalBytes(reader.fixed(REQUEST_ID_BYTES), request.requestId)) fail('wrong-context')
    const umk = reader.fixed(KEY_BYTES)
    reader.end()
    return { accountId, userMasterKey: umkFromBytes(umk) }
  } finally {
    zero(plaintext)
  }
}
