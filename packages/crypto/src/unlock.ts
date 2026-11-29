// Unlock methods that turn something the user has into an UnlockKey for the UMK:
// a password (Argon2id, sumo build) or a passkey PRF output (WebAuthn runs in the app).
import { assertBytes } from './codec'
import { fail } from './errors'
import { KdfContext, label } from './formats'
import { KEY_BYTES, hash, kdf, zero } from './primitives'
import { randomBytes } from './random'
import { loadSumo } from './sodium'
import { type UnlockKey, unlockKeyFromBytes } from './umk'

export const PASSWORD_SALT_BYTES = 16

// Version 1 parameters (crypto-design §3.3). Clients refuse anything weaker, so a server cannot
// downgrade the cost and then attack the auth key it receives.
export const MIN_OPSLIMIT = 3
export const MIN_MEMLIMIT = 64 * 1024 * 1024
export const MAX_OPSLIMIT = 16
export const MAX_MEMLIMIT = 512 * 1024 * 1024

export interface PasswordParams {
  salt: Uint8Array
  opslimit: number
  memlimit: number
}

export function createPasswordParams(): PasswordParams {
  return { salt: randomBytes(PASSWORD_SALT_BYTES), opslimit: MIN_OPSLIMIT, memlimit: MIN_MEMLIMIT }
}

export function assertPasswordParams(params: PasswordParams): void {
  assertBytes(params.salt, PASSWORD_SALT_BYTES, 'salt')
  const { opslimit, memlimit } = params
  if (!Number.isInteger(opslimit) || !Number.isInteger(memlimit)) fail('invalid-argument')
  if (opslimit < MIN_OPSLIMIT || memlimit < MIN_MEMLIMIT) fail('weak-parameters')
  if (opslimit > MAX_OPSLIMIT || memlimit > MAX_MEMLIMIT || memlimit % 1024 !== 0) {
    fail('invalid-argument', 'parameters out of range')
  }
}

// Passwords are compared as NFC-normalised UTF-8, so the same password typed on two keyboards
// that compose accents differently derives the same key.
export function normalisePassword(password: string): string {
  const normalised = password.normalize('NFC')
  if (normalised.length === 0) fail('invalid-argument', 'empty password')
  return normalised
}

// Argon2id with an explicit parameter set. Used by password unlock, password backups and
// spoken invite codes.
export async function argon2id(
  length: number,
  secret: string,
  salt: Uint8Array,
  opslimit: number,
  memlimit: number,
): Promise<Uint8Array> {
  const sumo = await loadSumo()
  return sumo.crypto_pwhash(
    length,
    secret,
    salt,
    opslimit,
    memlimit,
    sumo.crypto_pwhash_ALG_ARGON2ID13,
  )
}

export interface PasswordUnlock {
  unlockKey: UnlockKey
  // Sent to the server at login; the server stores only SHA-256(authKey). Not a key to anything.
  authKey: Uint8Array
}

export async function derivePasswordUnlock(
  password: string,
  params: PasswordParams,
): Promise<PasswordUnlock> {
  assertPasswordParams(params)
  const out = await argon2id(
    64,
    normalisePassword(password),
    params.salt,
    params.opslimit,
    params.memlimit,
  )
  const unlockKey = unlockKeyFromBytes('password', out.slice(0, KEY_BYTES))
  const authKey = out.slice(KEY_BYTES)
  zero(out)
  return { unlockKey, authKey }
}

export const PRF_SALT_BYTES = 32
export const PRF_OUTPUT_BYTES = 32

// Salt for the WebAuthn PRF extension (`prf: { eval: { first: salt } }`). One public value for the
// whole app: the output already differs for every credential, and a sign-in that starts without
// knowing the account cannot ask the server for a per-credential salt.
export function passkeyPrfSalt(): Uint8Array {
  return hash(PRF_SALT_BYTES, label('passkey-prf-salt'))
}

// Pure function of the 32-byte PRF output the authenticator returned. The caller should zero its
// copy of `prfOutput` afterwards.
export function derivePasskeyUnlock(prfOutput: Uint8Array): UnlockKey {
  assertBytes(prfOutput, PRF_OUTPUT_BYTES, 'prfOutput')
  return unlockKeyFromBytes('passkey', kdf(prfOutput, 1, KdfContext.passkey))
}
