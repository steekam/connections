import {
  ApiRateLimit,
  AuthRateLimit,
  BadRequest,
  RateLimited,
  RequestValidation,
} from '@tawi/api-contract'
import { Effect, Layer, SchemaIssue } from 'effect'
import { HttpServerRequest } from 'effect/http'
import { HttpApiMiddleware } from 'effect/http-api'
import { WorkerEnv } from './env'
import { logEvent } from './log'

const formatIssues = SchemaIssue.makeFormatterStandardSchemaV1()

// Only the failing paths go back to the client. Schema messages can quote the
// rejected value, so they are dropped.
export const RequestValidationLive = HttpApiMiddleware.layerSchemaErrorTransform(
  RequestValidation,
  (error) => {
    if (error.kind === 'Body' || error.kind === 'ResponseHeaders') return Effect.die(error)
    const slot = error.kind.toLowerCase()
    const errors = formatIssues(error.cause.issue).issues.map((issue) => ({
      path: [
        slot,
        ...(issue.path ?? []).map((segment) =>
          typeof segment === 'object'
            ? String(segment.key)
            : typeof segment === 'number'
              ? segment
              : String(segment),
        ),
      ],
    }))
    return Effect.fail(new BadRequest({ errors }))
  },
)

/** Keys a rate limit by client IP. The IP is never stored or logged. */
const clientKey = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  return request.headers['cf-connecting-ip'] ?? 'unknown'
})

const limitWith =
  (
    limiter: RateLimit,
    name: 'AUTH_LIMIT' | 'API_LIMIT' | 'PHOTO_IP_LIMIT',
  ): HttpApiMiddleware.HttpApiMiddleware<never, typeof RateLimited, never> =>
  (httpEffect, { endpoint }) =>
    Effect.gen(function* () {
      const key = yield* clientKey
      const { success } = yield* Effect.promise(() => limiter.limit({ key: `${name}:${key}` }))
      if (!success) {
        yield* logEvent({ event: 'rate-limited', route: endpoint.path, errorCode: name })
        return yield* new RateLimited()
      }
      return yield* httpEffect
    })

export const AuthRateLimitLive = Layer.effect(
  AuthRateLimit,
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    return limitWith(env.AUTH_LIMIT, 'AUTH_LIMIT')
  }),
)
export const ApiRateLimitLive = Layer.effect(
  ApiRateLimit,
  Effect.gen(function* () {
    const env = yield* WorkerEnv
    const api = limitWith(env.API_LIMIT, 'API_LIMIT')
    // Many relatives can share one address, so photos have a larger limit of their own here and
    // a limit for each account in the handler.
    const photos = limitWith(env.PHOTO_IP_LIMIT, 'PHOTO_IP_LIMIT')
    return (httpEffect, context) =>
      context.group.identifier === 'blobs' && context.endpoint.identifier === 'download'
        ? photos(httpEffect, context)
        : api(httpEffect, context)
  }),
)
