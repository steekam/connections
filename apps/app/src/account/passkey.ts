/** The browser's passkey calls, with the PRF extension that turns a passkey into a key. */
import { passkeyPrfSalt } from '@tawi/crypto'

export class PasskeyUnavailable extends Error {}

const bytes = (buffer: ArrayBuffer | ArrayBufferView): Uint8Array =>
  ArrayBuffer.isView(buffer)
    ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength).slice()
    : new Uint8Array(buffer).slice()

/** Some browsers never answer, so after a moment the answer is no. */
export const canUsePasskey = (): Promise<boolean> =>
  Promise.race([
    (async () => {
      if (!('PublicKeyCredential' in window)) return false
      if (!(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) return false
      // A passkey that cannot derive a key (no PRF) cannot open the family, so it is not offered.
      const capabilities = await PublicKeyCredential.getClientCapabilities?.()
      return capabilities?.['extension:prf'] !== false
    })(),
    new Promise<boolean>((resolve) => setTimeout(resolve, 1500, false)),
  ]).catch(() => false)

const prfInput = () => ({ prf: { eval: { first: passkeyPrfSalt() as BufferSource } } })

const prfOutput = (credential: PublicKeyCredential): Uint8Array | undefined => {
  const first = credential.getClientExtensionResults().prf?.results?.first
  return first && bytes(first as ArrayBuffer)
}

const random = () => crypto.getRandomValues(new Uint8Array(32))

/** Asks for the fingerprint or face and returns the assertion and the PRF output. */
export const usePasskey = async (
  options: { credentialId?: Uint8Array; challenge?: Uint8Array } = {},
) => {
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: (options.challenge ?? random()) as BufferSource,
      userVerification: 'required',
      allowCredentials: options.credentialId
        ? [{ type: 'public-key', id: options.credentialId as BufferSource }]
        : [],
      extensions: prfInput(),
    },
  })) as PublicKeyCredential | null
  if (!credential) throw new PasskeyUnavailable()
  const response = credential.response as AuthenticatorAssertionResponse
  return {
    prf: prfOutput(credential),
    assertion: {
      credentialId: bytes(credential.rawId),
      clientDataJson: bytes(response.clientDataJSON),
      authenticatorData: bytes(response.authenticatorData),
      signature: bytes(response.signature),
    },
  }
}

/** Makes a passkey that can unlock. Fails when this phone cannot derive a key from one. */
export const createPasskey = async (accountId: string, name: string, challenge?: Uint8Array) => {
  const credential = (await navigator.credentials.create({
    publicKey: {
      rp: { name: 'Tawi' },
      user: {
        id: new TextEncoder().encode(accountId),
        name: name || 'My family',
        displayName: name || 'My family',
      },
      challenge: (challenge ?? random()) as BufferSource,
      pubKeyCredParams: [-8, -7, -257].map((alg) => ({ type: 'public-key' as const, alg })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      extensions: prfInput(),
    },
  })) as PublicKeyCredential | null
  if (!credential) throw new PasskeyUnavailable()
  const response = credential.response as AuthenticatorAttestationResponse
  const credentialId = bytes(credential.rawId)
  // Some authenticators only give the PRF output when asked to sign.
  const prf = prfOutput(credential) ?? (await usePasskey({ credentialId })).prf
  if (!prf) throw new PasskeyUnavailable()
  return {
    credentialId,
    prf,
    clientDataJson: bytes(response.clientDataJSON),
    attestationObject: bytes(response.attestationObject),
  }
}
