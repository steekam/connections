import { Forbidden, NotFound, type AccountId, type TreeId, type TreeRole } from '@tawi/api-contract'
import { Context, Effect, Layer, Option, Schema } from 'effect'
import { SqlClient, SqlSchema } from 'effect/sql'

const rank: Record<TreeRole, number> = { viewer: 1, editor: 2, owner: 3 }

const MemberRow = Schema.Struct({ role: Schema.Literals(['owner', 'editor', 'viewer']) })

/**
 * Checks direct tree membership in D1. Group grants (`tree_group_grants`) are
 * not checked yet; WP-14 adds them.
 */
export class TreeAccess extends Context.Service<
  TreeAccess,
  {
    /** Fails with `NotFound` for non-members (so tree ids do not leak) and `Forbidden` for a lower role. */
    readonly require: (
      treeId: TreeId,
      accountId: AccountId,
      atLeast: TreeRole,
    ) => Effect.Effect<TreeRole, NotFound | Forbidden>
  }
>()('@tawi/api/TreeAccess') {
  static readonly layer = Layer.effect(
    TreeAccess,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      const findRole = SqlSchema.findOneOption({
        Request: Schema.Struct({ treeId: Schema.String, accountId: Schema.String }),
        Result: MemberRow,
        execute: ({ treeId, accountId }) => sql`
          SELECT m.role FROM tree_members m
          JOIN trees t ON t.id = m.tree_id
          WHERE m.tree_id = ${treeId} AND m.account_id = ${accountId} AND t.deleted_at IS NULL`,
      })
      return TreeAccess.of({
        require: Effect.fn('TreeAccess.require')(function* (treeId, accountId, atLeast) {
          const row = yield* findRole({ treeId, accountId }).pipe(Effect.orDie)
          if (Option.isNone(row)) return yield* new NotFound()
          if (rank[row.value.role] < rank[atLeast]) return yield* new Forbidden()
          return row.value.role
        }),
      })
    }),
  )
}
