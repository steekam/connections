/**
 * Telemetry, error reports and feedback (brief 39). Everything here is an allow-list: a field,
 * value or event that is not named is refused. Nothing identifies an account, device or tree.
 */
import { Schema } from 'effect'
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from 'effect/http-api'
import { RateLimited } from './errors'

/** The app's route templates. An address that matches none is reported as `other`. */
export const screenTemplates = [
  '/',
  '/sign-up',
  '/sign-in',
  '/recover',
  '/recover/page',
  '/link-phone',
  '/recovery-kit',
  '/welcome',
  '/welcome/who',
  '/first-person',
  '/me',
  '/me/security',
  '/me/profile',
  '/me/add-phone',
  '/me/devices',
  '/me/export',
  '/me/restore',
  '/me/delete',
  '/me/text-size',
  '/me/removed',
  '/me/privacy',
  '/feedback',
  '/family',
  '/family/list',
  '/family/list/:personId',
  '/family/tree',
  '/family/tree/:personId',
  '/family/add',
  '/family/add/new',
  '/family/check',
  '/family/review',
  '/family/share',
  '/family/access',
  '/family/switch',
  '/family/print',
  '/family/print/:templateId',
  '/family/person/:personId',
  '/family/person/:personId/edit',
  '/family/person/:personId/add-relative',
  '/family/person/:personId/add/:relative',
  '/family/person/:personId/relationship',
  '/family/person/:personId/links',
  '/family/person/:personId/links/:linkId',
  '/family/person/:personId/note',
  '/family/person/:personId/note/:noteId',
  '/search',
  '/connections',
  '/connections/finder',
  '/connections/couple',
  '/connections/groups',
  '/connections/groups/:groupId',
  '/connections/matches',
  '/connections/matches/:matchId',
  '/connections/approvals',
  '/connections/approvals/:proposalId',
  '/connections/shared',
  '/invite/:token',
  '/group/:token',
  '/kit',
  'other',
] as const
export type ScreenTemplate = (typeof screenTemplates)[number]

export const errorTypes = [
  'Error',
  'TypeError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'AbortError',
  'ConstraintError',
  'DataError',
  'InvalidStateError',
  'NetworkError',
  'NotAllowedError',
  'NotFoundError',
  'NotSupportedError',
  'OperationError',
  'QuotaExceededError',
  'SecurityError',
  'TransactionInactiveError',
  'UnknownError',
  'VersionError',
  'Other',
] as const
export type ErrorType = (typeof errorTypes)[number]

/** What a refused or failed call to the server is recorded as. */
export const apiErrorCodes = [
  'BadRequest',
  'Unauthorized',
  'Forbidden',
  'NotFound',
  'Conflict',
  'PayloadTooLarge',
  'RateLimited',
  'NotImplemented',
  'HttpClientError',
] as const

export const syncFailureKinds = ['network', 'refused', 'conflict', 'storage', 'unknown'] as const
export type SyncFailureKind = (typeof syncFailureKinds)[number]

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

export const feedbackKinds = ['problem', 'idea', 'question'] as const
export type FeedbackKind = (typeof feedbackKinds)[number]
export const MAX_FEEDBACK_LENGTH = 4000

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
