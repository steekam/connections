import { Forbidden, type FreshProof } from '@tawi/api-contract'
import { Effect } from 'effect'
import type { Env } from '../env'
import { COLLECTED_PROOF_MS, findRequest, progressOf } from '../recovery'
import { bytes, equal, pepper, sha256 } from './hash'
import { guessLimit } from './limits'
import { verifyPasskey, type RelyingParty } from './webauthn'

/** What the server stores for a password's `authKey`: useless without the pepper. */
export const passwordVerifier = (env: Env, authKey: Uint8Array) =>
  pepper(env.AUTH_PEPPER, 'password', authKey)

/**
 * Proof that the person is here now, for changes a session alone must not make (crypto review 3,
 * M5): a passkey assertion over a fresh challenge, the password, or the recovery kit.
 */
export const requireFreshProof = (
  env: Env,
  party: RelyingParty,
  accountId: string,
  proof: typeof FreshProof.Type,
) =>
  Effect.gen(function* () {
    if (proof.method === 'recovery-request') {
      // Trusted people just let this phone in: its request key is the proof, for an hour.
      const request = yield* Effect.promise(() => findRequest(env, proof.requestId))
      const given = yield* Effect.promise(() => sha256(proof.proof))
      const fresh =
        request !== null &&
        request.account_id === accountId &&
        request.collected_at !== null &&
        Date.now() < request.collected_at + COLLECTED_PROOF_MS &&
        equal(bytes(request.proof_hash), given) &&
        (yield* Effect.promise(() => progressOf(env, request))).ready
      if (!fresh) return yield* new Forbidden()
      return
    }
    if (proof.method === 'passkey') {
      const passkey = yield* Effect.promise(() => verifyPasskey(env, party, proof))
      if (passkey?.accountId !== accountId) return yield* new Forbidden()
      return
    }
    const limit = yield* guessLimit(env, `proof:${accountId}`).pipe(
      Effect.mapError(() => new Forbidden()),
    )
    const table = proof.method === 'password' ? 'password_logins' : 'recovery_kits'
    const stored = yield* Effect.promise(() =>
      env.DB.prepare(`SELECT auth_verifier FROM ${table} WHERE account_id = ?`)
        .bind(accountId)
        .first<{ auth_verifier: ArrayBuffer }>(),
    )
    const given = yield* Effect.promise(() =>
      proof.method === 'password' ? passwordVerifier(env, proof.authKey) : sha256(proof.authKey),
    )
    if (!stored || !equal(bytes(stored.auth_verifier), given)) {
      yield* limit.failed
      return yield* new Forbidden()
    }
    yield* limit.succeeded
  })
