import { Context } from 'effect'
import { HttpApiMiddleware, HttpApiSecurity } from 'effect/http-api'
import { BadRequest, RateLimited, Unauthorized } from './errors'
import type { AccountId, DeviceId } from './schemas'

export interface Session {
  readonly accountId: AccountId
  readonly deviceId: DeviceId
}

export class CurrentSession extends Context.Service<CurrentSession, Session>()(
  '@tawi/api-contract/CurrentSession',
) {}

/** Bearer session token. WP-08 implements the check; the skeleton rejects every token. */
export class Authentication extends HttpApiMiddleware.Service<
  Authentication,
  { provides: CurrentSession; requires: never }
>()('@tawi/api-contract/Authentication', {
  requiredForClient: true,
  security: { bearer: HttpApiSecurity.bearer },
  error: Unauthorized,
}) {}

/** Turns request decoding failures into a `BadRequest` problem that names only the failing paths. */
export class RequestValidation extends HttpApiMiddleware.Service<RequestValidation>()(
  '@tawi/api-contract/RequestValidation',
  { error: BadRequest },
) {}

/** Strict limit for sign-up, sign-in and recovery (the `AUTH_LIMIT` binding). */
export class AuthRateLimit extends HttpApiMiddleware.Service<AuthRateLimit>()(
  '@tawi/api-contract/AuthRateLimit',
  { error: RateLimited },
) {}

/** General limit for everything else (the `API_LIMIT` binding). */
export class ApiRateLimit extends HttpApiMiddleware.Service<ApiRateLimit>()(
  '@tawi/api-contract/ApiRateLimit',
  { error: RateLimited },
) {}
