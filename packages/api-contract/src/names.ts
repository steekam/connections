// Plain names with no imports: the app's first load takes them from here without the schemas.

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

export const feedbackKinds = ['problem', 'idea', 'question'] as const
export const MAX_FEEDBACK_LENGTH = 4000
export type FeedbackKind = (typeof feedbackKinds)[number]
