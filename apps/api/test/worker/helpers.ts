import {
  Authentication,
  CurrentSession,
  type AccountId,
  type DeviceId,
  type Session,
  type TreeRole,
} from '@tawi/api-contract'
import { env } from 'cloudflare:workers'
import { Effect, Layer } from 'effect'
import { makeApp, type AppOptions } from '../../src/app'
import type { Env } from '../../src/env'
import { SyncGate } from '../../src/http/sync'

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export const newId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(26)), (b) => alphabet[b % 32]).join('')

/** Accepts any request as the given session. */
export const fakeAuthentication = (session: Session) =>
  Layer.succeed(
    Authentication,
    Authentication.of({
      session: (httpEffect) => Effect.provideService(httpEffect, CurrentSession, session),
    }),
  )

export const fakeSyncGate = (session: Session) =>
  Layer.succeed(SyncGate, SyncGate.of({ authenticate: () => Effect.succeed(session) }))

export const appFor = (session: Session, overrides: Partial<Env> = {}, options: AppOptions = {}) =>
  makeApp(
    { ...env, ...overrides },
    { authentication: fakeAuthentication(session), syncGate: fakeSyncGate(session), ...options },
  )

const zeros = (n: number) => new Uint8Array(n)

/** Inserts an account with one device. */
export const seedAccount = async (): Promise<Session> => {
  const accountId = newId() as AccountId
  const deviceId = newId() as DeviceId
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO accounts (id, sign_pk, box_pk, key_bundle, created_at) VALUES (?, ?, ?, ?, ?)',
    ).bind(accountId, zeros(32), zeros(32), zeros(64), now),
    env.DB.prepare(
      'INSERT INTO devices (id, account_id, sign_pk, created_at) VALUES (?, ?, ?, ?)',
    ).bind(deviceId, accountId, crypto.getRandomValues(new Uint8Array(32)), now),
  ])
  return { accountId, deviceId }
}

/** Creates a tree owned by `owner` and returns its id. */
export const seedTree = async (owner: Session): Promise<string> => {
  const treeId = newId()
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare('INSERT INTO trees (id, created_by, created_at) VALUES (?, ?, ?)').bind(
      treeId,
      owner.accountId,
      now,
    ),
    env.DB.prepare(
      'INSERT INTO tree_members (tree_id, account_id, role, added_at) VALUES (?, ?, ?, ?)',
    ).bind(treeId, owner.accountId, 'owner', now),
  ])
  return treeId
}

export const addMember = (treeId: string, member: Session, role: TreeRole) =>
  env.DB.prepare(
    'INSERT INTO tree_members (tree_id, account_id, role, added_at) VALUES (?, ?, ?, ?)',
  )
    .bind(treeId, member.accountId, role, Date.now())
    .run()

export const authHeaders = { 'x-tawi-request': '1' }

export const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...authHeaders, ...headers },
  body: JSON.stringify(body),
})

export const b64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

export const url = (path: string) => `https://app.test${path}`

/** The rate limits count in fixed one-minute windows: start a count early in one, never across two. */
export const inFreshMinute = async (): Promise<void> => {
  const left = 60_000 - (Date.now() % 60_000)
  if (left < 5_000) await new Promise<void>((resolve) => setTimeout(resolve, left + 100))
}
