// Plain names: the app's first load takes them from here without the schemas. The only import is
// another names-only module.

/** State-changing requests must carry this header (brief 28). */
export const requestHeader = 'x-tawi-request'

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
  '/first-person',
  '/me',
  '/me/security',
  '/me/add-phone',
  '/me/devices',
  '/me/export',
  '/me/restore',
  '/me/text-size',
  '/me/removed',
  '/me/privacy',
  '/me/activity',
  '/me/ways',
  '/me/people',
  '/me/people/add',
  '/helping',
  '/helping/:requestId',
  '/h',
  '/f',
  '/recover/people',
  '/recover/people/waiting',
  '/feedback',
  '/family',
  '/family/list',
  '/family/list/:personId',
  '/family/tree',
  '/family/tree/:personId',
  '/family/add',
  '/family/add/new',
  '/family/check',
  '/family/share',
  '/family/access',
  '/family/suggestions',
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
  '/kit',
  'other',
] as const
export type ScreenTemplate = (typeof screenTemplates)[number]

export { errorTypes, timingNames, type ErrorType, type TimingName } from '@tawi/telemetry/names'

/** What a refused or failed call to the server is recorded as. */
export const apiErrorCodes = [
  'BadRequest',
  'Unauthorized',
  'Forbidden',
  'NotFound',
  'Conflict',
  'PayloadTooLarge',
  'PhotoSpaceFull',
  'TooManyUploadsToday',
  'RateLimited',
  'NotImplemented',
  'HttpClientError',
] as const

export const syncFailureKinds = ['network', 'refused', 'conflict', 'storage', 'unknown'] as const
export type SyncFailureKind = (typeof syncFailureKinds)[number]

export const feedbackKinds = ['problem', 'idea', 'question'] as const
export const MAX_FEEDBACK_LENGTH = 4000
export type FeedbackKind = (typeof feedbackKinds)[number]

/** The ways back into an account, as the Ways back in screen lists them. */
export const wayKinds = [
  'recovery-page',
  'second-phone',
  'backup-file',
  'locked-copy',
  'people-i-trust',
  'lock',
] as const
export type WayKind = (typeof wayKinds)[number]

/** Steps of trusted-person recovery that are counted. No ids, no content. */
export const recoverySteps = [
  'helpers-set',
  'helper-accepted',
  'helper-removed',
  'requested',
  'approved',
  'cancelled',
  'completed',
] as const
export type RecoveryStep = (typeof recoverySteps)[number]

/** The shapes a set of trusted people can have, written as words. */
export const recoveryShapes = [
  'two-of-three',
  'two-of-four',
  'three-of-four',
  'two-of-five',
  'three-of-five',
] as const
export type RecoveryShape = (typeof recoveryShapes)[number]
