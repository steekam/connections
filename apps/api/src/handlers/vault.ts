import { Api, Conflict, CurrentSession, NotFound } from '@tawi/api-contract'
import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { WorkerEnv } from '../env'

export const VaultHandlers = HttpApiBuilder.group(Api, 'vault', (handlers) =>
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    return handlers
      .handle('get', () =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const row = yield* Effect.promise(() =>
            env.DB.prepare('SELECT version, sealed FROM account_vaults WHERE account_id = ?')
              .bind(accountId)
              .first<{ version: number; sealed: ArrayBuffer }>(),
          )
          if (!row) return yield* new NotFound()
          return { version: row.version, sealed: new Uint8Array(row.sealed) }
        }),
      )
      .handle('put', ({ payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const now = Date.now()
          const version = payload.expectedVersion + 1
          // Compare and set: a second phone that wrote first makes this one read and merge again.
          const statement =
            payload.expectedVersion === 0
              ? env.DB.prepare(
                  `INSERT INTO account_vaults (account_id, version, sealed, updated_at)
                   VALUES (?, 1, ?, ?) ON CONFLICT DO NOTHING`,
                ).bind(accountId, payload.sealed, now)
              : env.DB.prepare(
                  `UPDATE account_vaults SET version = ?, sealed = ?, updated_at = ?
                   WHERE account_id = ? AND version = ?`,
                ).bind(version, payload.sealed, now, accountId, payload.expectedVersion)
          const { meta } = yield* Effect.promise(() => statement.run())
          if (meta.changes !== 1) return yield* new Conflict()
          return { version }
        }),
      )
  }),
)
