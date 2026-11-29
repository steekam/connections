import { logEvent } from './log'

export type NoticeKind = 'account-created' | 'device-added' | 'device-removed' | 'keys-replaced'

/**
 * Security notices (brief 28). No mail provider is set up yet, so this only records that a
 * notice was due; WP-18 sends it to `account_emails`.
 */
export const notify = (_accountId: string, kind: NoticeKind) =>
  logEvent({ event: 'notice', errorCode: kind })
