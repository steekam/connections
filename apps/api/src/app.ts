import { D1Client } from '@effect/sql-d1'
import {
  Api,
  NotFound,
  requestHeader,
  Forbidden,
  type Authentication,
  type EnrolmentAuthentication,
  maxJsonBodyBytes,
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
import { AuthenticationLive, EnrolmentLive, SyncGateLive } from './auth/session'
import { WorkerEnv, type Env } from './env'
import { AccountsHandlers } from './handlers/accounts'
import { BlobsHandlers } from './handlers/blobs'
import { DevicesHandlers } from './handlers/devices'
import { InvitesHandlers } from './handlers/invites'
import { TreesHandlers } from './handlers/trees'
import { VaultHandlers } from './handlers/vault'
import { RecoveryHandlers, SessionsHandlers } from './handlers/sessions'
import { StubHandlers } from './handlers/stubs'
import { SupportHandlers } from './handlers/telemetry'
import { withSecurityHeaders } from './http/security-headers'
import { SyncGate, SyncRoutes } from './http/sync'
import { logEvent, LoggerLive } from './log'
import { ApiRateLimitLive, AuthRateLimitLive, RequestValidationLive } from './middleware'
import { TreeAccess } from './tree-access'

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
  /** Replaced in tests. */
  readonly authentication?: Layer.Layer<Authentication>
  readonly enrolment?: Layer.Layer<EnrolmentAuthentication>
  readonly syncGate?: Layer.Layer<SyncGate>
}

/**
 * SameSite=Strict still lets a sibling subdomain send the cookie, so a state-changing request must
 * carry the app's own header and, when the browser names it, this origin (brief 28).
 */
const crossSite = (request: Request): boolean => {
  if (request.method === 'GET' || request.method === 'HEAD') return false
  const origin = request.headers.get('origin')
  return (
    !request.headers.has(requestHeader) ||
    (origin !== null && origin !== new URL(request.url).origin)
  )
}

const refused = (): Response => {
  const { type, title, status } = new Forbidden()
  return new Response(JSON.stringify({ type, title, status }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  })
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
    Layer.provide([
      StubHandlers,
      BlobsHandlers,
      TreesHandlers,
      VaultHandlers,
      InvitesHandlers,
      AccountsHandlers,
      SessionsHandlers,
      DevicesHandlers,
      RecoveryHandlers,
      SupportHandlers,
    ]),
    Layer.provide([
      options.authentication ?? AuthenticationLive,
      options.enrolment ?? EnrolmentLive,
      RequestValidationLive,
      AuthRateLimitLive,
      ApiRateLimitLive,
    ]),
  )

  const Routes = Layer.mergeAll(
    ApiRoutes,
    SyncRoutes.pipe(Layer.provide(options.syncGate ?? SyncGateLive)),
    ApiNotFound,
  ).pipe(Layer.provide(RequestLog), Layer.provide(Data), Layer.provideMerge(Platform), Layer.orDie)

  const { handler, dispose } = HttpRouter.toWebHandler(Routes, { disableLogger: true })

  const fetch = async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url)
    const isWorkerRoute = pathname.startsWith('/api/') || pathname.startsWith('/sync/')
    const response = !isWorkerRoute
      ? await env.ASSETS.fetch(request)
      : pathname.startsWith('/api/') && crossSite(request)
        ? refused()
        : await handler(request)
    return withSecurityHeaders(response, { api: isWorkerRoute })
  }

  return { fetch, dispose }
}
