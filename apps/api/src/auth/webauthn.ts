import { verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server'
import type { Env } from '../env'
import { sha256 } from './hash'

export const CHALLENGE_MS = 5 * 60 * 1000

const b64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

/** Where the app is served: the app and API share one origin. */
export interface RelyingParty {
  origin: string
  id: string
}

export const relyingParty = (url: string): RelyingParty => {
  const { origin, hostname } = new URL(url)
  return { origin, id: hostname }
}

export const createChallenge = async (env: Env): Promise<Uint8Array> => {
  const challenge = crypto.getRandomValues(new Uint8Array(32))
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare('DELETE FROM webauthn_challenges WHERE expires_at <= ?').bind(now),
    env.DB.prepare(
      'INSERT INTO webauthn_challenges (challenge_hash, expires_at) VALUES (?, ?)',
    ).bind(await sha256(challenge), now + CHALLENGE_MS),
  ])
  return challenge
}

/** True once for a challenge this server issued in the last five minutes. */
export const useChallenge = async (env: Env, challenge: Uint8Array): Promise<boolean> => {
  const { meta } = await env.DB.prepare(
    'DELETE FROM webauthn_challenges WHERE challenge_hash = ? AND expires_at > ?',
  )
    .bind(await sha256(challenge), Date.now())
    .run()
  return meta.changes === 1
}

const fromB64url = (text: string): Uint8Array =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))

const fromClient = (env: Env) => (challenge: string) => useChallenge(env, fromB64url(challenge))

export const verifyNewPasskey = async (
  env: Env,
  party: RelyingParty,
  passkey: { clientDataJson: Uint8Array; attestationObject: Uint8Array },
) => {
  try {
    const result = await verifyRegistrationResponse({
      response: {
        // The library only compares these two with each other; the real id is in the attestation.
        id: 'new',
        rawId: 'new',
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: b64url(passkey.clientDataJson),
          attestationObject: b64url(passkey.attestationObject),
        },
      },
      expectedChallenge: fromClient(env),
      expectedOrigin: party.origin,
      expectedRPID: party.id,
      requireUserVerification: true,
    })
    if (!result.verified) return undefined
    const { credential } = result.registrationInfo
    return {
      credentialId: fromB64url(credential.id),
      publicKey: credential.publicKey,
      signCount: credential.counter,
    }
  } catch {
    return undefined
  }
}

export interface Assertion {
  credentialId: Uint8Array
  clientDataJson: Uint8Array
  authenticatorData: Uint8Array
  signature: Uint8Array
}

/** Verifies an assertion against the stored passkey and stores the new sign count. */
export const verifyPasskey = async (env: Env, party: RelyingParty, assertion: Assertion) => {
  const row = await env.DB.prepare(
    `SELECT p.account_id, p.public_key, p.sign_count, p.wrapped_umk FROM passkeys p
     JOIN accounts a ON a.id = p.account_id WHERE p.credential_id = ? AND a.deleted_at IS NULL`,
  )
    .bind(assertion.credentialId)
    .first<{
      account_id: string
      public_key: ArrayBuffer
      sign_count: number
      wrapped_umk: ArrayBuffer | null
    }>()
  if (!row) return undefined
  const id = b64url(assertion.credentialId)
  try {
    const result = await verifyAuthenticationResponse({
      response: {
        id,
        rawId: id,
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: b64url(assertion.clientDataJson),
          authenticatorData: b64url(assertion.authenticatorData),
          signature: b64url(assertion.signature),
        },
      },
      expectedChallenge: fromClient(env),
      expectedOrigin: party.origin,
      expectedRPID: party.id,
      requireUserVerification: true,
      credential: {
        id,
        publicKey: new Uint8Array(row.public_key),
        // A counter that did not rise is refused by the library.
        counter: row.sign_count,
      },
    })
    if (!result.verified) return undefined
    await env.DB.prepare(
      'UPDATE passkeys SET sign_count = ?, last_used_at = ? WHERE credential_id = ?',
    )
      .bind(result.authenticationInfo.newCounter, Date.now(), assertion.credentialId)
      .run()
  } catch {
    return undefined
  }
  return {
    accountId: row.account_id,
    wrappedUmk: row.wrapped_umk === null ? null : new Uint8Array(row.wrapped_umk),
  }
}
