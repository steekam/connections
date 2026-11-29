// Adding a device by QR scan (crypto-design §3.4). The new device shows its ephemeral X25519
// public key in a QR code; the old, unlocked device scans it and seals the UMK to that key. The
// server relays the sealed box but cannot swap the key, because the old device read it from the
// screen.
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
import { type UserMasterKey, umkBytes, umkFromBytes } from './umk'

const REQUEST_ID_BYTES = 16

export class DeviceLinkRequest extends SecretHandle {
  readonly kind = 'device-link-request'
  // Private, so that printing or serialising the handle does not send it anywhere.
  readonly #publicKey: Uint8Array

  constructor(
    token: typeof INTERNAL,
    readonly requestId: Uint8Array,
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

export function createDeviceLinkRequest(): DeviceLinkRequest {
  const secretKey = randomBytes(KEY_BYTES)
  return new DeviceLinkRequest(
    INTERNAL,
    randomBytes(REQUEST_ID_BYTES),
    boxPublicKey(secretKey),
    secretKey,
  )
}

export function deviceLinkQrText(request: DeviceLinkRequest): string {
  const payload = new Uint8Array(REQUEST_ID_BYTES + PUBLIC_KEY_BYTES)
  payload.set(request.requestId)
  payload.set(request.publicKey, REQUEST_ID_BYTES)
  return DEVICE_LINK_QR_PREFIX + toBase32(payload)
}

export interface ScannedDeviceLink {
  requestId: Uint8Array
  publicKey: Uint8Array
}

export function parseDeviceLinkQrText(text: string): ScannedDeviceLink {
  const payload = fromBase32(qrPayload(text, DEVICE_LINK_QR_PREFIX))
  if (payload.length !== REQUEST_ID_BYTES + PUBLIC_KEY_BYTES) fail('malformed')
  return {
    requestId: payload.slice(0, REQUEST_ID_BYTES),
    publicKey: payload.slice(REQUEST_ID_BYTES),
  }
}

// Old device: seal the UMK and account id to the scanned key.
export function sealDeviceLink(
  umk: UserMasterKey,
  accountId: string,
  scanned: ScannedDeviceLink,
): Uint8Array {
  assertBytes(scanned.requestId, REQUEST_ID_BYTES, 'requestId')
  assertBytes(scanned.publicKey, PUBLIC_KEY_BYTES, 'publicKey')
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
}

// New device: open the sealed UMK. The caller then unlocks the key bundle with it, creates a
// device key and asks the old device for a certificate.
export function openDeviceLink(
  request: DeviceLinkRequest,
  sealed: Uint8Array,
): { accountId: string; userMasterKey: UserMasterKey } {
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
