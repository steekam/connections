/** A phone for the API tests: WebCrypto keys, certificates and a software passkey. */
import { env } from 'cloudflare:workers'
import { makeApp } from '../../src/app'
import { b64url, newId, url } from './helpers'

const app = makeApp(env)
const encoder = new TextEncoder()
export const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
export const concat = (...parts: Uint8Array[]) =>
  Uint8Array.from(parts.flatMap((part) => [...part]))
export const sha256 = async (bytes: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
export const fromB64url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))

/** A browser: keeps cookies and sends the app's header. */
export const browser = () => {
  const jar = new Map<string, string>()
  const call = async (
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const response = await app.fetch(
      new Request(url(path), {
        method,
        headers: {
          'x-tawi-request': '1',
          // A new address each time, so that only the per-account limits are under test.
          'cf-connecting-ip': newId(),
          'Content-Type': 'application/json',
          Cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; '),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
    const cookies = response.headers.getSetCookie()
    for (const cookie of cookies) {
      const [name, value] = cookie.split(';')[0]!.split('=') as [string, string]
      if (value) jar.set(name, value)
      else jar.delete(name)
    }
    const text = await response.text()
    return {
      status: response.status,
      cookies,
      body: (text ? JSON.parse(text) : undefined) as any,
    }
  }
  return { jar, call }
}

export const signingKey = async () => {
  const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign'])) as CryptoKeyPair
  return {
    publicKey: new Uint8Array(
      (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer,
    ),
    sign: async (message: Uint8Array) =>
      new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, message)),
  }
}
export type SigningKey = Awaited<ReturnType<typeof signingKey>>

const id = (value: string) => concat(Uint8Array.of(0, value.length), encoder.encode(value))
const u64 = (value: number) => {
  const out = new Uint8Array(8)
  new DataView(out.buffer).setBigUint64(0, BigInt(value))
  return out
}

/** The layout of packages/crypto/FORMATS.md; `signingMessage` comes from the server's parser. */
export const certificate = async (
  identity: SigningKey,
  accountId: string,
  deviceId: string,
  devicePk: Uint8Array,
) => {
  const { parseDeviceCertificate } = await import('@tawi/crypto/wire')
  const body = concat(Uint8Array.of(6, 1), id(accountId), id(deviceId), devicePk, u64(Date.now()))
  const unsigned = parseDeviceCertificate(concat(body, new Uint8Array(64)))
  return concat(body, await identity.sign(unsigned.signingMessage))
}

export const newDevice = async (identity: SigningKey, accountId: string) => {
  const deviceId = newId()
  const signPk = random(32)
  return {
    id: deviceId,
    signPk: b64url(signPk),
    certificate: b64url(await certificate(identity, accountId, deviceId, signPk)),
  }
}

export const passwordLogin = (login: string, authKey = random(32)) => ({
  login,
  kdfSalt: b64url(random(16)),
  kdfOpslimit: 3,
  kdfMemlimit: 64 * 1024 * 1024,
  authKey: b64url(authKey),
  wrappedUmk: b64url(random(72)),
})

export const newAccount = async () => {
  const accountId = newId()
  const identity = await signingKey()
  return {
    accountId,
    identity,
    create: {
      id: accountId,
      signPk: b64url(identity.publicKey),
      boxPk: b64url(random(32)),
      keyBundle: b64url(random(120)),
      device: await newDevice(identity, accountId),
    },
  }
}

export const signUp = async () => {
  const account = await newAccount()
  const phone = browser()
  const login = `${account.accountId}@example.org`
  const password = passwordLogin(login)
  const response = await phone.call('POST', '/api/accounts', { ...account.create, password })
  if (response.status !== 201) throw new Error(`sign up: ${response.status}`)
  return { ...account, phone, login, password }
}

// --- A software passkey ------------------------------------------------------------------------

const cbor = (value: unknown): Uint8Array => {
  const head = (major: number, n: number) =>
    n < 24
      ? Uint8Array.of((major << 5) | n)
      : n < 256
        ? Uint8Array.of((major << 5) | 24, n)
        : Uint8Array.of((major << 5) | 25, n >> 8, n & 0xff)
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value)
  if (typeof value === 'string') return concat(head(3, value.length), encoder.encode(value))
  if (value instanceof Uint8Array) return concat(head(2, value.length), value)
  const entries = [...(value as Map<unknown, unknown>)]
  return concat(head(5, entries.length), ...entries.flatMap(([k, v]) => [cbor(k), cbor(v)]))
}

const der = (raw: Uint8Array) => {
  const integer = (bytes: Uint8Array) => {
    let start = 0
    while (start < bytes.length - 1 && bytes[start] === 0) start += 1
    const trimmed = bytes.slice(start)
    const body = trimmed[0]! & 0x80 ? concat(Uint8Array.of(0), trimmed) : trimmed
    return concat(Uint8Array.of(2, body.length), body)
  }
  const body = concat(integer(raw.slice(0, 32)), integer(raw.slice(32)))
  return concat(Uint8Array.of(0x30, body.length), body)
}

export const passkey = async () => {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
  ])) as CryptoKeyPair
  const raw = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer)
  const credentialId = random(32)
  let counter = 0
  const authData = async (flags: number, ...rest: Uint8Array[]) => {
    const count = new Uint8Array(4)
    new DataView(count.buffer).setUint32(0, counter)
    return concat(await sha256(encoder.encode('app.test')), Uint8Array.of(flags), count, ...rest)
  }
  const clientData = (type: string, challenge: string) =>
    encoder.encode(JSON.stringify({ type, challenge, origin: 'https://app.test' }))

  return {
    credentialId: b64url(credentialId),
    async register(challenge: string) {
      const cose = cbor(
        new Map<number, unknown>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, raw.slice(1, 33)],
          [-3, raw.slice(33)],
        ]),
      )
      const data = await authData(
        0x45,
        new Uint8Array(16),
        Uint8Array.of(0, credentialId.length),
        credentialId,
        cose,
      )
      return {
        clientDataJson: b64url(clientData('webauthn.create', challenge)),
        attestationObject: b64url(
          cbor(
            new Map<string, unknown>([
              ['fmt', 'none'],
              ['attStmt', new Map()],
              ['authData', data],
            ]),
          ),
        ),
        wrappedUmk: b64url(random(72)),
      }
    },
    /** A `step` of 0 or less sends a counter the server has already seen. */
    async assert(challenge: string, step = 1) {
      counter += step
      const data = await authData(0x05)
      const client = clientData('webauthn.get', challenge)
      const signature = new Uint8Array(
        await crypto.subtle.sign(
          { name: 'ECDSA', hash: 'SHA-256' },
          pair.privateKey,
          concat(data, await sha256(client)),
        ),
      )
      return {
        credentialId: b64url(credentialId),
        clientDataJson: b64url(client),
        authenticatorData: b64url(data),
        signature: b64url(der(signature)),
      }
    },
  }
}
