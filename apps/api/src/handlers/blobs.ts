import {
  Api,
  BadRequest,
  Conflict,
  CurrentSession,
  isPadmeSize,
  maxBlobBytes,
  NotFound,
  NotImplemented,
  PayloadTooLarge,
  type BlobId,
  type TreeId,
} from '@tawi/api-contract'
import { Effect, Option, Schema } from 'effect'
import { HttpServerRequest, HttpServerResponse } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { SqlClient, SqlSchema } from 'effect/sql'
import { WorkerEnv } from '../env'
import { hashTreeId, logEvent } from '../log'
import { TreeAccess } from '../tree-access'

/** R2 key layout from data-schema.md §2.9. Keys carry no names or meaning. */
export const blobKey = (treeId: TreeId, blobId: BlobId): string => `blob/${treeId}/${blobId}`

const lengthError = new BadRequest({ errors: [{ path: ['headers', 'content-length'] }] })

const BlobRow = Schema.Struct({
  padded_bytes: Schema.Number,
  deleted_at: Schema.NullOr(Schema.Number),
})

export const BlobsHandlers = HttpApiBuilder.group(Api, 'blobs', (handlers) =>
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    const sql = yield* SqlClient.SqlClient
    const access = yield* TreeAccess

    const findBlob = SqlSchema.findOneOption({
      Request: Schema.Struct({ id: Schema.String, treeId: Schema.String }),
      Result: BlobRow,
      execute: ({ id, treeId }) =>
        sql`SELECT padded_bytes, deleted_at FROM blobs WHERE id = ${id} AND tree_id = ${treeId}`,
    })

    // Blob ids are unique across trees (the D1 primary key).
    const blobIdTaken = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: Schema.Struct({ id: Schema.String }),
      execute: (id) => sql`SELECT id FROM blobs WHERE id = ${id}`,
    })

    return handlers
      .handleRaw('upload', ({ params, request }) =>
        Effect.gen(function* () {
          const session = yield* CurrentSession
          // Check the declared size before reading any of the body.
          const header = request.headers['content-length']
          const length = header === undefined ? Number.NaN : Number(header)
          if (!Number.isSafeInteger(length) || length <= 0) return yield* lengthError
          if (length > maxBlobBytes) return yield* new PayloadTooLarge()
          if (!isPadmeSize(length)) return yield* lengthError

          yield* access.require(params.treeId, session.accountId, 'editor')
          // Blobs are never overwritten.
          if (Option.isSome(yield* blobIdTaken(params.blobId).pipe(Effect.orDie)))
            return yield* new Conflict()

          const web = yield* HttpServerRequest.toWeb(request).pipe(Effect.orDie)
          if (web.body === null) return yield* lengthError
          const body = web.body.pipeThrough(new FixedLengthStream(length))
          const stored = yield* Effect.tryPromise(() =>
            // The condition stops a concurrent upload of the same id from replacing the object.
            env.BLOBS.put(blobKey(params.treeId, params.blobId), body, {
              onlyIf: { etagDoesNotMatch: '*' },
            }),
          ).pipe(
            Effect.withSpan('r2.put', { attributes: { store: 'r2', origin: 'api' } }),
            Effect.mapError(() => lengthError),
          )
          if (stored === null) return yield* new Conflict()

          yield* sql`INSERT INTO blobs (id, tree_id, padded_bytes, uploaded_by, created_at)
            VALUES (${params.blobId}, ${params.treeId}, ${length}, ${session.deviceId}, ${Date.now()})`.pipe(
            Effect.orDie,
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
          yield* access.require(params.treeId, session.accountId, 'viewer')
          const row = yield* findBlob({ id: params.blobId, treeId: params.treeId }).pipe(
            Effect.orDie,
          )
          if (Option.isNone(row) || row.value.deleted_at !== null) return yield* new NotFound()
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
      .handle('remove', () => Effect.fail(new NotImplemented()))
  }),
)
