// Trusted-relative recovery and the link that asks someone to help (docs/architecture/
// trusted-recovery.md). The server stores sealed shares and a wrap it cannot open, checks the
// signatures it can, and holds the gate: enough accepted trustees, the wait over, not stopped.
import {
  Api,
  BadRequest,
  Conflict,
  CurrentSession,
  Forbidden,
  NotFound,
  RateLimited,
  type AccountId,
  type InviteId,
  type RecoveryRequestId,
} from '@tawi/api-contract'
import { recoveryApprovalMessage } from '@tawi/crypto/wire'
import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { bytes, equal, normaliseLogin, pepper, sha256, verifyEd25519 } from '../auth/hash'
import { requireFreshProof } from '../auth/proof'
import { WorkerEnv, type Env } from '../env'
import { notifyByEmail } from '../notices'
import {
  DEFAULT_WAIT_MS,
  HELPER_INVITE_GUESSES,
  HELPER_INVITE_MS,
  KEEP_MS,
  OPEN_INVITES,
  REQUESTS_PER_DAY,
  REQUEST_LIFE_MS,
  allowedShape,
  cancelIfStopped,
  findRequest,
  progressOf,
  randomId,
  shapeWord,
  type RequestRow,
} from '../recovery'
import { Telemetry } from '../telemetry'
import { enrolment } from './sessions'
import { party } from './request'

const badThreshold = new BadRequest({ errors: [{ path: ['payload', 'threshold'] }] })
const badTrustee = new BadRequest({ errors: [{ path: ['payload', 'shares'] }] })

const hex = (data: Uint8Array): string =>
  Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('')

interface HelperInviteRow {
  id: string
  account_id: string
  proof_hash: ArrayBuffer
  sealed_payload: ArrayBuffer
  expires_at: number
  revoked_at: number | null
  failed_count: number
  redeemed_by: string | null
}

export const SocialRecoveryHandlers = HttpApiBuilder.group(Api, 'socialRecovery', (handlers) =>
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    const telemetry = yield* Telemetry
    const step = (name: string, extra: object = {}) =>
      telemetry.event('recovery_step', { step: name, ...extra })
    const db = env.DB

    /** The set is replaced or removed: every open request for the account ends. */
    const closeOpenRequests = (accountId: string, completed?: string) =>
      db
        .prepare(
          `UPDATE recovery_requests SET status = CASE WHEN id = ? THEN 'completed' ELSE 'cancelled' END
           WHERE account_id = ? AND status = 'waiting'`,
        )
        .bind(completed ?? '', accountId)

    const completedBy = (proof: { method: string; requestId?: string }) =>
      proof.method === 'recovery-request' ? proof.requestId : undefined

    return handlers
      .handle('configureSocial', ({ payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          yield* requireFreshProof(env, yield* party, accountId, payload.proof)
          const count = payload.shares.length
          if (!allowedShape(payload.threshold, count)) return yield* badThreshold
          const ids = payload.shares.map((share) => share.trusteeId as string)
          if (ids.includes(accountId)) return yield* badTrustee
          const found = yield* Effect.promise(() =>
            db
              .prepare(
                `SELECT COUNT(*) AS n FROM accounts WHERE deleted_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`,
              )
              .bind(...ids)
              .first<{ n: number }>(),
          )
          if (found?.n !== count) return yield* badTrustee
          const account = yield* Effect.promise(() =>
            db
              .prepare('SELECT recovery_generation FROM accounts WHERE id = ?')
              .bind(accountId)
              .first<{ recovery_generation: number }>(),
          )
          if (payload.generation <= account!.recovery_generation) return yield* new Conflict()
          const now = Date.now()
          yield* Effect.promise(() =>
            db.batch([
              closeOpenRequests(accountId, completedBy(payload.proof)),
              db.prepare('DELETE FROM recovery_shares WHERE account_id = ?').bind(accountId),
              db.prepare('DELETE FROM recovery_sets WHERE account_id = ?').bind(accountId),
              db
                .prepare(
                  `INSERT INTO recovery_sets (account_id, set_id, generation, threshold, delay_seconds,
                     wrapped_umk, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                )
                .bind(
                  accountId,
                  payload.setId,
                  payload.generation,
                  payload.threshold,
                  payload.delaySeconds,
                  payload.wrappedUmk,
                  now,
                ),
              ...payload.shares.map((share) =>
                db
                  .prepare(
                    `INSERT INTO recovery_shares (account_id, trustee_id, sealed_share, created_at)
                     VALUES (?, ?, ?, ?)`,
                  )
                  .bind(accountId, share.trusteeId, share.sealedShare, now),
              ),
              db
                .prepare('UPDATE accounts SET recovery_generation = ? WHERE id = ?')
                .bind(payload.generation, accountId),
            ]),
          )
          yield* step('helpers-set', { kind: shapeWord(payload.threshold, count) })
        }),
      )
      .handle('removeSocial', ({ payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          yield* requireFreshProof(env, yield* party, accountId, payload.proof)
          yield* Effect.promise(() =>
            db.batch([
              closeOpenRequests(accountId, completedBy(payload.proof)),
              db.prepare('DELETE FROM recovery_shares WHERE account_id = ?').bind(accountId),
              db.prepare('DELETE FROM recovery_sets WHERE account_id = ?').bind(accountId),
            ]),
          )
          yield* step('helper-removed')
        }),
      )
      .handle('mySocial', () =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const account = yield* Effect.promise(() =>
            db
              .prepare('SELECT recovery_generation FROM accounts WHERE id = ?')
              .bind(accountId)
              .first<{ recovery_generation: number }>(),
          )
          const set = yield* Effect.promise(() =>
            db
              .prepare(
                `SELECT set_id, generation, threshold, delay_seconds, created_at FROM recovery_sets
                 WHERE account_id = ?`,
              )
              .bind(accountId)
              .first<{
                set_id: string
                generation: number
                threshold: number
                delay_seconds: number
                created_at: number
              }>(),
          )
          const lastGeneration = account?.recovery_generation ?? 0
          if (!set) return { lastGeneration, set: null }
          const { results } = yield* Effect.promise(() =>
            db
              .prepare(
                'SELECT trustee_id, accepted_at FROM recovery_shares WHERE account_id = ? ORDER BY created_at, trustee_id',
              )
              .bind(accountId)
              .all<{ trustee_id: string; accepted_at: number | null }>(),
          )
          return {
            lastGeneration,
            set: {
              setId: set.set_id,
              generation: set.generation,
              threshold: set.threshold,
              delaySeconds: set.delay_seconds,
              createdAt: set.created_at,
              trustees: results.map((row) => ({
                trusteeId: row.trustee_id as AccountId,
                accepted: row.accepted_at !== null,
              })),
            },
          }
        }),
      )
      .handle('heldShares', () =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const { results } = yield* Effect.promise(() =>
            db
              .prepare(
                `SELECT s.account_id, t.set_id, t.generation, t.threshold, t.delay_seconds,
                   s.sealed_share, s.accepted_at
                 FROM recovery_shares s JOIN recovery_sets t ON t.account_id = s.account_id
                 WHERE s.trustee_id = ? ORDER BY s.created_at`,
              )
              .bind(accountId)
              .all<{
                account_id: string
                set_id: string
                generation: number
                threshold: number
                delay_seconds: number
                sealed_share: ArrayBuffer
                accepted_at: number | null
              }>(),
          )
          return results.map((row) => ({
            accountId: row.account_id as AccountId,
            setId: row.set_id,
            generation: row.generation,
            threshold: row.threshold,
            delaySeconds: row.delay_seconds,
            sealedShare: bytes(row.sealed_share),
            accepted: row.accepted_at !== null,
          }))
        }),
      )
      .handle('acceptShare', ({ params, payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const done = yield* Effect.promise(() =>
            db
              .prepare(
                `UPDATE recovery_shares SET accepted_at = ?
                 WHERE account_id = ? AND trustee_id = ?
                   AND EXISTS (SELECT 1 FROM recovery_sets WHERE account_id = ? AND set_id = ?)`,
              )
              .bind(Date.now(), params.accountId, accountId, params.accountId, payload.setId)
              .run(),
          )
          if (done.meta.changes !== 1) return yield* new NotFound()
          yield* step('helper-accepted')
        }),
      )
      .handle('leaveShare', ({ params }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const done = yield* Effect.promise(() =>
            db
              .prepare('DELETE FROM recovery_shares WHERE account_id = ? AND trustee_id = ?')
              .bind(params.accountId, accountId)
              .run(),
          )
          if (done.meta.changes === 1) yield* step('helper-removed')
        }),
      )
      .handle('requestCreate', ({ payload }) =>
        Effect.gen(function* () {
          const now = Date.now()
          // The same work and the same answer for an account that exists and one that does not.
          const accountId = yield* Effect.promise(async () => {
            if ('accountId' in payload.account) return payload.account.accountId as string
            const hash = await pepper(
              env.AUTH_PEPPER,
              'login',
              normaliseLogin(payload.account.login),
            )
            const row = await db
              .prepare('SELECT id FROM accounts WHERE login_hash = ? AND deleted_at IS NULL')
              .bind(hash)
              .first<{ id: string }>()
            if (row) return row.id
            const fake = await pepper(
              env.AUTH_PEPPER,
              'fake-recovery-account',
              normaliseLogin(payload.account.login),
            )
            return hex(fake).slice(0, 26).toUpperCase()
          })
          const recent = yield* Effect.promise(() =>
            db
              .prepare(
                'SELECT COUNT(*) AS n FROM recovery_requests WHERE account_id = ? AND created_at > ?',
              )
              .bind(accountId, now - 24 * 60 * 60 * 1000)
              .first<{ n: number }>(),
          )
          if ((recent?.n ?? 0) >= REQUESTS_PER_DAY) return yield* new RateLimited()
          const set = yield* Effect.promise(() =>
            db
              .prepare('SELECT set_id, delay_seconds FROM recovery_sets WHERE account_id = ?')
              .bind(accountId)
              .first<{ set_id: string; delay_seconds: number }>(),
          )
          const id = randomId()
          yield* Effect.promise(() =>
            db.batch([
              db
                .prepare(
                  'DELETE FROM recovery_requests WHERE id IN (SELECT id FROM recovery_requests WHERE created_at < ? LIMIT 25)',
                )
                .bind(now - KEEP_MS),
              db
                .prepare(
                  `INSERT INTO recovery_requests (id, account_id, set_id, request_pk, proof_hash,
                     status, created_at, release_after) VALUES (?, ?, ?, ?, ?, 'waiting', ?, ?)`,
                )
                .bind(
                  id,
                  accountId,
                  set?.set_id ?? '',
                  payload.requestPk,
                  payload.proofHash,
                  now,
                  now + (set ? set.delay_seconds * 1000 : DEFAULT_WAIT_MS),
                ),
            ]),
          )
          if (set) {
            yield* notifyByEmail(env, accountId, 'recovery-requested')
            yield* step('requested')
          }
          return { id: id as RecoveryRequestId, createdAt: now }
        }),
      )
      .handle('requests', () =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const since = Date.now() - REQUEST_LIFE_MS
          const own = yield* Effect.promise(async () => {
            const { results } = await db
              .prepare(
                `SELECT id, account_id, set_id, request_pk, proof_hash, status, created_at,
                   release_after, owner_approval, owner_approved_at, collected_at
                 FROM recovery_requests WHERE account_id = ? AND status = 'waiting' AND created_at > ?
                   AND set_id != '' ORDER BY created_at`,
              )
              .bind(accountId, since)
              .all<RequestRow>()
            return Promise.all(
              results.map(async (row) => ({ row, progress: await progressOf(env, row) })),
            )
          })
          const held = yield* Effect.promise(async () => {
            const { results } = await db
              .prepare(
                `SELECT r.id, r.account_id, r.set_id, r.request_pk, r.proof_hash, r.status,
                   r.created_at, r.release_after, r.owner_approval, r.owner_approved_at,
                   r.collected_at, t.delay_seconds,
                   EXISTS (SELECT 1 FROM recovery_responses x
                           WHERE x.request_id = r.id AND x.trustee_id = ?) AS answered
                 FROM recovery_requests r
                 JOIN recovery_sets t ON t.account_id = r.account_id AND t.set_id = r.set_id
                 JOIN recovery_shares s ON s.account_id = r.account_id AND s.trustee_id = ?
                   AND s.accepted_at IS NOT NULL
                 WHERE r.status = 'waiting' AND r.created_at > ? ORDER BY r.created_at`,
              )
              .bind(accountId, accountId, since)
              .all<RequestRow & { delay_seconds: number; answered: number }>()
            return results
          })
          return [
            ...own
              .filter(({ progress }) => progress.state === 'waiting')
              .map(({ row, progress }) => ({
                role: 'owner' as const,
                id: row.id as RecoveryRequestId,
                accountId: row.account_id as AccountId,
                setId: row.set_id,
                requestPk: bytes(row.request_pk),
                status: progress.state,
                createdAt: row.created_at,
                releaseAfter: row.release_after,
                ownerConfirmed: row.owner_approved_at !== null,
                responses: progress.responses,
                needed: progress.needed,
              })),
            ...held.map((row) => ({
              role: 'trustee' as const,
              id: row.id as RecoveryRequestId,
              accountId: row.account_id as AccountId,
              setId: row.set_id,
              requestPk: bytes(row.request_pk),
              status: 'waiting' as const,
              createdAt: row.created_at,
              releaseAfter: row.release_after,
              delaySeconds: row.delay_seconds,
              ownerApproval: row.owner_approval ? bytes(row.owner_approval) : null,
              answered: row.answered === 1,
            })),
          ]
        }),
      )
      .handle('confirm', ({ params, payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const request = yield* Effect.promise(() => findRequest(env, params.requestId))
          if (!request || request.account_id !== accountId || request.status !== 'waiting') {
            return yield* new NotFound()
          }
          const account = yield* Effect.promise(() =>
            db
              .prepare('SELECT sign_pk FROM accounts WHERE id = ?')
              .bind(accountId)
              .first<{ sign_pk: ArrayBuffer }>(),
          )
          const message = recoveryApprovalMessage('owner', {
            accountId,
            signerAccountId: accountId,
            setId: request.set_id,
            requestPublicKey: bytes(request.request_pk),
          })
          const signed = yield* Effect.promise(() =>
            verifyEd25519(bytes(account!.sign_pk), message, payload.approval),
          )
          if (!signed) return yield* new Forbidden()
          const now = Date.now()
          yield* Effect.promise(() =>
            db
              .prepare(
                `UPDATE recovery_requests SET owner_approval = ?, owner_approved_at = ?,
                   release_after = MIN(release_after, ?) WHERE id = ? AND status = 'waiting'`,
              )
              .bind(payload.approval, now, now, request.id)
              .run(),
          )
        }),
      )
      .handle('respond', ({ params, payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const request = yield* Effect.promise(() => findRequest(env, params.requestId))
          if (!request || request.status !== 'waiting' || request.account_id === accountId) {
            return yield* new NotFound()
          }
          if (Date.now() > request.created_at + REQUEST_LIFE_MS) return yield* new NotFound()
          const held = yield* Effect.promise(() =>
            db
              .prepare(
                `SELECT 1 AS ok FROM recovery_shares s
                 JOIN recovery_sets t ON t.account_id = s.account_id AND t.set_id = ?
                 WHERE s.account_id = ? AND s.trustee_id = ? AND s.accepted_at IS NOT NULL`,
              )
              .bind(request.set_id, request.account_id, accountId)
              .first(),
          )
          if (!held) return yield* new Forbidden()
          const me = yield* Effect.promise(() =>
            db
              .prepare('SELECT sign_pk FROM accounts WHERE id = ?')
              .bind(accountId)
              .first<{ sign_pk: ArrayBuffer }>(),
          )
          const message = recoveryApprovalMessage('trustee', {
            accountId: request.account_id,
            signerAccountId: accountId,
            setId: request.set_id,
            requestPublicKey: bytes(request.request_pk),
          })
          const signed = yield* Effect.promise(() =>
            verifyEd25519(bytes(me!.sign_pk), message, payload.approval),
          )
          if (!signed) return yield* new Forbidden()
          const done = yield* Effect.promise(() =>
            db
              .prepare(
                `INSERT INTO recovery_responses (request_id, trustee_id, resealed_share, approval, created_at)
                 VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
              )
              .bind(request.id, accountId, payload.resealedShare, payload.approval, Date.now())
              .run(),
          )
          if (done.meta.changes !== 1) return yield* new Conflict()
          yield* step('approved')
          const progress = yield* Effect.promise(() => progressOf(env, request))
          if (progress.responses === progress.needed) {
            yield* notifyByEmail(env, request.account_id, 'recovery-ready')
          }
        }),
      )
      .handle('collect', ({ params, payload }) =>
        Effect.gen(function* () {
          const request = yield* Effect.promise(() => findRequest(env, params.requestId))
          const given = yield* Effect.promise(() => sha256(payload.proof))
          if (!request || !equal(bytes(request.proof_hash), given)) return yield* new NotFound()
          const progress = yield* Effect.promise(() => progressOf(env, request))
          if (progress.state !== 'waiting') return { status: progress.state }
          if (!progress.ready) {
            return {
              status: 'waiting' as const,
              responses: progress.responses,
              needed: progress.needed,
              releaseAfter: request.release_after,
              ownerConfirmed: request.owner_approved_at !== null,
            }
          }
          const set = yield* Effect.promise(() =>
            db
              .prepare('SELECT generation, wrapped_umk FROM recovery_sets WHERE account_id = ?')
              .bind(request.account_id)
              .first<{ generation: number; wrapped_umk: ArrayBuffer }>(),
          )
          const { results } = yield* Effect.promise(() =>
            db
              .prepare(
                `SELECT r.resealed_share FROM recovery_responses r
                 JOIN recovery_shares s ON s.trustee_id = r.trustee_id AND s.account_id = ?
                   AND s.accepted_at IS NOT NULL
                 WHERE r.request_id = ? ORDER BY r.created_at`,
              )
              .bind(request.account_id, request.id)
              .all<{ resealed_share: ArrayBuffer }>(),
          )
          yield* Effect.promise(() =>
            db
              .prepare(
                'UPDATE recovery_requests SET collected_at = COALESCE(collected_at, ?) WHERE id = ?',
              )
              .bind(Date.now(), request.id)
              .run(),
          )
          const session = yield* enrolment(env, request.account_id)
          return {
            status: 'ready' as const,
            ...session,
            wrappedUmk: bytes(set!.wrapped_umk),
            setId: request.set_id,
            generation: set!.generation,
            resealedShares: results.map((row) => bytes(row.resealed_share)),
          }
        }),
      )
      .handle('cancel', ({ params }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const request = yield* Effect.promise(() => findRequest(env, params.requestId))
          if (!request) return yield* new NotFound()
          if (request.status !== 'waiting') return
          if (request.account_id === accountId) {
            // Any one device of the account stops it, and nobody can start it again by that id.
            yield* Effect.promise(() =>
              db
                .prepare("UPDATE recovery_requests SET status = 'cancelled' WHERE id = ?")
                .bind(request.id)
                .run(),
            )
            yield* notifyByEmail(env, accountId, 'recovery-cancelled')
            yield* step('cancelled')
            return
          }
          const held = yield* Effect.promise(() =>
            db
              .prepare(
                `SELECT 1 AS ok FROM recovery_shares s
                 JOIN recovery_sets t ON t.account_id = s.account_id AND t.set_id = ?
                 WHERE s.account_id = ? AND s.trustee_id = ? AND s.accepted_at IS NOT NULL`,
              )
              .bind(request.set_id, request.account_id, accountId)
              .first(),
          )
          if (!held) return yield* new NotFound()
          yield* Effect.promise(() =>
            db
              .prepare(
                `INSERT INTO recovery_cancellations (request_id, trustee_id, created_at)
                 VALUES (?, ?, ?) ON CONFLICT DO NOTHING`,
              )
              .bind(request.id, accountId, Date.now())
              .run(),
          )
          if (yield* Effect.promise(() => cancelIfStopped(env, request.id))) {
            yield* notifyByEmail(env, request.account_id, 'recovery-cancelled')
            yield* step('cancelled')
          }
        }),
      )
  }),
)

export const HelperInvitesHandlers = HttpApiBuilder.group(Api, 'helperInvites', (handlers) =>
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    const db = env.DB

    const find = (id: string) =>
      Effect.promise(() =>
        db
          .prepare(
            `SELECT id, account_id, proof_hash, sealed_payload, expires_at, revoked_at, failed_count,
               redeemed_by FROM helper_invites WHERE id = ?`,
          )
          .bind(id)
          .first<HelperInviteRow>(),
      )

    /** The invite this proof belongs to, still open. Everything else looks the same. */
    const proven = (env_: Env, id: string, proof: Uint8Array, caller: string) =>
      Effect.gen(function* () {
        const invite = yield* find(id)
        if (
          !invite ||
          invite.revoked_at !== null ||
          invite.expires_at <= Date.now() ||
          invite.failed_count >= HELPER_INVITE_GUESSES ||
          invite.account_id === caller ||
          (invite.redeemed_by !== null && invite.redeemed_by !== caller)
        ) {
          return yield* new NotFound()
        }
        const given = yield* Effect.promise(() => sha256(proof))
        if (!equal(bytes(invite.proof_hash), given)) {
          yield* Effect.promise(() =>
            env_.DB.prepare(
              'UPDATE helper_invites SET failed_count = failed_count + 1 WHERE id = ?',
            )
              .bind(id)
              .run(),
          )
          return yield* new NotFound()
        }
        return invite
      })

    return handlers
      .handle('create', ({ payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const now = Date.now()
          if (
            payload.expiresAt <= now ||
            payload.expiresAt > now + HELPER_INVITE_MS + 10 * 60 * 1000
          ) {
            return yield* new Forbidden()
          }
          const open = yield* Effect.promise(() =>
            db
              .prepare(
                `SELECT COUNT(*) AS n FROM helper_invites WHERE account_id = ? AND revoked_at IS NULL
                   AND (redeemed_by IS NOT NULL OR expires_at > ?)`,
              )
              .bind(accountId, now)
              .first<{ n: number }>(),
          )
          if ((open?.n ?? 0) >= OPEN_INVITES) return yield* new Forbidden()
          const done = yield* Effect.promise(() =>
            db
              .prepare(
                `INSERT OR IGNORE INTO helper_invites (id, account_id, proof_hash, sealed_payload,
                   expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
              )
              .bind(
                payload.id,
                accountId,
                payload.proofHash,
                payload.sealedNote,
                Math.min(payload.expiresAt, now + HELPER_INVITE_MS),
                now,
              )
              .run(),
          )
          if (done.meta.changes !== 1) return yield* new Conflict()
          return { id: payload.id }
        }),
      )
      .handle('list', () =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const { results } = yield* Effect.promise(() =>
            db
              .prepare(
                `SELECT i.id, i.expires_at, i.redeemed_by, i.binding_mac, a.sign_pk, a.box_pk
                 FROM helper_invites i LEFT JOIN accounts a ON a.id = i.redeemed_by
                 WHERE i.account_id = ? AND i.revoked_at IS NULL
                   AND (i.redeemed_by IS NOT NULL OR i.expires_at > ?) ORDER BY i.created_at`,
              )
              .bind(accountId, Date.now())
              .all<{
                id: string
                expires_at: number
                redeemed_by: string | null
                binding_mac: ArrayBuffer | null
                sign_pk: ArrayBuffer | null
                box_pk: ArrayBuffer | null
              }>(),
          )
          return results.map((row) => ({
            id: row.id as InviteId,
            expiresAt: row.expires_at,
            redeemed:
              row.redeemed_by && row.binding_mac && row.sign_pk && row.box_pk
                ? {
                    accountId: row.redeemed_by as AccountId,
                    signPk: bytes(row.sign_pk),
                    boxPk: bytes(row.box_pk),
                    bindingMac: bytes(row.binding_mac),
                  }
                : null,
          }))
        }),
      )
      .handle('revoke', ({ params }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          yield* Effect.promise(() =>
            db
              .prepare(
                'UPDATE helper_invites SET revoked_at = ? WHERE id = ? AND account_id = ? AND revoked_at IS NULL',
              )
              .bind(Date.now(), params.inviteId, accountId)
              .run(),
          )
        }),
      )
      .handle('open', ({ params, payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const invite = yield* proven(env, params.inviteId, payload.proof, accountId)
          return { sealedNote: bytes(invite.sealed_payload), expiresAt: invite.expires_at }
        }),
      )
      .handle('redeem', ({ params, payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const invite = yield* proven(env, params.inviteId, payload.proof, accountId)
          // Asking again is fine for the person who redeemed it.
          if (invite.redeemed_by === accountId) return
          const done = yield* Effect.promise(() =>
            db
              .prepare(
                `UPDATE helper_invites SET redeemed_by = ?, binding_mac = ?, redeemed_at = ?
                 WHERE id = ? AND redeemed_by IS NULL`,
              )
              .bind(accountId, payload.bindingMac, Date.now(), params.inviteId)
              .run(),
          )
          if (done.meta.changes !== 1) return yield* new Conflict()
        }),
      )
  }),
)
