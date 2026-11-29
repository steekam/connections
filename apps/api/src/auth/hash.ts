const encoder = new TextEncoder()

export const sha256 = async (bytes: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))

/** HMAC-SHA256 with the server pepper. `domain` keeps the different uses apart. */
export const pepper = async (
  secret: string,
  domain: string,
  value: Uint8Array | string,
): Promise<Uint8Array> => {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const head = encoder.encode(`${domain}\0`)
  const body = typeof value === 'string' ? encoder.encode(value) : value
  const message = new Uint8Array(head.length + body.length)
  message.set(head)
  message.set(body, head.length)
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, message))
}

export const equal = (a: Uint8Array, b: Uint8Array): boolean =>
  a.byteLength === b.byteLength &&
  crypto.subtle.timingSafeEqual(a as BufferSource, b as BufferSource)

export const verifyEd25519 = async (
  publicKey: Uint8Array,
  message: Uint8Array,
  signature: Uint8Array,
): Promise<boolean> => {
  const key = await crypto.subtle.importKey(
    'raw',
    publicKey as BufferSource,
    { name: 'Ed25519' },
    false,
    ['verify'],
  )
  return crypto.subtle.verify('Ed25519', key, signature as BufferSource, message as BufferSource)
}

/** D1 returns blobs as arrays or ArrayBuffers depending on the driver. */
export const bytes = (value: unknown): Uint8Array => new Uint8Array(value as ArrayBuffer)

/** Email addresses and phone numbers, so that spacing and case do not make two accounts. */
export const normaliseLogin = (login: string): string => {
  const trimmed = login.trim().toLowerCase()
  return trimmed.includes('@') ? trimmed : trimmed.replace(/[^\d+]/g, '')
}
