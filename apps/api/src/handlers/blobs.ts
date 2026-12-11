import {
  Api,
  BadRequest,
  Conflict,
  CurrentSession,
  isPadmeSize,
  maxBlobBytes,
  maxFamilyBlobBytes,
  maxUploadsPerDay,
  NotFound,
  PayloadTooLarge,
  PhotoSpaceFull,
  RateLimited,
  TooManyUploadsToday,
  unusedBlobDays,
  type BlobId,
  type Session,
  type TreeId,
} from '@tawi/api-contract'
import { Effect, Option, Schema } from 'effect'
import { HttpServerRequest, HttpServerResponse } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { SqlClient, SqlSchema } from 'effect/sql'
import { WorkerEnv, type Env } from '../env'
import { hashTreeId, logEvent, writeLogLine } from '../log'
import { TreeAccess } from '../tree-access'

/** R2 key layout from data-schema.md §2.9. Keys carry no names or meaning. */
export const blobKey = (treeId: TreeId, blobId: BlobId): string => `blob/${treeId}/${blobId}`

const DAY_MS = 24 * 60 * 60 * 1000
/** How long the file may take to arrive. */
const UPLOAD_MS = 5 * 60 * 1000
/** After this an unfinished upload is dead. Longer than `UPLOAD_MS`, so none is still arriving. */
const LEASE_MS = 15 * 60 * 1000

/** A photo is uploaded before the tree says so, so a phone may not call a newer blob unused. */
const SETTLE_MS = DAY_MS
/** R2 deletes at most 1000 keys at once. */
const DISCARD_MAX = 500

const lengthError = new BadRequest({ errors: [{ path: ['headers', 'content-length'] }] })

/** The declared size of an upload, checked before any of the body is read. */
export const uploadLength = (request: HttpServerRequest.HttpServerRequest) =>
  Effect.gen(function* () {
    const header = request.headers['content-length']
    const length = header === undefined ? Number.NaN : Number(header)
    if (!Number.isSafeInteger(length) || length <= 0) return yield* lengthError
    if (length > maxBlobBytes) return yield* new PayloadTooLarge()
    if (!isPadmeSize(length)) return yield* lengthError
    return length
  })

/** Stores the body of an upload, which must be as long as it declared. */
export const storeUpload = (
  env: Env,
  key: string,
  request: HttpServerRequest.HttpServerRequest,
  length: number,
) =>
  Effect.gen(function* () {
    const web = yield* HttpServerRequest.toWeb(request).pipe(Effect.orDie)
    const body = web.body
    if (body === null) return yield* lengthError
    yield* Effect.tryPromise((signal) =>
      env.BLOBS.put(key, body.pipeThrough(new FixedLengthStream(length), { signal })),
    ).pipe(
      Effect.timeout(UPLOAD_MS),
      Effect.withSpan('r2.put', { attributes: { store: 'r2', origin: 'api' } }),
      Effect.mapError(() => lengthError),
    )
  })

const BlobRow = Schema.Struct({
  padded_bytes: Schema.Number,
  pending_since: Schema.NullOr(Schema.Number),
})

/**
 * Deletes blobs, and says how many. They are first made pending, which stops downloads and marks:
 * only one caller deletes a file, never one whose upload has since finished or started again, and
 * never one that came back into use. Whatever a failure leaves pending is deleted another time.
 */
const discard = async (
  env: Env,
  where: string,
  ...values: (string | number)[]
): Promise<number> => {
  const { results } = await env.DB.prepare(
    `UPDATE blobs SET pending_since = ?
     WHERE id IN (SELECT id FROM blobs WHERE ${where} LIMIT ${DISCARD_MAX})
     RETURNING id, tree_id`,
  )
    .bind(Date.now(), ...values)
    .all<{ id: BlobId; tree_id: TreeId }>()
  if (results.length === 0) return 0
  await env.BLOBS.delete(results.map((row) => blobKey(row.tree_id, row.id)))
  await env.DB.prepare(
    `DELETE FROM blobs WHERE pending_since IS NOT NULL
     AND id IN (SELECT value FROM json_each(?))`,
  )
    .bind(JSON.stringify(results.map((row) => row.id)))
    .run()
  return results.length
}

/** Deletes the blobs that have been marked unused for long enough. Runs once a day. */
export const purgeUnusedBlobs = async (env: Env): Promise<void> => {
  const cutoff = Date.now() - unusedBlobDays * DAY_MS
  let purged = 0
  for (;;) {
    const count = await discard(env, 'deleted_at <= ?', cutoff)
    purged += count
    if (count < DISCARD_MAX) break
  }
  if (purged > 0) writeLogLine('Info', { event: 'blobs.purged', opCount: purged })
}

export const BlobsHandlers = HttpApiBuilder.group(Api, 'blobs', (handlers) =>
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    const sql = yield* SqlClient.SqlClient
    const access = yield* TreeAccess

    const findBlob = SqlSchema.findOneOption({
      Request: Schema.Struct({ id: Schema.String, treeId: Schema.String }),
      Result: BlobRow,
      execute: ({ id, treeId }) =>
        sql`SELECT padded_bytes, pending_since FROM blobs WHERE id = ${id} AND tree_id = ${treeId}`,
    })

    /**
     * Takes a place for the file before any of it is stored. The caps are checked inside the INSERT,
     * so uploads sent at once cannot pass them together. Deleted blobs count until they are purged.
     */
    const reserve = (treeId: TreeId, blobId: BlobId, bytes: number, session: Session) =>
      Effect.gen(function* () {
        const now = Date.now()
        const used = '(SELECT COALESCE(SUM(padded_bytes), 0) FROM blobs WHERE tree_id = ?)'
        const uploads = `(SELECT COUNT(*) FROM blobs WHERE created_at > ? AND uploaded_by IN
          (SELECT id FROM devices WHERE account_id = ?))`
        const [inserted, state] = yield* Effect.promise(() =>
          env.DB.batch<{ taken: number; used: number }>([
            env.DB.prepare(
              `INSERT INTO blobs (id, tree_id, padded_bytes, uploaded_by, created_at, pending_since)
               SELECT ?, ?, ?, ?, ?, ? WHERE ${used} + ? <= ? AND ${uploads} < ?
               ON CONFLICT (id) DO NOTHING`,
            ).bind(
              blobId,
              treeId,
              bytes,
              session.deviceId,
              now,
              now,
              treeId,
              bytes,
              maxFamilyBlobBytes,
              now - DAY_MS,
              session.accountId,
              maxUploadsPerDay,
            ),
            // Blob ids are unique across trees (the D1 primary key), and are never overwritten.
            env.DB.prepare(
              `SELECT EXISTS (SELECT 1 FROM blobs WHERE id = ?) AS taken, ${used} AS used`,
            ).bind(blobId, treeId),
          ]),
        )
        if (inserted!.meta.changes === 1) return
        const { taken, used: usedBytes } = state!.results[0]!
        if (taken) return yield* new Conflict()
        if (usedBytes + bytes > maxFamilyBlobBytes) return yield* new PhotoSpaceFull()
        return yield* new TooManyUploadsToday()
      })

    return handlers
      .handleRaw('upload', ({ params, request }) =>
        Effect.gen(function* () {
          const session = yield* CurrentSession
          const length = yield* uploadLength(request)

          yield* access.require(params.treeId, session.accountId, 'editor')
          yield* Effect.promise(() =>
            discard(env, 'tree_id = ? AND pending_since < ?', params.treeId, Date.now() - LEASE_MS),
          )
          yield* reserve(params.treeId, params.blobId, length, session)

          yield* Effect.gen(function* () {
            yield* storeUpload(env, blobKey(params.treeId, params.blobId), request, length)
            yield* sql`UPDATE blobs SET pending_since = NULL WHERE id = ${params.blobId}`.pipe(
              Effect.orDie,
            )
          }).pipe(
            // If this fails too, the next upload to the family clears it once the lease is over.
            Effect.onError(() =>
              Effect.ignore(
                Effect.tryPromise(() =>
                  discard(env, 'id = ? AND pending_since IS NOT NULL', params.blobId),
                ),
              ),
            ),
          )
          const treeIdHash = yield* hashTreeId(env.LOG_HASH_KEY, params.treeId, new Date())
          yield* logEvent({ event: 'blob.stored', treeIdHash, bytes: length })
          return yield* HttpServerResponse.json(
            { id: params.blobId, paddedBytes: length },
            { status: 201 },
          ).pipe(Effect.orDie)
        }),
      )
      .handleRaw('download', ({ params }) =>
        Effect.gen(function* () {
          const session = yield* CurrentSession
          const { success } = yield* Effect.promise(() =>
            env.PHOTO_LIMIT.limit({ key: `PHOTO_LIMIT:${session.accountId}` }),
          )
          if (!success) return yield* new RateLimited()
          yield* access.require(params.treeId, session.accountId, 'viewer')
          const row = yield* findBlob({ id: params.blobId, treeId: params.treeId }).pipe(
            Effect.orDie,
          )
          // One marked unused still opens until it is purged: Undo may have brought its photo back.
          if (Option.isNone(row) || row.value.pending_since !== null) return yield* new NotFound()
          const object = yield* Effect.promise(() =>
            env.BLOBS.get(blobKey(params.treeId, params.blobId)),
          ).pipe(Effect.withSpan('r2.get', { attributes: { store: 'r2', origin: 'api' } }))
          if (object === null) return yield* new NotFound()
          return HttpServerResponse.raw(
            new Response(object.body, {
              headers: {
                'Content-Type': 'application/octet-stream',
                'Content-Length': String(object.size),
              },
            }),
          )
        }),
      )
      .handle('list', ({ params }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          yield* access.require(params.treeId, accountId, 'viewer')
          const { results } = yield* Effect.promise(() =>
            env.DB.prepare(
              `SELECT id, deleted_at FROM blobs WHERE tree_id = ? AND pending_since IS NULL`,
            )
              .bind(params.treeId)
              .all<{ id: BlobId; deleted_at: number | null }>(),
          )
          return results.map(({ id, deleted_at }) => ({ id, unused: deleted_at !== null }))
        }),
      )
      .handle('mark', ({ params, payload }) =>
        Effect.gen(function* () {
          const { accountId } = yield* CurrentSession
          yield* access.require(params.treeId, accountId, 'editor')
          const now = Date.now()
          const ids = 'id IN (SELECT value FROM json_each(?))'
          yield* Effect.promise(() =>
            env.DB.batch([
              // Marking one again must not start its days again.
              env.DB.prepare(
                `UPDATE blobs SET deleted_at = ? WHERE tree_id = ? AND ${ids}
                 AND deleted_at IS NULL AND created_at <= ?`,
              ).bind(now, params.treeId, JSON.stringify(payload.unused), now - SETTLE_MS),
              // Last, so that a blob named both ways is kept. A purge that has begun is not undone.
              env.DB.prepare(
                `UPDATE blobs SET deleted_at = NULL WHERE tree_id = ? AND ${ids}
                 AND pending_since IS NULL`,
              ).bind(params.treeId, JSON.stringify(payload.inUse)),
            ]),
          )
        }),
      )
  }),
)
