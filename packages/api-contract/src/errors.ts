import { Schema } from 'effect'
import { HttpApiError } from 'effect/http-api'

// Every error is an RFC 9457 problem (application/problem+json). `type` is a
// stable URN that clients switch on; `title` is fixed per type. Error bodies
// never echo request values back.

export const ProblemPath = Schema.Array(Schema.Union([Schema.String, Schema.Number]))

export class BadRequest extends HttpApiError.Problem<BadRequest>()(
  'BadRequest',
  { type: 'urn:tawi:problem:bad-request', status: 400, title: 'The request is not valid.' },
  { errors: Schema.optionalKey(Schema.Array(Schema.Struct({ path: ProblemPath }))) },
) {}

export class Unauthorized extends HttpApiError.Problem<Unauthorized>()('Unauthorized', {
  type: 'urn:tawi:problem:unauthorized',
  status: 401,
  title: 'Sign in to continue.',
}) {}

export class Forbidden extends HttpApiError.Problem<Forbidden>()('Forbidden', {
  type: 'urn:tawi:problem:forbidden',
  status: 403,
  title: 'You do not have access to this.',
}) {}

export class NotFound extends HttpApiError.Problem<NotFound>()('NotFound', {
  type: 'urn:tawi:problem:not-found',
  status: 404,
  title: 'Not found.',
}) {}

export class Conflict extends HttpApiError.Problem<Conflict>()('Conflict', {
  type: 'urn:tawi:problem:conflict',
  status: 409,
  title: 'This already exists.',
}) {}

// A key rotation would leave these streams' work behind unseen: show them to the owner, who syncs
// again or names them in `dropped`.
export class OmittedStreams extends HttpApiError.Problem<OmittedStreams>()(
  'OmittedStreams',
  {
    type: 'urn:tawi:problem:omitted-streams',
    status: 409,
    title: 'Some work would be left behind.',
  },
  { streams: Schema.Array(Schema.Struct({ devicePk: Schema.String, kind: Schema.String })) },
) {}

export class PayloadTooLarge extends HttpApiError.Problem<PayloadTooLarge>()('PayloadTooLarge', {
  type: 'urn:tawi:problem:payload-too-large',
  status: 413,
  title: 'The upload is too large.',
}) {}

// The family's photos have reached `maxFamilyBlobBytes`.
export class PhotoSpaceFull extends HttpApiError.Problem<PhotoSpaceFull>()('PhotoSpaceFull', {
  type: 'urn:tawi:problem:photo-space-full',
  status: 409,
  title: "The family's photo space is full.",
}) {}

// The account has reached `maxUploadsPerDay`. Trying again in a minute does not help.
export class TooManyUploadsToday extends HttpApiError.Problem<TooManyUploadsToday>()(
  'TooManyUploadsToday',
  {
    type: 'urn:tawi:problem:too-many-uploads-today',
    status: 429,
    title: 'Too many photos added today. Try again tomorrow.',
  },
) {}

export class RateLimited extends HttpApiError.Problem<RateLimited>()('RateLimited', {
  type: 'urn:tawi:problem:rate-limited',
  status: 429,
  title: 'Too many requests. Try again in a minute.',
}) {}

export class InternalError extends HttpApiError.Problem<InternalError>()('InternalError', {
  type: 'urn:tawi:problem:internal',
  status: 500,
  title: 'Something went wrong on our side.',
}) {}

export class NotImplemented extends HttpApiError.Problem<NotImplemented>()('NotImplemented', {
  type: 'urn:tawi:problem:not-implemented',
  status: 501,
  title: 'Not available yet.',
}) {}
