import { Effect } from 'effect'
import type { Env } from './env'
import { logEvent } from './log'

export type NoticeKind =
  | 'account-created'
  | 'device-added'
  | 'device-removed'
  | 'keys-replaced'
  | 'recovery-requested'
  | 'recovery-cancelled'
  | 'recovery-ready'

/**
 * Security notices (brief 28). No mail provider is set up yet, so this only records that a
 * notice was due; WP-18 sends it to `account_emails`.
 */
export const notify = (_accountId: string, kind: NoticeKind) =>
  logEvent({ event: 'notice', errorCode: kind })

const NOTICE_TEXT: Partial<Record<NoticeKind, { subject: string; text: string }>> = {
  'recovery-requested': {
    subject: 'Someone asked to get into your Tawi account',
    text: 'Someone asked the people you trust to help them into your Tawi account. If this was you, you can wait or tell your phone it was you. If it was not, open Tawi on any of your phones and tap "Stop this". Nothing is opened until the waiting time is over.',
  },
  'recovery-cancelled': {
    subject: 'A request to get into your Tawi account was stopped',
    text: 'A request to get into your Tawi account was stopped. Nothing was opened.',
  },
}

/**
 * Also sends the notice by email when a mail binding and the account's address exist. The family
 * is never in the message. A send that fails is only logged: the other phones still show it.
 */
export const notifyByEmail = (env: Env, accountId: string, kind: NoticeKind) =>
  Effect.gen(function* () {
    yield* notify(accountId, kind)
    const text = NOTICE_TEXT[kind]
    if (!text || !env.SUPPORT_MAIL) return
    const row = yield* Effect.promise(() =>
      env.DB.prepare('SELECT email FROM account_emails WHERE account_id = ?')
        .bind(accountId)
        .first<{ email: string }>(),
    )
    if (!row) return
    const sent = yield* Effect.promise(() =>
      env
        .SUPPORT_MAIL!.send({
          from: { email: 'support@tawi.steekam.me', name: 'Tawi' },
          to: row.email,
          subject: text.subject,
          text: text.text,
        })
        .then(
          () => true,
          () => false,
        ),
    )
    if (!sent) yield* logEvent({ event: 'notice', errorCode: 'email-not-sent' })
  })
