import { Context } from 'effect'
import { HttpApiMiddleware, HttpApiSecurity } from 'effect/http-api'
import { BadRequest, RateLimited, Unauthorized } from './errors'
import { enrolmentCookie, sessionCookie, type AccountId, type DeviceId } from './schemas'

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
  security: { session: HttpApiSecurity.apiKey({ in: 'cookie', key: sessionCookie }) },
  error: Unauthorized,
}) {}

export interface Enrolment {
  readonly accountId: AccountId
}

export class CurrentEnrolment extends Context.Service<CurrentEnrolment, Enrolment>()(
  '@tawi/api-contract/CurrentEnrolment',
) {}

/**
 * The short-lived session a sign-in returns before a device is registered. It can do one thing:
 * register one device. It lasts at most 10 minutes and is spent by that registration.
 */
export class EnrolmentAuthentication extends HttpApiMiddleware.Service<
  EnrolmentAuthentication,
  { provides: CurrentEnrolment; requires: never }
>()('@tawi/api-contract/EnrolmentAuthentication', {
  security: { enrolment: HttpApiSecurity.apiKey({ in: 'cookie', key: enrolmentCookie }) },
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
