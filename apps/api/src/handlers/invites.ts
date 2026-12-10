import {
  Api,
  Conflict,
  CurrentSession,
  Forbidden,
  NotFound,
  type AccountId,
  type InviteId,
  type TreeId,
} from '@tawi/api-contract'
import { mayCreateInvite } from '@tawi/crypto/wire'
import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { bytes, equal, sha256 } from '../auth/hash'
import { WorkerEnv, type Env } from '../env'
import { TreeAccess } from '../tree-access'
import { accountWraps, treeStub } from './trees'

export const INVITE_MS = 7 * 24 * 60 * 60 * 1000
/** Wrong proofs an invite survives. */
export const INVITE_GUESSES = 10
/** Room for a phone whose clock is ahead. */
const CLOCK_MS = 10 * 60 * 1000

interface InviteRow {
  target_id: string
  role: 'owner' | 'editor' | 'viewer'
  created_by: string
  proof_hash: ArrayBuffer
  sealed_payload: ArrayBuffer
  uses: number
  max_uses: number
  expires_at: number
  revoked_at: number | null
  failed_count: number
}

const find = (env: Env, id: string) =>
  Effect.promise(() =>
    env.DB.prepare(
      `SELECT target_id, role, created_by, proof_hash, sealed_payload, uses, max_uses, expires_at,
       revoked_at, failed_count FROM invites WHERE id = ?`,
    )
      .bind(id)
      .first<InviteRow>(),
  )

/**
 * The invite whose link this proof comes from, still within its 7 days. A wrong proof, an expired,
 * revoked or guessed-out invite all look the same.
 */
const proven = (env: Env, id: string, proof: Uint8Array) =>
  Effect.gen(function* () {
    const invite = yield* find(env, id)
    if (
      !invite ||
      invite.revoked_at !== null ||
      invite.expires_at <= Date.now() ||
      invite.failed_count >= INVITE_GUESSES
    ) {
      return yield* new NotFound()
    }
    const given = yield* Effect.promise(() => sha256(proof))
    if (!equal(bytes(invite.proof_hash), given)) {
      yield* Effect.promise(() =>
        env.DB.prepare('UPDATE invites SET failed_count = failed_count + 1 WHERE id = ?')
          .bind(id)
          .run(),
      )
      return yield* new NotFound()
    }
    return invite
  })

const owners = (env: Env, treeId: string) =>
  Effect.promise(() =>
    env.DB.prepare("SELECT COUNT(*) AS n FROM tree_members WHERE tree_id = ? AND role = 'owner'")
      .bind(treeId)
      .first<{ n: number }>(),
  ).pipe(Effect.map((row) => row!.n))

export const InvitesHandlers = HttpApiBuilder.group(Api, 'invites', (handlers) =>
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    const access = yield* TreeAccess

    /** The invite and the caller, who must own its tree. */
    const asOwner = (inviteId: InviteId) =>
      Effect.gen(function* () {
        const { accountId } = yield* CurrentSession
        const invite = yield* find(env, inviteId)
        if (!invite) return yield* new NotFound()
        yield* access.require(invite.target_id as TreeId, accountId, 'owner')
        return { invite, accountId }
      })

    return handlers
      .handle('create', ({ payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const now = Date.now()
          if (
            payload.targetKind !== 'tree' ||
            payload.role === 'member' ||
            payload.expiresAt <= now ||
            payload.expiresAt > now + INVITE_MS + CLOCK_MS
          ) {
            return yield* new Forbidden()
          }
          const role = yield* access
            .require(payload.targetId as TreeId, accountId, 'viewer')
            .pipe(Effect.mapError(() => new Forbidden()))
          if (!mayCreateInvite(role)) return yield* new Forbidden()
          // A shared tree needs two owners before anyone else joins (brief 33).
          if (payload.role !== 'owner' && (yield* owners(env, payload.targetId)) < 2) {
            return yield* new Forbidden()
          }
          const created = yield* Effect.promise(() =>
            env.DB.prepare(
              `INSERT OR IGNORE INTO invites (id, target_kind, target_id, role, created_by,
               proof_hash, sealed_payload, mode, expires_at, created_at)
               VALUES (?, 'tree', ?, ?, ?, ?, ?, 'join', ?, ?)`,
            )
              .bind(
                payload.id,
                payload.targetId,
                payload.role,
                accountId,
                payload.proofHash,
                payload.sealedPayload,
                Math.min(payload.expiresAt, now + INVITE_MS),
                now,
              )
              .run(),
          )
          if (created.meta.changes !== 1) return yield* new Conflict()
          return { id: payload.id }
        }),
      )
      .handle('open', ({ params, payload }) =>
        Effect.gen(function* () {
          const invite = yield* proven(env, params.inviteId, payload.proof)
          if (invite.uses >= invite.max_uses) return yield* new NotFound()
          return {
            sealedPayload: bytes(invite.sealed_payload),
            mode: 'join' as const,
            expiresAt: invite.expires_at,
          }
        }),
      )
      .handle('redeem', ({ params, payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const invite = yield* proven(env, params.inviteId, payload.proof)
          const mine = () =>
            Effect.promise(() =>
              env.DB.prepare(
                'SELECT status FROM invite_redemptions WHERE invite_id = ? AND account_id = ?',
              )
                .bind(params.inviteId, accountId)
                .first<{ status: 'pending' | 'approved' | 'declined' }>(),
            )
          // Asking again is how the newcomer learns the answer.
          const before = yield* mine()
          if (before) return { status: before.status }
          const inTree = yield* Effect.promise(() =>
            env.DB.prepare('SELECT 1 FROM tree_members WHERE tree_id = ? AND account_id = ?')
              .bind(invite.target_id, accountId)
              .first(),
          )
          if (inTree) return yield* new Conflict()
          // Single use: the first account to redeem takes it.
          const taken = yield* Effect.promise(() =>
            env.DB.prepare('UPDATE invites SET uses = uses + 1 WHERE id = ? AND uses < max_uses')
              .bind(params.inviteId)
              .run(),
          )
          if (taken.meta.changes !== 1) return yield* new Conflict()
          yield* Effect.promise(() =>
            env.DB.prepare(
              `INSERT INTO invite_redemptions (invite_id, account_id, binding_mac, signature, status, created_at)
               VALUES (?, ?, ?, ?, 'pending', ?)`,
            )
              .bind(
                params.inviteId,
                accountId,
                payload.bindingMac,
                payload.signature ?? null,
                Date.now(),
              )
              .run(),
          )
          return { status: 'pending' as const }
        }),
      )
      .handle('redemptions', ({ params }) =>
        Effect.gen(function* () {
          const { invite, accountId } = yield* asOwner(params.inviteId)
          // Only the creator holds the link secret that the MACs are checked with.
          if (invite.created_by !== accountId) return yield* new Forbidden()
          const { results } = yield* Effect.promise(() =>
            env.DB.prepare(
              `SELECT r.account_id, a.sign_pk, a.box_pk, r.binding_mac FROM invite_redemptions r
               JOIN accounts a ON a.id = r.account_id
               WHERE r.invite_id = ? AND r.status = 'pending'`,
            )
              .bind(params.inviteId)
              .all<{
                account_id: string
                sign_pk: ArrayBuffer
                box_pk: ArrayBuffer
                binding_mac: ArrayBuffer
              }>(),
          )
          return results.map((row) => ({
            accountId: row.account_id as AccountId,
            signPk: bytes(row.sign_pk),
            boxPk: bytes(row.box_pk),
            bindingMac: bytes(row.binding_mac),
          }))
        }),
      )
      .handle('decide', ({ params, payload }) =>
        Effect.gen(function* () {
          const { invite, accountId } = yield* asOwner(params.inviteId)
          const redemption = yield* Effect.promise(() =>
            env.DB.prepare(
              `SELECT r.status, a.sign_pk, a.box_pk FROM invite_redemptions r
               JOIN accounts a ON a.id = r.account_id WHERE r.invite_id = ? AND r.account_id = ?`,
            )
              .bind(params.inviteId, params.accountId)
              .first<{ status: string; sign_pk: ArrayBuffer; box_pk: ArrayBuffer }>(),
          )
          if (!redemption) return yield* new NotFound()
          if (redemption.status !== 'pending') return yield* new Conflict()
          if (payload.decision === 'approved') {
            if (invite.revoked_at !== null || invite.expires_at <= Date.now()) {
              return yield* new Conflict()
            }
            const outcome = yield* Effect.promise(async () =>
              treeStub(env, invite.target_id).admit(
                accountId,
                payload.logEntry,
                accountWraps(payload.keyWraps),
                {
                  accountId: params.accountId,
                  signPk: bytes(redemption.sign_pk),
                  boxPk: bytes(redemption.box_pk),
                  role: invite.role,
                },
              ),
            )
            if (outcome.error) {
              return yield* outcome.error === 'conflict' ? new Conflict() : new Forbidden()
            }
          }
          // Once admitted, the newcomer is in the log, so `approved` always stands and a decline
          // that took its time loses to it.
          const decided = yield* Effect.promise(() =>
            env.DB.prepare(
              `UPDATE invite_redemptions SET status = ?1, decided_at = ?2
               WHERE invite_id = ?3 AND account_id = ?4 AND (?1 = 'approved' OR status = 'pending')`,
            )
              .bind(payload.decision, Date.now(), params.inviteId, params.accountId)
              .run(),
          )
          if (decided.meta.changes !== 1) return yield* new Conflict()
        }),
      )
      .handle('revoke', ({ params }) =>
        Effect.gen(function* () {
          yield* asOwner(params.inviteId)
          yield* Effect.promise(() =>
            env.DB.prepare('UPDATE invites SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
              .bind(Date.now(), params.inviteId)
              .run(),
          )
        }),
      )
  }),
)
