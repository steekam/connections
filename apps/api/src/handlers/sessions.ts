import { Api, CurrentSession, Unauthorized, type AccountId } from '@tawi/api-contract'
import { signingMessage } from '@tawi/crypto/wire'
import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { bytes, equal, normaliseLogin, pepper, sha256, verifyEd25519 } from '../auth/hash'
import { guessLimit } from '../auth/limits'
import { passwordVerifier } from '../auth/proof'
import { endCookie, startSession } from '../auth/session'
import { createChallenge, useChallenge, verifyPasskey } from '../auth/webauthn'
import { WorkerEnv, type Env } from '../env'
import { party } from './request'

/** A signed-in person may register one device with this, and nothing else. */
export const enrolment = (env: Env, accountId: string) =>
  Effect.gen(function* () {
    const row = yield* Effect.promise(() =>
      env.DB.prepare('SELECT key_bundle, key_bundle_ver FROM accounts WHERE id = ?')
        .bind(accountId)
        .first<{ key_bundle: ArrayBuffer; key_bundle_ver: number }>(),
    )
    const expiresAt = yield* startSession(env, 'enrolment', accountId, null)
    return {
      accountId: accountId as AccountId,
      expiresAt,
      keyBundle: bytes(row!.key_bundle),
      keyBundleVer: row!.key_bundle_ver,
    }
  })

export const SessionsHandlers = HttpApiBuilder.group(Api, 'sessions', (handlers) =>
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    const loginHash = (login: string) =>
      Effect.promise(() => pepper(env.AUTH_PEPPER, 'login', normaliseLogin(login)))
    const findLogin = (hash: Uint8Array) =>
      Effect.promise(() =>
        env.DB.prepare(
          `SELECT a.id, p.kdf_salt, p.kdf_opslimit, p.kdf_memlimit, p.auth_verifier, p.wrapped_umk
           FROM accounts a JOIN password_logins p ON p.account_id = a.id
           WHERE a.login_hash = ? AND a.deleted_at IS NULL`,
        )
          .bind(hash)
          .first<{
            id: string
            kdf_salt: ArrayBuffer
            kdf_opslimit: number
            kdf_memlimit: number
            auth_verifier: ArrayBuffer
            wrapped_umk: ArrayBuffer
          }>(),
      )

    return handlers
      .handle('passwordParams', ({ payload }) =>
        Effect.gen(function* () {
          const row = yield* findLogin(yield* loginHash(payload.login))
          if (row) {
            return {
              kdfSalt: bytes(row.kdf_salt),
              kdfOpslimit: row.kdf_opslimit,
              kdfMemlimit: row.kdf_memlimit,
            }
          }
          // An unknown login gets an answer of the same shape, the same every time.
          const fake = yield* Effect.promise(() =>
            pepper(env.AUTH_PEPPER, 'fake-salt', normaliseLogin(payload.login)),
          )
          return { kdfSalt: fake.slice(0, 16), kdfOpslimit: 3, kdfMemlimit: 64 * 1024 * 1024 }
        }),
      )
      .handle('password', ({ payload }) =>
        Effect.gen(function* () {
          const limit = yield* guessLimit(env, `password:${normaliseLogin(payload.login)}`)
          const row = yield* findLogin(yield* loginHash(payload.login))
          const given = yield* Effect.promise(() => passwordVerifier(env, payload.authKey))
          if (!row || !equal(bytes(row.auth_verifier), given)) {
            yield* limit.failed
            return yield* new Unauthorized()
          }
          yield* limit.succeeded
          return { ...(yield* enrolment(env, row.id)), wrappedUmk: bytes(row.wrapped_umk) }
        }),
      )
      .handle('passkeyOptions', () =>
        Effect.promise(() => createChallenge(env)).pipe(Effect.map((challenge) => ({ challenge }))),
      )
      .handle('passkey', ({ payload }) =>
        Effect.gen(function* () {
          const rp = yield* party
          const passkey = yield* Effect.promise(() => verifyPasskey(env, rp, payload))
          if (!passkey) return yield* new Unauthorized()
          return {
            ...(yield* enrolment(env, passkey.accountId)),
            wrappedUmk: passkey.wrappedUmk,
          }
        }),
      )
      .handle('device', ({ payload }) =>
        Effect.gen(function* () {
          const row = yield* Effect.promise(() =>
            env.DB.prepare(
              `SELECT d.account_id, d.sign_pk FROM devices d JOIN accounts a ON a.id = d.account_id
               WHERE d.id = ? AND d.revoked_at IS NULL AND a.deleted_at IS NULL`,
            )
              .bind(payload.deviceId)
              .first<{ account_id: string; sign_pk: ArrayBuffer }>(),
          )
          const signed =
            row !== null &&
            (yield* Effect.promise(
              async () =>
                (await verifyEd25519(
                  bytes(row.sign_pk),
                  signingMessage('session', payload.challenge),
                  payload.signature,
                )) && useChallenge(env, payload.challenge),
            ))
          if (!signed) return yield* new Unauthorized()
          const expiresAt = yield* startSession(env, 'full', row!.account_id, payload.deviceId)
          return { accountId: row!.account_id as AccountId, expiresAt }
        }),
      )
      .handle('signOut', () =>
        Effect.gen(function* () {
          const { deviceId } = yield* CurrentSession
          yield* Effect.promise(() =>
            env.DB.prepare('DELETE FROM sessions WHERE device_id = ?').bind(deviceId).run(),
          )
          yield* endCookie('full')
        }),
      )
  }),
)

export const RecoveryHandlers = HttpApiBuilder.group(Api, 'recovery', (handlers) =>
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    return handlers.handle('kit', ({ payload }) =>
      Effect.gen(function* () {
        const limit = yield* guessLimit(
          env,
          `kit:${Array.from(payload.kitId, (b) => b.toString(16)).join('.')}`,
        )
        const row = yield* Effect.promise(() =>
          env.DB.prepare(
            `SELECT k.account_id, k.auth_verifier, k.wrapped_umk FROM recovery_kits k
             JOIN accounts a ON a.id = k.account_id WHERE k.kit_id = ? AND a.deleted_at IS NULL`,
          )
            .bind(payload.kitId)
            .first<{ account_id: string; auth_verifier: ArrayBuffer; wrapped_umk: ArrayBuffer }>(),
        )
        const given = yield* Effect.promise(() => sha256(payload.authKey))
        if (!row || !equal(bytes(row.auth_verifier), given)) {
          yield* limit.failed
          return yield* new Unauthorized()
        }
        yield* limit.succeeded
        return {
          ...(yield* enrolment(env, row.account_id)),
          wrappedUmk: bytes(row.wrapped_umk),
        }
      }),
    )
  }),
)
