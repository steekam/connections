import { D1Client } from '@effect/sql-d1'
import {
  Api,
  NotFound,
  type Authentication,
  type EnrolmentAuthentication,
} from '@tawi/api-contract'
import { ByteSize, Effect, Exit, Layer } from 'effect'
import {
  HttpIncomingMessage,
  HttpRouter,
  HttpServer,
  HttpServerError,
  HttpServerRequest,
  HttpServerRespondable,
} from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { WorkerEnv, type Env } from './env'
import { BlobsHandlers } from './handlers/blobs'
import { StubHandlers } from './handlers/stubs'
import { withSecurityHeaders } from './http/security-headers'
import { SyncGate, SyncRoutes } from './http/sync'
import { logEvent, LoggerLive } from './log'
import {
  ApiRateLimitLive,
  AuthenticationDenyAll,
  AuthRateLimitLive,
  EnrolmentDenyAll,
  RequestValidationLive,
} from './middleware'
import { TreeAccess } from './tree-access'

/** JSON bodies are small: keys, wraps and padded envelopes. Blobs stream past this limit. */
const maxJsonBodyBytes = 256 * 1024

/** Logs one line per request: the route template, never the URL. */
const RequestLog = HttpRouter.middleware((httpEffect) =>
  Effect.gen(function* () {
    const started = Date.now()
    const { route } = yield* HttpRouter.RouteContext
    const request = yield* HttpServerRequest.HttpServerRequest
    return yield* httpEffect.pipe(
      Effect.onExit((exit) =>
        Effect.gen(function* () {
          // A failed exit still renders as a response (413 for an oversized body, 500 for a defect).
          const response = Exit.isSuccess(exit)
            ? exit.value
            : (yield* HttpServerError.causeResponse(exit.cause))[0]
          yield* logEvent({
            event: 'request',
            route: route.path,
            method: request.method,
            status: response.status,
            durationMs: Date.now() - started,
            ...(Exit.isFailure(exit) && response.status >= 500 ? { errorCode: 'defect' } : {}),
          })
        }),
      ),
    )
  }),
).layer

const ApiNotFound = HttpRouter.add('*', '/api/*', HttpServerRespondable.toResponse(new NotFound()))

export interface AppOptions {
  /** WP-08 provides the real session check. Defaults to rejecting every token. */
  readonly authentication?: Layer.Layer<Authentication>
  /** WP-08 provides the enrolment-session check. Defaults to rejecting every token. */
  readonly enrolment?: Layer.Layer<EnrolmentAuthentication>
  /** WP-08/WP-09 provide WebSocket authentication. Defaults to rejecting every socket. */
  readonly syncGate?: Layer.Layer<SyncGate>
}

export const makeApp = (env: Env, options: AppOptions = {}) => {
  const Platform = Layer.mergeAll(
    Layer.succeed(WorkerEnv, env),
    LoggerLive,
    HttpServer.layerServices,
    Layer.succeed(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(maxJsonBodyBytes)),
  )
  const Data = TreeAccess.layer.pipe(Layer.provideMerge(D1Client.layer({ db: env.DB })))

  const ApiRoutes = HttpApiBuilder.layer(Api).pipe(
    Layer.provide([StubHandlers, BlobsHandlers]),
    Layer.provide([
      options.authentication ?? AuthenticationDenyAll,
      options.enrolment ?? EnrolmentDenyAll,
      RequestValidationLive,
      AuthRateLimitLive,
      ApiRateLimitLive,
    ]),
  )

  const Routes = Layer.mergeAll(
    ApiRoutes,
    SyncRoutes.pipe(Layer.provide(options.syncGate ?? SyncGate.denyAll)),
    ApiNotFound,
  ).pipe(Layer.provide(RequestLog), Layer.provide(Data), Layer.provideMerge(Platform), Layer.orDie)

  const { handler, dispose } = HttpRouter.toWebHandler(Routes, { disableLogger: true })

  const fetch = async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url)
    const isWorkerRoute = pathname.startsWith('/api/') || pathname.startsWith('/sync/')
    const response = isWorkerRoute ? await handler(request) : await env.ASSETS.fetch(request)
    return withSecurityHeaders(response, { api: isWorkerRoute })
  }

  return { fetch, dispose }
}
