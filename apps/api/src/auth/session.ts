import {
  Authentication,
  CurrentEnrolment,
  CurrentSession,
  enrolmentCookie,
  EnrolmentAuthentication,
  sessionCookie,
  Unauthorized,
  type AccountId,
  type DeviceId,
  type Session,
} from '@tawi/api-contract'
import { Effect, Layer, Redacted } from 'effect'
import { HttpEffect, HttpServerResponse } from 'effect/http'
import { WorkerEnv, type Env } from '../env'
import { SyncGate } from '../http/sync'
import { sha256 } from './hash'

export const SESSION_MS = 30 * 24 * 60 * 60 * 1000
export const ENROLMENT_MS = 10 * 60 * 1000

type Kind = 'full' | 'enrolment'

interface SessionRow {
  account_id: string
  device_id: string | null
}

const tokenHash = (token: string) => sha256(new TextEncoder().encode(token))

const find = async (env: Env, kind: Kind, token: string): Promise<SessionRow | null> => {
  if (token === '') return null
  return env.DB.prepare(
    `SELECT s.account_id, s.device_id FROM sessions s
     JOIN accounts a ON a.id = s.account_id
     LEFT JOIN devices d ON d.id = s.device_id
     WHERE s.token_hash = ? AND s.kind = ? AND s.expires_at > ?
       AND a.deleted_at IS NULL AND d.revoked_at IS NULL`,
  )
    .bind(await tokenHash(token), kind, Date.now())
    .first<SessionRow>()
}

const cookieOptions = (maxAgeMs: number) =>
  ({
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    maxAge: maxAgeMs,
  }) as const

const setCookie = (name: string, value: string, maxAgeMs: number) =>
  HttpEffect.appendPreResponseHandler((_request, response) =>
    Effect.orDie(HttpServerResponse.setCookie(response, name, value, cookieOptions(maxAgeMs))),
  )

/** Makes a session, sets its cookie and returns when it expires. */
export const startSession = (env: Env, kind: Kind, accountId: string, deviceId: string | null) =>
  Effect.gen(function* () {
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
    const now = Date.now()
    const lifetime = kind === 'full' ? SESSION_MS : ENROLMENT_MS
    const expiresAt = now + lifetime
    yield* Effect.promise(async () => {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
        env.DB.prepare(
          'INSERT INTO sessions (token_hash, account_id, device_id, kind, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
        ).bind(await tokenHash(token), accountId, deviceId, kind, now, expiresAt),
      ])
    })
    yield* setCookie(kind === 'full' ? sessionCookie : enrolmentCookie, token, lifetime)
    return expiresAt
  })

export const endCookie = (kind: Kind) =>
  setCookie(kind === 'full' ? sessionCookie : enrolmentCookie, '', 0)

const fullSession = (env: Env, token: string): Effect.Effect<Session, Unauthorized> =>
  Effect.promise(() => find(env, 'full', token)).pipe(
    Effect.flatMap((row) =>
      row?.device_id
        ? Effect.succeed({
            accountId: row.account_id as AccountId,
            deviceId: row.device_id as DeviceId,
          })
        : Effect.fail(new Unauthorized()),
    ),
  )

export const AuthenticationLive = Layer.effect(
  Authentication,
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    return Authentication.of({
      session: (httpEffect, { credential }) =>
        Effect.gen(function* () {
          const session = yield* fullSession(env, Redacted.value(credential))
          return yield* Effect.provideService(httpEffect, CurrentSession, session)
        }),
    })
  }),
)

export const EnrolmentLive = Layer.effect(
  EnrolmentAuthentication,
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    return EnrolmentAuthentication.of({
      enrolment: (httpEffect, { credential }) =>
        Effect.gen(function* () {
          const row = yield* Effect.promise(() =>
            find(env, 'enrolment', Redacted.value(credential)),
          )
          if (!row) return yield* new Unauthorized()
          return yield* Effect.provideService(httpEffect, CurrentEnrolment, {
            accountId: row.account_id as AccountId,
          })
        }),
    })
  }),
)

/** The sync socket: the session cookie and the exact origin (crypto review 1). */
export const SyncGateLive = Layer.effect(
  SyncGate,
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    return SyncGate.of({
      authenticate: (request) => {
        const origin = request.headers['origin']
        const host = request.headers['host'] ?? new URL(request.originalUrl, 'https://unknown').host
        if (origin === undefined || new URL(origin).host !== host) {
          return Effect.fail(new Unauthorized())
        }
        return fullSession(env, request.cookies[sessionCookie] ?? '')
      },
    })
  }),
)
