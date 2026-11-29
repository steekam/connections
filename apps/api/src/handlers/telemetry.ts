// Telemetry, error reports and feedback (brief 39). Neither stores a client address or any id.
import { Api, RateLimited, type Feedback, type TelemetryEvent } from '@tawi/api-contract'
import { Effect, Layer } from 'effect'
import { HttpServerRequest } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { WorkerEnv, type Env } from '../env'
import { logEvent } from '../log'

export const SUPPORT_SENDER = 'support@tawi.steekam.me'

/**
 * Fixed columns, so queries can name them: blob1 event, blob2 app version, blob3 screen,
 * blob4 kind, type, code, lock or timing name, blob5 code locations; double1 milliseconds.
 */
export const dataPoint = (e: TelemetryEvent): AnalyticsEngineDataPoint => {
  const detail =
    e.event === 'signup_done'
      ? e.lock
      : e.event === 'sync_failure'
        ? e.kind
        : e.event === 'error'
          ? e.type
          : e.event === 'error_code'
            ? e.code
            : e.event === 'timing'
              ? e.name
              : ''
  return {
    indexes: [e.event],
    blobs: [
      e.event,
      e.appVersion,
      'screen' in e ? e.screen : '',
      detail,
      e.event === 'error' ? e.frames.join(' ') : '',
    ],
    doubles: [e.event === 'timing' ? e.ms : 0],
  }
}

const emailText = (id: number, { kind, rating, message, context }: Feedback): string =>
  [
    message,
    '',
    '---',
    `Feedback #${id}: ${kind}`,
    `Rating: ${rating ?? 'none'}`,
    ...Object.entries(context).map(
      ([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : String(value)}`,
    ),
  ].join('\n')

/** Stores first. Returns false when the copy by email could not be sent. */
const deliver = async (env: Env, feedback: Feedback): Promise<boolean> => {
  const row = await env.DB.prepare(
    'INSERT INTO feedback (created_at, kind, rating, message, context) VALUES (?, ?, ?, ?, ?) RETURNING id',
  )
    .bind(
      Date.now(),
      feedback.kind,
      feedback.rating ?? null,
      feedback.message,
      JSON.stringify(feedback.context),
    )
    .first<{ id: number }>()
  if (!env.SUPPORT_MAIL || !env.SUPPORT_EMAIL) return false
  try {
    await env.SUPPORT_MAIL.send({
      from: { email: SUPPORT_SENDER, name: 'Tawi support' },
      to: env.SUPPORT_EMAIL,
      subject: `Tawi feedback: ${feedback.kind} (#${row!.id})`,
      text: emailText(row!.id, feedback),
    })
  } catch {
    return false
  }
  await env.DB.prepare('UPDATE feedback SET emailed_at = ? WHERE id = ?')
    .bind(Date.now(), row!.id)
    .run()
  return true
}

export const TelemetryHandlers = HttpApiBuilder.group(
  Api,
  'telemetry',
  Effect.fnUntraced(function* (handlers) {
    const env = yield* WorkerEnv
    return handlers.handle('report', ({ payload }) =>
      Effect.sync(() => env.EVENTS.writeDataPoint(dataPoint(payload))),
    )
  }),
)

export const FeedbackHandlers = HttpApiBuilder.group(
  Api,
  'feedback',
  Effect.fnUntraced(function* (handlers) {
    const env = yield* WorkerEnv
    return handlers.handle('send', ({ payload }) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        // The address only keys the limit. It is never stored or logged.
        const key = request.headers['cf-connecting-ip'] ?? 'unknown'
        const { success } = yield* Effect.promise(() => env.FEEDBACK_LIMIT.limit({ key }))
        if (!success) return yield* new RateLimited()
        const emailed = yield* Effect.promise(() => deliver(env, payload))
        if (!emailed) yield* logEvent({ event: 'feedback', errorCode: 'email-not-sent' })
      }),
    )
  }),
)

export const SupportHandlers = Layer.mergeAll(TelemetryHandlers, FeedbackHandlers)
