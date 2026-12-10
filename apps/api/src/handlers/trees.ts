import {
  Api,
  Conflict,
  CurrentSession,
  Forbidden,
  NotFound,
  OmittedStreams,
  type AccountId,
  type DeviceId,
  type InviteId,
  type TreeId,
} from '@tawi/api-contract'
import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { bytes } from '../auth/hash'
import { WorkerEnv, type Env } from '../env'
import { TreeAccess } from '../tree-access'
import type { Refused, Wrap } from '../tree-sync'

export const treeStub = (env: Env, treeId: string) =>
  env.TREE_SYNC.get(env.TREE_SYNC.idFromName(`tree:${treeId}`))

export const b64url = (data: Uint8Array): string =>
  btoa(String.fromCharCode(...data))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

export const refuse = (refused: Refused) => {
  switch (refused.error) {
    case 'omitted':
      return new OmittedStreams({
        streams: refused.streams.map((s) => ({
          devicePk: b64url(s.devicePublicKey),
          kind: s.kind,
        })),
      })
    case 'conflict':
      return new Conflict()
    case 'not-found':
      return new NotFound()
    default:
      return new Forbidden()
  }
}

/** Only accounts are recipients in the pilot; groups come later. */
export const accountWraps = (
  wraps: ReadonlyArray<{
    recipientKind: 'account' | 'group'
    recipientId: string
    scope: 'main' | 'details'
    wrappedKey: Uint8Array
  }>,
): Wrap[] =>
  wraps
    .filter((wrap) => wrap.recipientKind === 'account')
    .map(({ recipientId, scope, wrappedKey }) => ({ recipientId, scope, wrappedKey }))

export const TreesHandlers = HttpApiBuilder.group(Api, 'trees', (handlers) =>
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    const access = yield* TreeAccess

    const member = (treeId: TreeId, atLeast: 'viewer' | 'owner' = 'viewer') =>
      Effect.gen(function* () {
        const { accountId } = yield* CurrentSession
        yield* (
          access
            .require(treeId, accountId, atLeast)
            // Endpoints without `Forbidden` only ever ask for a viewer.
            .pipe(Effect.catchTag('Forbidden', (error) => Effect.die(error)))
        )
        return { accountId, stub: treeStub(env, treeId) }
      })

    const owner = (treeId: TreeId) =>
      Effect.gen(function* () {
        const { accountId } = yield* CurrentSession
        yield* access.require(treeId, accountId, 'owner')
        return { accountId, stub: treeStub(env, treeId) }
      })

    const rows = (accountId: string, treeId?: string) =>
      Effect.promise(() =>
        env.DB.prepare(
          `SELECT t.id, m.role, t.current_epoch, t.created_at FROM tree_members m
           JOIN trees t ON t.id = m.tree_id
           WHERE m.account_id = ? AND t.deleted_at IS NULL AND (? IS NULL OR t.id = ?)
           ORDER BY t.created_at, t.id`,
        )
          .bind(accountId, treeId ?? null, treeId ?? null)
          .all<{
            id: string
            role: 'owner' | 'editor' | 'viewer'
            current_epoch: number
            created_at: number
          }>(),
      ).pipe(
        Effect.map(({ results }) =>
          results.map((row) => ({
            id: row.id as TreeId,
            role: row.role,
            currentEpoch: row.current_epoch,
            createdAt: row.created_at,
          })),
        ),
      )

    return handlers
      .handle('create', ({ payload }) =>
        Effect.gen(function* () {
          const { accountId, deviceId } = yield* CurrentSession
          const outcome = yield* Effect.promise(async () =>
            treeStub(env, payload.id).create(
              payload.id,
              accountId,
              deviceId,
              payload.logEntry,
              accountWraps(payload.keyWraps),
            ),
          )
          if (outcome.error) {
            return yield* outcome.error === 'conflict' ? new Conflict() : new Forbidden()
          }
          const [summary] = yield* rows(accountId, payload.id)
          return summary!
        }),
      )
      .handle('list', () =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          return yield* rows(accountId)
        }),
      )
      .handle('get', ({ params }) =>
        Effect.gen(function* () {
          const { accountId, stub } = yield* member(params.treeId)
          const state = yield* Effect.promise(async () => stub.state(accountId))
          const [summary] = yield* rows(accountId, params.treeId)
          if (!state || !summary) return yield* new NotFound()
          return {
            ...summary,
            role: state.role,
            currentEpoch: state.currentEpoch,
            keyWraps: state.wraps.map((wrap) => ({
              ...wrap,
              recipientKind: 'account' as const,
              recipientId: accountId,
            })),
            sealedKeyrings: state.keyrings,
          }
        }),
      )
      .handle('members', ({ params }) =>
        Effect.gen(function* () {
          yield* member(params.treeId)
          const { results } = yield* Effect.promise(() =>
            env.DB.prepare(
              'SELECT account_id, role, added_at FROM tree_members WHERE tree_id = ? ORDER BY added_at, account_id',
            )
              .bind(params.treeId)
              .all<{ account_id: string; role: 'owner' | 'editor' | 'viewer'; added_at: number }>(),
          )
          return results.map((row) => ({
            accountId: row.account_id as AccountId,
            role: row.role,
            addedAt: row.added_at,
          }))
        }),
      )
      .handle('newcomers', ({ params }) =>
        Effect.gen(function* () {
          yield* owner(params.treeId)
          const { results } = yield* Effect.promise(() =>
            env.DB.prepare(
              `SELECT r.invite_id, r.account_id, a.sign_pk, a.box_pk, i.role, r.signature
               FROM invite_redemptions r
               JOIN invites i ON i.id = r.invite_id
               JOIN accounts a ON a.id = r.account_id
               WHERE i.target_id = ? AND r.status = 'pending' AND i.revoked_at IS NULL
               AND i.expires_at > ? ORDER BY r.created_at, r.account_id`,
            )
              .bind(params.treeId, Date.now())
              .all<{
                invite_id: string
                account_id: string
                sign_pk: ArrayBuffer
                box_pk: ArrayBuffer
                role: 'owner' | 'editor' | 'viewer'
                signature: ArrayBuffer | null
              }>(),
          )
          return results.map((row) => ({
            inviteId: row.invite_id as InviteId,
            accountId: row.account_id as AccountId,
            signPk: bytes(row.sign_pk),
            boxPk: bytes(row.box_pk),
            role: row.role,
            signature: row.signature && bytes(row.signature),
          }))
        }),
      )
      .handle('devices', ({ params }) =>
        Effect.gen(function* () {
          const { accountId, stub } = yield* member(params.treeId)
          const found = yield* Effect.promise(async () => stub.deviceCertificates(accountId))
          if (!found) return yield* new NotFound()
          return found.map((row) => ({
            accountId: row.accountId as AccountId,
            deviceId: row.deviceId as DeviceId,
            identityPk: row.identityPk,
            certificate: row.certificate,
          }))
        }),
      )
      .handle('membershipLog', ({ params, query }) =>
        Effect.gen(function* () {
          const { accountId, stub } = yield* member(params.treeId)
          const entries = yield* Effect.promise(async () =>
            stub.membershipLog(accountId, query.after ?? -1),
          )
          if (!entries) return yield* new NotFound()
          return entries
        }),
      )
      .handle('appendMembershipLog', ({ params, payload }) =>
        Effect.gen(function* () {
          const { accountId, stub } = yield* owner(params.treeId)
          const outcome = yield* Effect.promise(async () =>
            stub.append(accountId, payload.logEntry, accountWraps(payload.keyWraps)),
          )
          if (outcome.error) {
            return yield* outcome.error === 'conflict' ? new Conflict() : new Forbidden()
          }
        }),
      )
      .handle('rotateKey', ({ params, payload }) =>
        Effect.gen(function* () {
          const { accountId, stub } = yield* owner(params.treeId)
          const outcome = yield* Effect.promise(async () =>
            stub.rotate(accountId, {
              seenSeq: payload.seenSeq,
              dropped: payload.dropped.map((s) => ({ devicePublicKey: s.devicePk, kind: s.kind })),
              logEntries: [...payload.logEntries],
              wraps: accountWraps(payload.keyWraps),
              keyrings: payload.sealedKeyrings,
            }),
          )
          if (outcome.error) return yield* refuse(outcome as Refused)
          // An invite from someone who is no longer an owner stops working (review 1, F12).
          yield* Effect.promise(() =>
            env.DB.prepare(
              `UPDATE invites SET revoked_at = ? WHERE target_id = ? AND revoked_at IS NULL
               AND created_by NOT IN (SELECT account_id FROM tree_members WHERE tree_id = ? AND role = 'owner')`,
            )
              .bind(Date.now(), params.treeId, params.treeId)
              .run(),
          )
        }),
      )
  }),
)
