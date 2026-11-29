/**
 * Telemetry, error reports and feedback (brief 39). Everything here is an allow-list: a field,
 * value or event that is not named is refused. Nothing identifies an account, device or tree.
 */
import { Schema } from 'effect'
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from 'effect/http-api'
import { RateLimited } from './errors'
import {
  apiErrorCodes,
  errorTypes,
  feedbackKinds,
  MAX_FEEDBACK_LENGTH,
  screenTemplates,
  syncFailureKinds,
} from './names'

export const ErrorCode = Schema.Literals([...errorTypes, ...apiErrorCodes])
export type ErrorCode = typeof ErrorCode.Type

const AppVersion = Schema.String.check(Schema.isPattern(/^[0-9A-Za-z.+-]{1,32}$/))
const Screen = Schema.Literals(screenTemplates)
const Milliseconds = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 600_000 }))
/** A place in one of the app's own bundle files. */
const Frame = Schema.String.check(
  Schema.isPattern(/^(assets\/)?[A-Za-z0-9_.-]{1,80}\.js:\d{1,7}:\d{1,7}$/),
)

const event = <const N extends string, F extends Schema.Struct.Fields>(name: N, fields: F) =>
  Schema.Struct({ event: Schema.Literal(name), appVersion: AppVersion, ...fields })

export const TelemetryEvent = Schema.Union([
  event('screen', { screen: Screen }),
  event('signup_done', { lock: Schema.Literals(['passkey', 'password']) }),
  event('sync_failure', { kind: Schema.Literals(syncFailureKinds) }),
  event('error', {
    type: Schema.Literals(errorTypes),
    frames: Schema.Array(Frame).check(Schema.isMaxLength(5)),
    screen: Screen,
  }),
  event('error_code', { code: ErrorCode }),
  event('timing', { name: Schema.Literals(['boot', 'signup']), ms: Milliseconds }),
])
export type TelemetryEvent = typeof TelemetryEvent.Type

export class TelemetryApi extends HttpApiGroup.make('telemetry')
  .add(
    HttpApiEndpoint.post('report', '/', {
      payload: TelemetryEvent,
      success: HttpApiSchema.NoContent,
    }),
  )
  .prefix('/api/telemetry')
  // A field that is not on the list is refused, not quietly dropped.
  .annotate(HttpApi.PayloadParseOptions, { onExcessProperty: 'error' }) {}

const Megabytes = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100_000_000 }))

/** What the form attaches on its own. The person sees all of it before sending. */
export const FeedbackContext = Schema.Struct({
  appVersion: AppVersion,
  build: Schema.String.check(Schema.isPattern(/^[0-9a-z-]{1,40}$/)),
  browser: Schema.String.check(
    Schema.isPattern(/^(Chrome|Safari|Firefox|Edge|Samsung Internet|Opera|Other)( \d{1,4})?$/),
  ),
  os: Schema.String.check(
    Schema.isPattern(/^(Android|iOS|Windows|macOS|Linux|Other)( \d{1,3}(\.\d{1,3})?)?$/),
  ),
  display: Schema.Literals(['installed', 'browser']),
  screen: Screen,
  online: Schema.Boolean,
  sync: Schema.Literals(['phone', 'everywhere']),
  errorCodes: Schema.Array(ErrorCode).check(Schema.isMaxLength(10)),
  storageUsedMb: Schema.optionalKey(Megabytes),
  storageQuotaMb: Schema.optionalKey(Megabytes),
  textSize: Schema.Literals(['base', 'bigger', 'biggest']),
  language: Schema.String.check(
    Schema.isPattern(/^(unknown|[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3})$/),
  ),
  time: Schema.String.check(Schema.isPattern(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/)),
})
export type FeedbackContext = typeof FeedbackContext.Type

export const Feedback = Schema.Struct({
  kind: Schema.Literals(feedbackKinds),
  rating: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 5 }))),
  message: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_FEEDBACK_LENGTH)),
  context: FeedbackContext,
})
export type Feedback = typeof Feedback.Type

export class FeedbackApi extends HttpApiGroup.make('feedback')
  .add(
    HttpApiEndpoint.post('send', '/', {
      payload: Feedback,
      success: HttpApiSchema.NoContent,
      error: RateLimited,
    }),
  )
  .prefix('/api/feedback')
  .annotate(HttpApi.PayloadParseOptions, { onExcessProperty: 'error' }) {}
