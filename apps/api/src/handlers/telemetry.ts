// Telemetry, error reports and feedback (brief 39). Neither stores a client address or any id.
import {
  Api,
  RateLimited,
  TelemetryItem,
  type Feedback,
  type TelemetryEvent,
} from '@tawi/api-contract'
import type { Telemetry as Core, TraceContext } from '@tawi/telemetry'
import { Effect, Layer, Result, Schema } from 'effect'
import { HttpServerRequest } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { WorkerEnv, type Env } from '../env'
import { logEvent } from '../log'
import { parseTraceparent } from '@tawi/telemetry/trace'
import { Telemetry, traceOf } from '../telemetry'

export const SUPPORT_SENDER = 'support@tawi.steekam.me'

/**
 * A phone's event, written through the same core as the server's own, so both land in one dataset
 * with the same columns (`@tawi/telemetry/sinks/analytics-engine`). The phone's release and the
 * trace of its `traceparent` header go on the record. Durations arrive as bucket bounds already.
 */
export const record = (core: Core, e: TelemetryEvent, trace: TraceContext | undefined): void => {
  const t = (trace ? core.forTrace(trace) : core).withRelease(
    'release' in e && e.release !== undefined ? e.release : core.release,
  )
  switch (e.event) {
    case 'screen':
      return t.event('screen', { screen: e.screen, origin: 'phone' })
    case 'signup_done':
      return t.event('signup_done', { lock: e.lock, origin: 'phone' })
    case 'sync_failure':
      return t.event('sync_failure', { kind: e.kind, origin: 'phone' })
    case 'error_code':
      return t.event('error_code', { code: e.code, origin: 'phone' })
    case 'way_set_up':
      return t.event('way_set_up', { kind: e.kind, origin: 'phone' })
    case 'recovery_step':
      return t.event('recovery_step', {
        step: e.step,
        ...(e.kind ? { kind: e.kind } : {}),
        origin: 'phone',
      })
    case 'module_load_failed':
      return t.event('module_load_failed', {
        screen: e.screen,
        attempt: e.attempt,
        origin: 'phone',
      })
    case 'sw_update':
      return t.event('sw_update', { update: e.update, origin: 'phone' })
    case 'vault_rollback_refused':
      return t.event('vault_rollback_refused', { origin: 'phone' })
    case 'timing':
      return t.bucketedTiming(e.name, e.ms, {
        origin: 'phone',
        ...(e.outcome ? { outcome: e.outcome } : {}),
      })
    case 'error':
      return t.report({
        errorType: e.type,
        frames: e.frames,
        ...(e.fingerprint ? { fingerprint: e.fingerprint } : {}),
        ...(e.breadcrumbs ? { breadcrumbs: e.breadcrumbs } : {}),
        attrs: { screen: e.screen, origin: 'phone' },
      })
  }
}

const emailText = (id: number, { kind, rating, message, context, activity }: Feedback): string =>
  [
    message,
    '',
    '---',
    `Feedback #${id}: ${kind}`,
    `Rating: ${rating ?? 'none'}`,
    ...Object.entries(context).map(
      ([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : String(value)}`,
    ),
    ...(activity === undefined
      ? []
      : [
          '',
          `Recent activity (${activity.length} events, trace ids included):`,
          ...activity.map(activityLine),
        ]),
  ].join('\n')

/** One line per entry: minute, kind, name, bucket, outcome and trace id. All allow-listed. */
const activityLine = (entry: NonNullable<Feedback['activity']>[number]): string =>
  [
    new Date(entry.at).toISOString().slice(11, 16),
    entry.kind,
    entry.name,
    ...Object.entries(entry.attrs).map(([key, value]) => `${key}=${String(value)}`),
    entry.duration ?? '',
    entry.outcome ?? '',
    entry.fingerprint ?? '',
    entry.trace ? `trace=${entry.trace}` : '',
  ]
    .filter((part) => part !== '')
    .join(' ')

/** Stores first. Returns false when the copy by email could not be sent. */
const deliver = async (env: Env, feedback: Feedback): Promise<boolean> => {
  const row = await env.DB.prepare(
    'INSERT INTO feedback (created_at, kind, rating, message, context, activity) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
  )
    .bind(
      Date.now(),
      feedback.kind,
      feedback.rating ?? null,
      feedback.message,
      JSON.stringify(feedback.context),
      feedback.activity === undefined ? null : JSON.stringify(feedback.activity),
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
    const { core } = yield* Telemetry
    // The address only keys the limit. It is never stored or logged.
    const limited = Effect.fnUntraced(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest
      const key = request.headers['cf-connecting-ip'] ?? 'unknown'
      const { success } = yield* Effect.promise(() => env.TELEMETRY_LIMIT.limit({ key }))
      return { request, success }
    })
    const decodeItem = Schema.decodeUnknownResult(TelemetryItem)
    return handlers
      .handle('report', ({ payload }) =>
        Effect.gen(function* () {
          const { request, success } = yield* limited()
          if (!success) return yield* new RateLimited()
          record(core, payload, traceOf(request.headers))
        }),
      )
      .handle('reportBatch', ({ payload }) =>
        Effect.gen(function* () {
          const { success } = yield* limited()
          if (!success) return yield* new RateLimited()
          let accepted = 0
          for (const item of payload.events) {
            const decoded = decodeItem(item, { onExcessProperty: 'error' })
            if (Result.isFailure(decoded)) continue
            record(core, decoded.success, parseTraceparent(decoded.success.traceparent))
            accepted++
          }
          const rejected = payload.events.length - accepted
          if (rejected > 0) return { accepted, rejected }
        }),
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
