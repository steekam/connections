import {
  Api,
  BadRequest,
  Conflict,
  CurrentEnrolment,
  CurrentSession,
  enrolmentCookie,
  NotFound,
  type DeviceId,
} from '@tawi/api-contract'
import {
  checkDeviceRegistration,
  parseDeviceCertificate,
  type RegisteredDevice,
} from '@tawi/crypto/wire'
import { Effect } from 'effect'
import { HttpServerRequest } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { bytes, equal, sha256 } from '../auth/hash'
import { endCookie, startSession } from '../auth/session'
import { WorkerEnv, type Env } from '../env'
import { notify } from '../notices'
import { checkCertificate, insert } from './accounts'
import { enrolment } from './sessions'

export const PAIRING_MS = 2 * 60 * 1000

const registered = async (
  env: Env,
  column: 'id' | 'sign_pk',
  value: string | Uint8Array,
): Promise<RegisteredDevice | undefined> => {
  const row = await env.DB.prepare(
    `SELECT id, account_id, sign_pk, revoked_at FROM devices WHERE ${column} = ?`,
  )
    .bind(value)
    .first<{ id: string; account_id: string; sign_pk: ArrayBuffer; revoked_at: number | null }>()
  return row
    ? {
        accountId: row.account_id,
        deviceId: row.id,
        devicePublicKey: bytes(row.sign_pk),
        revoked: row.revoked_at !== null,
      }
    : undefined
}

const invalid = new BadRequest({ errors: [{ path: ['payload', 'certificate'] }] })

/** `checkDeviceRegistration` over what is stored (crypto review 3, M1). */
const registration = (
  env: Env,
  action: 'enrol' | 'certify',
  sessionAccountId: string,
  certificate: Uint8Array,
) =>
  Effect.gen(function* () {
    let info: ReturnType<typeof parseDeviceCertificate>
    try {
      info = parseDeviceCertificate(certificate)
    } catch {
      return yield* invalid
    }
    const found = yield* Effect.promise(async () => ({
      byId: await registered(env, 'id', info.deviceId),
      byKey: await registered(env, 'sign_pk', info.devicePublicKey),
    }))
    const rejection = checkDeviceRegistration(
      action,
      { sessionAccountId, certificate: info },
      found,
    )
    if (rejection === 'unknown-device') return yield* new NotFound()
    if (rejection === 'not-your-account') return yield* invalid
    if (rejection) return yield* new Conflict()
    return { info, exists: found.byId !== undefined }
  })

export const DevicesHandlers = HttpApiBuilder.group(Api, 'devices', (handlers) =>
  Effect.gen(function* () {
    const env = yield* WorkerEnv

    return handlers
      .handle('list', () =>
        Effect.gen(function* () {
          const session = yield* CurrentSession
          const { results } = yield* Effect.promise(() =>
            env.DB.prepare(
              'SELECT id, created_at, revoked_at FROM devices WHERE account_id = ? ORDER BY created_at, id',
            )
              .bind(session.accountId)
              .all<{ id: string; created_at: number; revoked_at: number | null }>(),
          )
          return results.map((row) => ({
            deviceId: row.id as DeviceId,
            createdAt: row.created_at,
            revokedAt: row.revoked_at,
            current: row.id === session.deviceId,
          }))
        }),
      )
      .handle('enrol', ({ payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentEnrolment
          const { info, exists } = yield* registration(
            env,
            'enrol',
            accountId,
            payload.certificate,
          ).pipe(Effect.catchTag('NotFound', () => Effect.die('enrol cannot be unknown')))
          const identity = yield* Effect.promise(() =>
            env.DB.prepare('SELECT sign_pk FROM accounts WHERE id = ?')
              .bind(accountId)
              .first<{ sign_pk: ArrayBuffer }>(),
          )
          const identityPk = bytes(identity!.sign_pk)
          const certified =
            info.deviceId === payload.id &&
            (yield* Effect.promise(() =>
              checkCertificate(payload.certificate, identityPk, {
                accountId,
                deviceId: payload.id,
                devicePublicKey: payload.signPk,
              }),
            ))
          if (!certified) return yield* invalid

          const request = yield* HttpServerRequest.HttpServerRequest
          const spent = yield* Effect.promise(async () =>
            env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?')
              .bind(await sha256(new TextEncoder().encode(request.cookies[enrolmentCookie] ?? '')))
              .run(),
          )
          // The enrolment session registers one device, even if two requests race.
          if (spent.meta.changes !== 1) return yield* new Conflict()

          const at = Date.now()
          const stored = yield* Effect.promise(() =>
            insert(env, [
              ...(exists
                ? []
                : [
                    env.DB.prepare(
                      'INSERT INTO devices (id, account_id, sign_pk, created_at) VALUES (?, ?, ?, ?)',
                    ).bind(payload.id, accountId, payload.signPk, at),
                  ]),
              env.DB.prepare(
                'INSERT OR IGNORE INTO device_certificates (device_id, identity_pk, certificate, created_at) VALUES (?, ?, ?, ?)',
              ).bind(payload.id, identityPk, payload.certificate, at),
            ]),
          )
          if (!stored) return yield* new Conflict()
          if (!exists) yield* notify(accountId, 'device-added')
          const expiresAt = yield* startSession(env, 'full', accountId, payload.id)
          yield* endCookie('enrolment')
          return { accountId, expiresAt }
        }),
      )
      .handle('revoke', ({ params }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const result = yield* Effect.promise(() =>
            env.DB.batch([
              env.DB.prepare(
                'UPDATE devices SET revoked_at = ? WHERE id = ? AND account_id = ? AND revoked_at IS NULL',
              ).bind(Date.now(), params.deviceId, accountId),
              env.DB.prepare('DELETE FROM sessions WHERE device_id = ? AND account_id = ?').bind(
                params.deviceId,
                accountId,
              ),
            ]),
          )
          if (result[0]!.meta.changes !== 1) return yield* new NotFound()
          yield* notify(accountId, 'device-removed')
        }),
      )
      .handle('certify', ({ params, payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const { info } = yield* registration(env, 'certify', accountId, payload.certificate)
          if (info.deviceId !== params.deviceId) return yield* invalid
          const identity = yield* Effect.promise(() =>
            env.DB.prepare('SELECT 1 FROM account_identities WHERE account_id = ? AND sign_pk = ?')
              .bind(accountId, payload.identityPk)
              .first(),
          )
          const certified =
            identity !== null &&
            (yield* Effect.promise(() =>
              checkCertificate(payload.certificate, payload.identityPk, info),
            ))
          if (!certified) return yield* invalid
          // A certificate is never replaced or deleted while its device exists.
          yield* Effect.promise(() =>
            env.DB.prepare(
              'INSERT OR IGNORE INTO device_certificates (device_id, identity_pk, certificate, created_at) VALUES (?, ?, ?, ?)',
            )
              .bind(params.deviceId, payload.identityPk, payload.certificate, Date.now())
              .run(),
          )
        }),
      )
      .handle('pairingCreate', ({ payload }) =>
        Effect.gen(function* () {
          const now = Date.now()
          const created = yield* Effect.promise(() =>
            insert(env, [
              env.DB.prepare('DELETE FROM device_pairings WHERE expires_at <= ?').bind(now),
              env.DB.prepare(
                'INSERT INTO device_pairings (request_id, proof_hash, expires_at) VALUES (?, ?, ?)',
              ).bind(payload.requestId, payload.proofHash, now + PAIRING_MS),
            ]),
          )
          if (!created) return yield* new Conflict()
        }),
      )
      .handle('pairingAnswer', ({ params, payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const result = yield* Effect.promise(() =>
            env.DB.prepare(
              'UPDATE device_pairings SET account_id = ?, sealed = ? WHERE request_id = ? AND sealed IS NULL AND expires_at > ?',
            )
              .bind(accountId, payload.sealed, params.requestId, Date.now())
              .run(),
          )
          if (result.meta.changes !== 1) return yield* new Conflict()
        }),
      )
      .handle('pairingCollect', ({ params, payload }) =>
        Effect.gen(function* () {
          const row = yield* Effect.promise(() =>
            env.DB.prepare(
              'SELECT proof_hash, account_id, sealed FROM device_pairings WHERE request_id = ? AND expires_at > ?',
            )
              .bind(params.requestId, Date.now())
              .first<{
                proof_hash: ArrayBuffer
                account_id: string | null
                sealed: ArrayBuffer | null
              }>(),
          )
          const given = yield* Effect.promise(() => sha256(payload.proof))
          // A wrong proof and an unanswered request look the same.
          if (!row?.sealed || !equal(bytes(row.proof_hash), given)) return yield* new NotFound()
          const taken = yield* Effect.promise(() =>
            env.DB.prepare('DELETE FROM device_pairings WHERE request_id = ?')
              .bind(params.requestId)
              .run(),
          )
          if (taken.meta.changes !== 1) return yield* new NotFound()
          return { ...(yield* enrolment(env, row.account_id!)), sealed: bytes(row.sealed) }
        }),
      )
  }),
)
