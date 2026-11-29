import { Api, BadRequest, Conflict, CurrentSession, Forbidden } from '@tawi/api-contract'
import { parseDeviceCertificateFor, masterKeyRotationMessage } from '@tawi/crypto/wire'
import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { bytes, normaliseLogin, pepper, sha256, verifyEd25519 } from '../auth/hash'
import { passwordVerifier, requireFreshProof } from '../auth/proof'
import { startSession } from '../auth/session'
import { verifyNewPasskey } from '../auth/webauthn'
import { WorkerEnv, type Env } from '../env'
import { notify } from '../notices'
import { party } from './request'

const invalid = (field: string) => new BadRequest({ errors: [{ path: ['payload', field] }] })

/** Parses a certificate for this account and device and verifies the identity's signature. */
export const checkCertificate = async (
  certificate: Uint8Array,
  identityPk: Uint8Array,
  expected: { accountId: string; deviceId: string; devicePublicKey: Uint8Array },
): Promise<boolean> => {
  try {
    const info = parseDeviceCertificateFor(certificate, expected)
    return await verifyEd25519(identityPk, info.signingMessage, info.signature)
  } catch {
    return false
  }
}

/** True when the batch ran; false when a unique value was already taken. */
export const insert = async (env: Env, statements: D1PreparedStatement[]): Promise<boolean> => {
  try {
    await env.DB.batch(statements)
    return true
  } catch (error) {
    if (String(error).includes('UNIQUE constraint failed')) return false
    throw error
  }
}

export const AccountsHandlers = HttpApiBuilder.group(Api, 'accounts', (handlers) =>
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    const now = () => Date.now()

    return handlers
      .handle('create', ({ payload }) =>
        Effect.gen(function* () {
          const { id, device, password, passkey, email } = payload
          // Without one of these wraps the person could never open their own account.
          if (password === undefined && passkey?.wrappedUmk === undefined) {
            return yield* invalid('password')
          }
          const certified = yield* Effect.promise(() =>
            checkCertificate(device.certificate, payload.signPk, {
              accountId: id,
              deviceId: device.id,
              devicePublicKey: device.signPk,
            }),
          )
          if (!certified) return yield* invalid('device')

          let verified: Awaited<ReturnType<typeof verifyNewPasskey>>
          if (passkey !== undefined) {
            const rp = yield* party
            verified = yield* Effect.promise(() => verifyNewPasskey(env, rp, passkey))
            if (verified === undefined) return yield* invalid('passkey')
          }

          const at = now()
          const loginHash =
            password === undefined
              ? null
              : yield* Effect.promise(() =>
                  pepper(env.AUTH_PEPPER, 'login', normaliseLogin(password.login)),
                )
          const verifier =
            password && (yield* Effect.promise(() => passwordVerifier(env, password.authKey)))

          const created = yield* Effect.promise(() =>
            insert(env, [
              env.DB.prepare(
                'INSERT INTO accounts (id, login_hash, sign_pk, box_pk, key_bundle, created_at) VALUES (?, ?, ?, ?, ?, ?)',
              ).bind(id, loginHash, payload.signPk, payload.boxPk, payload.keyBundle, at),
              env.DB.prepare(
                'INSERT INTO account_identities (account_id, sign_pk, box_pk, created_at) VALUES (?, ?, ?, ?)',
              ).bind(id, payload.signPk, payload.boxPk, at),
              env.DB.prepare(
                'INSERT INTO devices (id, account_id, sign_pk, created_at) VALUES (?, ?, ?, ?)',
              ).bind(device.id, id, device.signPk, at),
              env.DB.prepare(
                'INSERT INTO device_certificates (device_id, identity_pk, certificate, created_at) VALUES (?, ?, ?, ?)',
              ).bind(device.id, payload.signPk, device.certificate, at),
              ...(password
                ? [
                    env.DB.prepare(
                      `INSERT INTO password_logins (account_id, kdf_salt, kdf_opslimit, kdf_memlimit,
                         auth_verifier, wrapped_umk, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    ).bind(
                      id,
                      password.kdfSalt,
                      password.kdfOpslimit,
                      password.kdfMemlimit,
                      verifier,
                      password.wrappedUmk,
                      at,
                    ),
                  ]
                : []),
              ...(verified
                ? [
                    env.DB.prepare(
                      'INSERT INTO passkeys (credential_id, account_id, public_key, sign_count, wrapped_umk, created_at) VALUES (?, ?, ?, ?, ?, ?)',
                    ).bind(
                      verified.credentialId,
                      id,
                      verified.publicKey,
                      verified.signCount,
                      passkey!.wrappedUmk ?? null,
                      at,
                    ),
                  ]
                : []),
              ...(email?.includes('@')
                ? [
                    env.DB.prepare(
                      'INSERT INTO account_emails (account_id, email) VALUES (?, ?)',
                    ).bind(id, email.trim()),
                  ]
                : []),
            ]),
          )
          if (!created) return yield* new Conflict()
          yield* notify(id, 'account-created')
          const expiresAt = yield* startSession(env, 'full', id, device.id)
          return { accountId: id, expiresAt }
        }),
      )
      .handle('me', () =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const row = yield* Effect.promise(() =>
            env.DB.prepare(
              `SELECT sign_pk, box_pk, key_bundle, key_bundle_ver, created_at,
                 EXISTS (SELECT 1 FROM recovery_kits WHERE account_id = accounts.id) AS kit
               FROM accounts WHERE id = ?`,
            )
              .bind(accountId)
              .first<Record<string, unknown>>(),
          )
          return {
            id: accountId,
            signPk: bytes(row!['sign_pk']),
            boxPk: bytes(row!['box_pk']),
            keyBundle: bytes(row!['key_bundle']),
            keyBundleVer: row!['key_bundle_ver'] as number,
            createdAt: row!['created_at'] as number,
            hasRecoveryKit: row!['kit'] === 1,
          }
        }),
      )
      .handle('recoveryKit', ({ payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const existing = yield* Effect.promise(() =>
            env.DB.prepare('SELECT 1 FROM recovery_kits WHERE account_id = ?')
              .bind(accountId)
              .first(),
          )
          if (existing) {
            if (!payload.proof) return yield* new Forbidden()
            yield* requireFreshProof(env, yield* party, accountId, payload.proof)
          }
          const verifier = yield* Effect.promise(() => sha256(payload.authKey))
          const stored = yield* Effect.promise(() =>
            insert(env, [
              env.DB.prepare('DELETE FROM recovery_kits WHERE account_id = ?').bind(accountId),
              env.DB.prepare(
                'INSERT INTO recovery_kits (account_id, kit_id, auth_verifier, wrapped_umk, created_at) VALUES (?, ?, ?, ?, ?)',
              ).bind(accountId, payload.kitId, verifier, payload.wrappedUmk, now()),
            ]),
          )
          if (!stored) return yield* new Conflict()
        }),
      )
      .handle('rotateKeys', ({ payload }) =>
        Effect.gen(function* () {
          const session = yield* CurrentSession
          const { accountId, deviceId } = session
          yield* requireFreshProof(env, yield* party, accountId, payload.proof)

          const account = yield* Effect.promise(() =>
            env.DB.prepare('SELECT sign_pk, key_bundle_ver FROM accounts WHERE id = ?')
              .bind(accountId)
              .first<{ sign_pk: ArrayBuffer; key_bundle_ver: number }>(),
          )
          const current = bytes(account!.sign_pk)
          const signed = yield* Effect.promise(() =>
            verifyEd25519(
              current,
              masterKeyRotationMessage(accountId, payload),
              payload.identitySignature,
            ),
          )
          if (!signed) return yield* new Forbidden()
          const version = account!.key_bundle_ver
          if (payload.keyBundleVer !== version + 1) return yield* new Conflict()

          const device = yield* Effect.promise(() =>
            env.DB.prepare('SELECT sign_pk FROM devices WHERE id = ?')
              .bind(deviceId)
              .first<{ sign_pk: ArrayBuffer }>(),
          )
          const certified = yield* Effect.promise(() =>
            checkCertificate(payload.deviceCertificate, payload.signPk, {
              accountId,
              deviceId,
              devicePublicKey: bytes(device!.sign_pk),
            }),
          )
          if (!certified) return yield* new Forbidden()

          const at = now()
          const { password, recoveryKit, passkeys } = payload
          const verifier =
            password && (yield* Effect.promise(() => passwordVerifier(env, password.authKey)))
          const kitVerifier =
            recoveryKit && (yield* Effect.promise(() => sha256(recoveryKit.authKey)))
          // Every statement is conditional on the version, so two rotations cannot interleave.
          const held = 'EXISTS (SELECT 1 FROM accounts WHERE id = ? AND key_bundle_ver = ?)'
          const results = yield* Effect.promise(() =>
            env.DB.batch([
              password
                ? env.DB.prepare(
                    `UPDATE password_logins SET kdf_salt = ?, kdf_opslimit = ?, kdf_memlimit = ?,
                       auth_verifier = ?, wrapped_umk = ?, failed_count = 0, locked_until = NULL,
                       updated_at = ? WHERE account_id = ? AND ${held}`,
                  ).bind(
                    password.kdfSalt,
                    password.kdfOpslimit,
                    password.kdfMemlimit,
                    verifier,
                    password.wrappedUmk,
                    at,
                    accountId,
                    accountId,
                    version,
                  )
                : env.DB.prepare(
                    `DELETE FROM password_logins WHERE account_id = ? AND ${held}`,
                  ).bind(accountId, accountId, version),
              // Wraps of the old master key that were not replaced are deleted.
              env.DB.prepare(
                `UPDATE passkeys SET wrapped_umk = NULL WHERE account_id = ? AND ${held}`,
              ).bind(accountId, accountId, version),
              ...passkeys.map(({ credentialId, wrappedUmk }) =>
                env.DB.prepare(
                  `UPDATE passkeys SET wrapped_umk = ? WHERE credential_id = ? AND account_id = ? AND ${held}`,
                ).bind(wrappedUmk, credentialId, accountId, accountId, version),
              ),
              env.DB.prepare(`DELETE FROM recovery_kits WHERE account_id = ? AND ${held}`).bind(
                accountId,
                accountId,
                version,
              ),
              ...(recoveryKit
                ? [
                    env.DB.prepare(
                      `INSERT INTO recovery_kits (account_id, kit_id, auth_verifier, wrapped_umk, created_at)
                       SELECT ?, ?, ?, ?, ? WHERE ${held}`,
                    ).bind(
                      accountId,
                      recoveryKit.kitId,
                      kitVerifier,
                      recoveryKit.wrappedUmk,
                      at,
                      accountId,
                      version,
                    ),
                  ]
                : []),
              env.DB.prepare(
                `UPDATE account_identities SET retired_at = ?
                 WHERE account_id = ? AND sign_pk != ? AND retired_at IS NULL AND ${held}`,
              ).bind(at, accountId, payload.signPk, accountId, version),
              env.DB.prepare(
                `INSERT OR IGNORE INTO account_identities (account_id, sign_pk, box_pk, created_at)
                 SELECT ?, ?, ?, ? WHERE ${held}`,
              ).bind(accountId, payload.signPk, payload.boxPk, at, accountId, version),
              env.DB.prepare(
                `INSERT OR REPLACE INTO device_certificates (device_id, identity_pk, certificate, created_at)
                 SELECT ?, ?, ?, ? WHERE ${held}`,
              ).bind(deviceId, payload.signPk, payload.deviceCertificate, at, accountId, version),
              env.DB.prepare(
                `DELETE FROM sessions WHERE account_id = ? AND (device_id IS NULL OR device_id != ?) AND ${held}`,
              ).bind(accountId, deviceId, accountId, version),
              env.DB.prepare(
                `UPDATE accounts SET sign_pk = ?, box_pk = ?, key_bundle = ?, key_bundle_ver = ?
                 WHERE id = ? AND key_bundle_ver = ?`,
              ).bind(
                payload.signPk,
                payload.boxPk,
                payload.keyBundle,
                payload.keyBundleVer,
                accountId,
                version,
              ),
            ]),
          )
          if (results.at(-1)!.meta.changes !== 1) return yield* new Conflict()
          yield* notify(accountId, 'keys-replaced')
        }),
      )
  }),
)
