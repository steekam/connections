// What the server knows about a trusted-relative recovery request (docs/architecture/trusted-
// recovery.md): whether it is still open, how many accepted trustees have answered, and whether the
// gate is open. The gate is the only thing between colluding trustees and the app; the sealed
// shares themselves are the keys' real protection.
import { recoveryCancelled } from '@tawi/crypto/wire'
import type { Env } from './env'

export const REQUEST_LIFE_MS = 7 * 24 * 60 * 60 * 1000
export const REQUESTS_PER_DAY = 3
export const KEEP_MS = 30 * 24 * 60 * 60 * 1000
export const DEFAULT_WAIT_MS = 24 * 60 * 60 * 1000
export const COLLECTED_PROOF_MS = 60 * 60 * 1000
export const OPEN_INVITES = 8
export const HELPER_INVITE_MS = 7 * 24 * 60 * 60 * 1000
export const HELPER_INVITE_GUESSES = 10

export interface RequestRow {
  id: string
  account_id: string
  set_id: string
  request_pk: ArrayBuffer
  proof_hash: ArrayBuffer
  status: 'waiting' | 'cancelled' | 'completed'
  created_at: number
  release_after: number
  owner_approval: ArrayBuffer | null
  owner_approved_at: number | null
  collected_at: number | null
}

export const findRequest = (env: Env, id: string) =>
  env.DB.prepare(
    `SELECT id, account_id, set_id, request_pk, proof_hash, status, created_at, release_after,
       owner_approval, owner_approved_at, collected_at FROM recovery_requests WHERE id = ?`,
  )
    .bind(id)
    .first<RequestRow>()

export interface Progress {
  state: 'waiting' | 'cancelled' | 'completed' | 'expired'
  responses: number
  needed: number
  /** The gate is open: enough have answered, the wait is over, nobody stopped it. */
  ready: boolean
}

/** Answers from trustees who still hold an accepted share of the set the request names. */
const answered = (env: Env, request: RequestRow) =>
  env.DB.prepare(
    `SELECT COUNT(*) AS n FROM recovery_responses r
     JOIN recovery_shares s ON s.trustee_id = r.trustee_id AND s.account_id = ?
       AND s.accepted_at IS NOT NULL
     JOIN recovery_sets t ON t.account_id = s.account_id AND t.set_id = ?
     WHERE r.request_id = ?`,
  )
    .bind(request.account_id, request.set_id, request.id)
    .first<{ n: number }>()

export const progressOf = async (
  env: Env,
  request: RequestRow,
  now = Date.now(),
): Promise<Progress> => {
  const set = await env.DB.prepare(
    'SELECT threshold FROM recovery_sets WHERE account_id = ? AND set_id = ?',
  )
    .bind(request.account_id, request.set_id)
    .first<{ threshold: number }>()
  const needed = set?.threshold ?? 2
  const responses = set ? ((await answered(env, request))?.n ?? 0) : 0
  const state =
    request.status !== 'waiting'
      ? request.status
      : now > request.created_at + REQUEST_LIFE_MS
        ? 'expired'
        : 'waiting'
  return {
    state,
    responses,
    needed,
    ready:
      state === 'waiting' && set !== null && now >= request.release_after && responses >= needed,
  }
}

/** Stops a request when two trustees (or any device of the owner) have said so. */
export const cancelIfStopped = async (env: Env, requestId: string): Promise<boolean> => {
  const { results } = await env.DB.prepare(
    'SELECT trustee_id FROM recovery_cancellations WHERE request_id = ?',
  )
    .bind(requestId)
    .all<{ trustee_id: string }>()
  const stopped = recoveryCancelled({
    byAccountDevice: false,
    trusteeIds: results.map((row) => row.trustee_id),
  })
  if (stopped) {
    await env.DB.prepare(
      "UPDATE recovery_requests SET status = 'cancelled' WHERE id = ? AND status = 'waiting'",
    )
      .bind(requestId)
      .run()
  }
  return stopped
}

/** Shape of a set this app accepts (`allowedSetShape` in @tawi/crypto). */
export const allowedShape = (threshold: number, count: number): boolean =>
  count >= 3 && count <= 5 && threshold >= 2 && threshold <= count

export const shapeWord = (threshold: number, count: number) =>
  (
    {
      '2/3': 'two-of-three',
      '2/4': 'two-of-four',
      '3/4': 'three-of-four',
      '2/5': 'two-of-five',
      '3/5': 'three-of-five',
    } as const
  )[`${threshold}/${count}` as '2/3']

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** 26 characters of Crockford base32: the same shape as every other id. */
export const randomId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(26)), (b) => alphabet[b % 32]).join('')
