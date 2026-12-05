import {
  BadRequest,
  Forbidden,
  NotFound,
  TreeId,
  Unauthorized,
  type Session,
} from '@tawi/api-contract'
import { Context, Effect, Layer, Schema } from 'effect'
import {
  HttpRouter,
  HttpServerRequest,
  HttpServerResponse,
  HttpServerRespondable,
} from 'effect/http'
import { WorkerEnv } from '../env'
import { formatTraceparent } from '@tawi/telemetry/trace'
import { currentTrace } from '../telemetry'
import { TreeAccess } from '../tree-access'
import { accountHeader, deviceHeader } from '../tree-sync'

/**
 * Authenticates a sync WebSocket. Browsers cannot set an Authorization header
 * on a WebSocket, so WP-08/WP-09 decide how the token travels. The skeleton
 * rejects every connection.
 */
export class SyncGate extends Context.Service<
  SyncGate,
  {
    readonly authenticate: (
      request: HttpServerRequest.HttpServerRequest,
    ) => Effect.Effect<Session, Unauthorized>
  }
>()('@tawi/api/SyncGate') {
  static readonly denyAll = Layer.succeed(
    SyncGate,
    SyncGate.of({ authenticate: () => Effect.fail(new Unauthorized()) }),
  )
}

const decodeTreeId = Schema.decodeUnknownEffect(TreeId)

const makeSyncRoute = Effect.gen(function* () {
  const gate = yield* SyncGate
  const access = yield* TreeAccess
  const env = yield* WorkerEnv

  const route = Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest
    const { treeId: raw } = yield* HttpRouter.params
    const treeId = yield* decodeTreeId(raw).pipe(
      Effect.mapError(() => new BadRequest({ errors: [{ path: ['params', 'treeId'] }] })),
    )
    if (request.headers['upgrade']?.toLowerCase() !== 'websocket') {
      return HttpServerResponse.empty({ status: 426, headers: { Upgrade: 'websocket' } })
    }
    const session = yield* gate.authenticate(request)
    yield* access.require(treeId, session.accountId, 'viewer')
    const stub = env.TREE_SYNC.get(env.TREE_SYNC.idFromName(`tree:${treeId}`))
    const web = yield* HttpServerRequest.toWeb(request).pipe(Effect.orDie)
    const forwarded = new Request(web)
    forwarded.headers.set(accountHeader, session.accountId)
    forwarded.headers.set(deviceHeader, session.deviceId)
    // The socket's trace: every message on it is traced as this connection (a WebSocket cannot
    // carry a header per message, so the Durable Object keeps this one with the socket).
    const trace = yield* currentTrace
    if (trace) forwarded.headers.set('traceparent', formatTraceparent(trace))
    const response = yield* Effect.promise(() => stub.fetch(forwarded))
    return HttpServerResponse.raw(response)
  }).pipe(
    Effect.catchTags({
      BadRequest: (error: BadRequest) => HttpServerRespondable.toResponse(error),
      Unauthorized: (error: Unauthorized) => HttpServerRespondable.toResponse(error),
      NotFound: (error: NotFound) => HttpServerRespondable.toResponse(error),
      Forbidden: (error: Forbidden) => HttpServerRespondable.toResponse(error),
    }),
  )
  return HttpRouter.add('GET', '/sync/:treeId', route)
})

export const SyncRoutes = Layer.unwrap(makeSyncRoute)
