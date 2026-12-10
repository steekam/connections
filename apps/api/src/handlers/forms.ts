// "Ask for their side": the drop box for relatives who have no account. The server keeps the hash
// of a link's token and answers sealed to a key it never sees.
import {
  Api,
  BadRequest,
  Conflict,
  CurrentSession,
  maxFormAnswerBodyBytes,
  NotFound,
  PayloadTooLarge,
  RateLimited,
  type FormLinkId,
  type TreeId,
} from '@tawi/api-contract'
import { Effect, Schema } from 'effect'
import { HttpServerRequest, HttpServerResponse } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { bytes, sha256 } from '../auth/hash'
import { WorkerEnv, type Env } from '../env'
import { logEvent } from '../log'
import { randomId } from '../recovery'
import { TreeAccess } from '../tree-access'

export const FORM_LINK_MS = 14 * 24 * 60 * 60 * 1000
export const ANSWERS_PER_LINK = 5

const notAnAnswer = new BadRequest({ errors: [{ path: ['payload'] }] })

const Answer = Schema.fromJsonString(
  Schema.Struct({
    token: Schema.Uint8ArrayFromBase64Url,
    sealed: Schema.Uint8ArrayFromBase64Url,
  }),
)

/** The body as text, or undefined once it passes `max` bytes. `Content-Length` is only a claim. */
const readUpTo = async (body: ReadableStream<Uint8Array>, max: number) => {
  const decoder = new TextDecoder()
  const reader = body.getReader()
  let text = ''
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return text + decoder.decode()
    length += value.length
    if (length > max) {
      await reader.cancel()
      return undefined
    }
    text += decoder.decode(value, { stream: true })
  }
}

/** Run by the cron. The answers go with their link (`ON DELETE CASCADE`). */
/** An answer waits for its keeper 30 days from when it was sent, even after its link has expired. */
export const FORM_ANSWER_MS = 30 * 24 * 60 * 60 * 1000

export const deleteExpiredFormLinks = async (env: Env) => {
  const now = Date.now()
  await env.DB.prepare('DELETE FROM form_answers WHERE created_at <= ?')
    .bind(now - FORM_ANSWER_MS)
    .run()
  await env.DB.prepare(
    `DELETE FROM form_links WHERE expires_at <= ?
     AND NOT EXISTS (SELECT 1 FROM form_answers WHERE link_id = form_links.id)`,
  )
    .bind(now)
    .run()
}

/** The answers to one account's links, in trees it may still change. Binds the account's id. */
const THEIR_ANSWERS = `FROM form_answers a
  JOIN form_links l ON l.id = a.link_id
  JOIN tree_members m ON m.tree_id = l.tree_id AND m.account_id = l.created_by
  WHERE l.created_by = ? AND m.role IN ('owner', 'editor')
  ORDER BY a.created_at`

export const FormsHandlers = HttpApiBuilder.group(Api, 'forms', (handlers) =>
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    const access = yield* TreeAccess

    const liveLink = (token: Uint8Array, now: number) =>
      Effect.gen(function* () {
        const tokenHash = yield* Effect.promise(() => sha256(token))
        // Counted before the lookup, so that a dead token is throttled like a live one.
        const { success } = yield* Effect.promise(() =>
          env.AUTH_LIMIT.limit({ key: `FORM_TOKEN:${btoa(String.fromCharCode(...tokenHash))}` }),
        )
        if (!success) {
          yield* logEvent({ event: 'rate-limited', errorCode: 'form-token' })
          return yield* new RateLimited()
        }
        const link = yield* Effect.promise(() =>
          env.DB.prepare('SELECT id FROM form_links WHERE token_hash = ? AND expires_at > ?')
            .bind(tokenHash, now)
            .first<{ id: string }>(),
        )
        if (!link) return yield* new NotFound()
        return link
      })

    return handlers
      .handle('create', ({ payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          yield* access.require(payload.treeId as TreeId, accountId, 'editor')
          const now = Date.now()
          const expiresAt = now + FORM_LINK_MS
          const created = yield* Effect.promise(() =>
            env.DB.prepare(
              `INSERT OR IGNORE INTO form_links (id, tree_id, created_by, token_hash, expires_at,
               created_at, sealed_record) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            )
              .bind(
                payload.id,
                payload.treeId,
                accountId,
                payload.tokenHash,
                expiresAt,
                now,
                payload.record,
              )
              .run(),
          )
          if (created.meta.changes !== 1) return yield* new Conflict()
          return { expiresAt }
        }),
      )
      .handle('collect', () =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const { results } = yield* Effect.promise(() =>
            env.DB.prepare(
              `SELECT a.id, a.link_id, a.sealed_payload, a.created_at, l.sealed_record
               ${THEIR_ANSWERS}`,
            )
              .bind(accountId)
              .all<{
                id: string
                link_id: string
                sealed_payload: ArrayBuffer
                created_at: number
                sealed_record: ArrayBuffer | null
              }>(),
          )
          return results.map((row) => ({
            id: row.id,
            linkId: row.link_id as FormLinkId,
            sealed: bytes(row.sealed_payload),
            receivedAt: row.created_at,
            record: row.sealed_record && bytes(row.sealed_record),
          }))
        }),
      )
      .handle('waiting', () =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const { results } = yield* Effect.promise(() =>
            env.DB.prepare(`SELECT a.id ${THEIR_ANSWERS}`).bind(accountId).all<{ id: string }>(),
          )
          return results.map((row) => row.id)
        }),
      )
      .handle('deleteAnswer', ({ params }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          const deleted = yield* Effect.promise(() =>
            env.DB.prepare(
              `DELETE FROM form_answers WHERE id = ?
               AND link_id IN (SELECT id FROM form_links WHERE created_by = ?)`,
            )
              .bind(params.answerId, accountId)
              .run(),
          )
          if (deleted.meta.changes !== 1) return yield* new NotFound()
        }),
      )
      .handle('cancel', ({ params }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          yield* Effect.promise(() =>
            env.DB.prepare('DELETE FROM form_links WHERE id = ? AND created_by = ?')
              .bind(params.linkId, accountId)
              .run(),
          )
        }),
      )
      .handle('check', ({ payload }) =>
        Effect.gen(function* () {
          const link = yield* liveLink(payload.token, Date.now())
          const waiting = yield* Effect.promise(() =>
            env.DB.prepare('SELECT COUNT(*) AS count FROM form_answers WHERE link_id = ?')
              .bind(link.id)
              .first<{ count: number }>(),
          )
          if (waiting!.count >= ANSWERS_PER_LINK) return yield* new Conflict()
        }),
      )
      .handleRaw('submit', ({ request }) =>
        Effect.gen(function* () {
          const web = yield* HttpServerRequest.toWeb(request).pipe(Effect.orDie)
          if (web.body === null) return yield* notAnAnswer
          const body = web.body
          const text = yield* Effect.promise(() => readUpTo(body, maxFormAnswerBodyBytes))
          if (text === undefined) return yield* new PayloadTooLarge()
          const { token, sealed } = yield* Schema.decodeUnknownEffect(Answer)(text).pipe(
            Effect.mapError(() => notAnAnswer),
          )
          if (token.length !== 32 || sealed.length === 0 || sealed.length > 64 * 1024) {
            return yield* notAnAnswer
          }
          const now = Date.now()
          const link = yield* liveLink(token, now)
          // Counted in the same statement, so that answers sent at once cannot pass the cap.
          const taken = yield* Effect.promise(() =>
            env.DB.prepare(
              `INSERT INTO form_answers (id, link_id, sealed_payload, created_at)
               SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM form_answers WHERE link_id = ?) < ?`,
            )
              .bind(randomId(), link.id, sealed, now, link.id, ANSWERS_PER_LINK)
              .run(),
          )
          if (taken.meta.changes !== 1) return yield* new Conflict()
          return HttpServerResponse.empty({ status: 204 })
        }),
      )
  }),
)
