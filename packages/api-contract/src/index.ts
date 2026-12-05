export * from './api'
export * from './errors'
export * from './middleware'
export {
  apiErrorCodes,
  errorTypes,
  feedbackKinds,
  MAX_FEEDBACK_LENGTH,
  recoveryShapes,
  recoverySteps,
  wayKinds,
  screenTemplates,
  syncFailureKinds,
  timingNames,
  type ErrorType,
  type TimingName,
  type RecoveryShape,
  type RecoveryStep,
  type WayKind,
  type FeedbackKind,
  type ScreenTemplate,
  type SyncFailureKind,
} from './names'
export * from './padme'
export * from './schemas'
export * from './telemetry'

/** WebSocket endpoint for tree sync (WP-09). Not part of `Api` because it upgrades the connection. */
export const syncPath = (treeId: string): string => `/sync/${treeId}`
