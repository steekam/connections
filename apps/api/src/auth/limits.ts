import { RateLimited } from '@tawi/api-contract'
import { Effect } from 'effect'
import type { Env } from '../env'
import { logEvent } from '../log'
import { pepper } from './hash'

/** Wrong guesses allowed in a row before a wait. The per-address limit is AUTH_LIMIT. */
export const FREE_GUESSES = 5
export const FIRST_WAIT_MS = 60 * 1000
export const MAX_WAIT_MS = 24 * 60 * 60 * 1000

/**
 * Counts wrong guesses against one thing (an account, or a login that may not exist). After
 * `FREE_GUESSES` every further miss doubles the wait. A correct guess clears the count.
 */
export const guessLimit = (env: Env, subject: string) =>
  Effect.gen(function* () {
    const key = yield* Effect.promise(() => pepper(env.AUTH_PEPPER, 'limit', subject))
    const row = yield* Effect.promise(() =>
      env.DB.prepare('SELECT failed_count, locked_until FROM auth_failures WHERE key_hash = ?')
        .bind(key)
        .first<{ failed_count: number; locked_until: number | null }>(),
    )
    if (row?.locked_until != null && row.locked_until > Date.now()) {
      yield* logEvent({ event: 'rate-limited', errorCode: 'guesses' })
      return yield* new RateLimited()
    }
    return {
      failed: Effect.promise(() => {
        const count = (row?.failed_count ?? 0) + 1
        const wait =
          count < FREE_GUESSES
            ? null
            : Date.now() + Math.min(FIRST_WAIT_MS * 2 ** (count - FREE_GUESSES), MAX_WAIT_MS)
        // Adds in SQL, so that guesses sent at once all count.
        return env.DB.prepare(
          `INSERT INTO auth_failures (key_hash, failed_count, locked_until) VALUES (?, 1, ?)
           ON CONFLICT (key_hash) DO UPDATE SET
             failed_count = failed_count + 1, locked_until = excluded.locked_until`,
        )
          .bind(key, wait)
          .run()
      }),
      succeeded: Effect.promise(() =>
        env.DB.prepare('DELETE FROM auth_failures WHERE key_hash = ?').bind(key).run(),
      ),
    }
  })
