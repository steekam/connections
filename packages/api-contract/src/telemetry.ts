/**
 * Telemetry, error reports and feedback (brief 39). Everything here is an allow-list: a field,
 * value or event that is not named is refused. Nothing identifies an account, device or tree.
 */
import { durationBucketValues, durationLabelValues } from '@tawi/telemetry/bucket'
import { breadcrumbKinds, swUpdateStages } from '@tawi/telemetry/names'
import { looksLikeId, redactAttrs } from '@tawi/telemetry/redact'
import { Schema } from 'effect'
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from 'effect/http-api'
import { RateLimited } from './errors'
import {
  apiErrorCodes,
  errorTypes,
  feedbackKinds,
  MAX_FEEDBACK_LENGTH,
  recoveryShapes,
  recoverySteps,
  screenTemplates,
  syncFailureKinds,
  timingNames,
  wayKinds,
} from './names'

export const ErrorCode = Schema.Literals([...errorTypes, ...apiErrorCodes])
export type ErrorCode = typeof ErrorCode.Type

const AppVersion = Schema.String.check(Schema.isPattern(/^[0-9A-Za-z.+-]{1,32}$/))
/** The git SHA the code was built from. Older phones do not send it. */
const Release = Schema.String.check(Schema.isPattern(/^([0-9a-f]{7,40}|dev)$/))
const Screen = Schema.Literals(screenTemplates)
/** A duration is only ever sent as a bucket's upper bound. */
const Milliseconds = Schema.Literals(durationBucketValues)
/** A place in one of the app's own bundle files. */
const Frame = Schema.String.check(
  Schema.isPattern(/^(assets\/)?[A-Za-z0-9_.-]{1,80}\.js:\d{1,7}:\d{1,7}$/),
)
const Fingerprint = Schema.String.check(Schema.isPattern(/^[0-9a-f]{8}$/))
/** Screen and action names only, never values. */
const Breadcrumb = Schema.Struct({
  kind: Schema.Literals(breadcrumbKinds),
  name: Schema.String.check(
    Schema.isPattern(/^(\/[\w/:*.-]{0,127}|other|[A-Za-z][\w.-]{0,63})$/),
    Schema.makeFilter((name: string) => !looksLikeId(name), { message: 'not an id' }),
  ),
})
const Breadcrumbs = Schema.Array(Breadcrumb).check(Schema.isMaxLength(10))

/** The `traceparent` of the action that made the event, so one batch can span several actions. */
const Traceparent = Schema.String.check(
  Schema.isPattern(/^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/),
)

/**
 * The allow-listed events. `extra` adds fields to every member: none for a single event (the
 * trace travels in the `traceparent` header), a `traceparent` for an item of a batch.
 */
const events = <const X extends Schema.Struct.Fields>(extra: X) => {
  const event = <const N extends string, F extends Schema.Struct.Fields>(name: N, fields: F) =>
    Schema.Struct({
      event: Schema.Literal(name),
      appVersion: AppVersion,
      release: Schema.optionalKey(Release),
      ...fields,
      ...extra,
    })
  return Schema.Union([
    event('screen', { screen: Screen }),
    event('signup_done', { lock: Schema.Literals(['passkey', 'password']) }),
    event('sync_failure', { kind: Schema.Literals(syncFailureKinds) }),
    event('error', {
      type: Schema.Literals(errorTypes),
      frames: Schema.Array(Frame).check(Schema.isMaxLength(5)),
      screen: Screen,
      fingerprint: Schema.optionalKey(Fingerprint),
      breadcrumbs: Schema.optionalKey(Breadcrumbs),
    }),
    event('error_code', { code: ErrorCode }),
    event('way_set_up', { kind: Schema.Literals(wayKinds) }),
    event('recovery_step', {
      step: Schema.Literals(recoverySteps),
      kind: Schema.optionalKey(Schema.Literals(recoveryShapes)),
    }),
    event('module_load_failed', {
      screen: Screen,
      attempt: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 9 })),
    }),
    event('sw_update', { update: Schema.Literals(swUpdateStages) }),
    event('vault_rollback_refused', {}),
    event('timing', {
      name: Schema.Literals(timingNames),
      ms: Milliseconds,
      outcome: Schema.optionalKey(Schema.Literals(['ok', 'fail'])),
    }),
  ])
}

export const TelemetryEvent = events({})
export type TelemetryEvent = typeof TelemetryEvent.Type

/** An event of a batch, with the trace of the action that made it. */
export const TelemetryItem = events({ traceparent: Traceparent })
export type TelemetryItem = typeof TelemetryItem.Type

export const MAX_BATCH_EVENTS = 10

/**
 * The body of a batch. Each item is decoded alone against `TelemetryItem` (with excess fields
 * refused), so one bad item does not drop the others. Only the shape of the body is checked here.
 */
export const TelemetryBatch = Schema.Struct({
  events: Schema.Array(Schema.Unknown).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(MAX_BATCH_EVENTS),
  ),
})
export type TelemetryBatch = typeof TelemetryBatch.Type

/** The answer when some items were refused. A batch with no refused item answers 204. */
export const TelemetryBatchResult = Schema.Struct({
  accepted: Schema.Int,
  rejected: Schema.Int,
})
export type TelemetryBatchResult = typeof TelemetryBatchResult.Type

export class TelemetryApi extends HttpApiGroup.make('telemetry')
  .add(
    HttpApiEndpoint.post('report', '/', {
      payload: TelemetryEvent,
      success: HttpApiSchema.NoContent,
      error: RateLimited,
    }),
    // One request for up to ten events. `report` stays for phones that still run an older app.
    HttpApiEndpoint.post('reportBatch', '/batch', {
      payload: TelemetryBatch,
      success: [TelemetryBatchResult, HttpApiSchema.NoContent],
      error: RateLimited,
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

/**
 * One line of the phone's recent activity, sent only when the person ticks the box. It is the
 * redacted summary the local buffer holds: allow-listed attributes, bucket labels and trace ids.
 */
export const ActivityEntry = Schema.Struct({
  at: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 4_102_444_800_000 })),
  kind: Schema.Literals(['event', 'span', 'timing', 'error']),
  name: Schema.String.check(
    Schema.isPattern(/^[A-Za-z][\w.-]{0,63}$/),
    Schema.makeFilter((name: string) => !looksLikeId(name), { message: 'not an id' }),
  ),
  attrs: Schema.Record(
    Schema.String,
    Schema.Union([Schema.String, Schema.Number, Schema.Boolean]),
  ).check(
    Schema.makeFilter((attrs: object) => redactAttrs(attrs).dropped.length === 0, {
      message: 'only allow-listed attributes',
    }),
  ),
  trace: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[0-9a-f]{32}$/))),
  duration: Schema.optionalKey(Schema.Literals(durationLabelValues)),
  outcome: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[a-z][a-z_]{0,15}$/))),
  fingerprint: Schema.optionalKey(Fingerprint),
  frames: Schema.optionalKey(Schema.Array(Frame).check(Schema.isMaxLength(5))),
  breadcrumbs: Schema.optionalKey(Breadcrumbs),
})
export type ActivityEntry = typeof ActivityEntry.Type

export const MAX_ACTIVITY_ENTRIES = 500

export const Feedback = Schema.Struct({
  kind: Schema.Literals(feedbackKinds),
  rating: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 5 }))),
  message: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_FEEDBACK_LENGTH)),
  context: FeedbackContext,
  /** The phone's recent activity, when the person chose to include it. */
  activity: Schema.optionalKey(
    Schema.Array(ActivityEntry).check(Schema.isMaxLength(MAX_ACTIVITY_ENTRIES)),
  ),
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
