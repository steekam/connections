/** Plain names with no imports, shared by the app, the API contract and the Worker. */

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

/** Actions that get their own trace id on the phone. */
export const actionNames = ['upload', 'unlock', 'sync', 'sign-in', 'sign-up', 'open-tree'] as const
export type ActionName = (typeof actionNames)[number]

/** Phone timings. Each is sent as a bucket, never as an exact value. */
export const timingNames = [
  'boot',
  'start_to_interactive',
  'signup',
  'unlock',
  'first_upload',
  'saved_everywhere',
  'sync_round_trip',
  'open_tree',
] as const
export type TimingName = (typeof timingNames)[number]

/** What happened to a waiting app update (sent as `update` on the `sw_update` event). */
export const swUpdateStages = ['offered', 'applied', 'failed'] as const
export type SwUpdateStage = (typeof swUpdateStages)[number]

export const breadcrumbKinds = ['screen', 'action'] as const
export type BreadcrumbKind = (typeof breadcrumbKinds)[number]

export const outcomes = [
  'ok',
  'fail',
  'error',
  'refused',
  'conflict',
  'timeout',
  'cancelled',
  'rate_limited',
] as const
export type Outcome = (typeof outcomes)[number]

export const sinkNames = [
  'noop',
  'console',
  'analytics-engine',
  'beacon',
  'otlp-http',
  'sentry',
] as const
export type SinkName = (typeof sinkNames)[number]
