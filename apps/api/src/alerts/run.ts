/**
 * The two scheduled jobs. `checkNow` reads the last hour or so, emails what crossed a threshold
 * and was not already sent within its cooldown. `sendDigest` emails the daily summary. Both stay
 * silent (one log line) until the API token is set, so deploying before that step is safe.
 */
import { SUPPORT_SENDER } from '../handlers/telemetry'
import type { Env } from '../env'
import { writeLogLine } from '../log'
import { alertConfig, type AlertConfig } from './config'
import {
  alertEmail,
  digestEmail,
  dueAlerts,
  evaluateIncidents,
  evaluateUsage,
  usageKeys,
  type Alert,
} from './evaluate'
import { cloudflareSources, credentialsOf, type Sources } from './sources'

const log = (fields: { reason: string; errorCode?: string }): void =>
  writeLogLine('Info', { event: 'alerts', ...fields })

const send = async (env: Env, mail: { subject: string; text: string }): Promise<boolean> => {
  if (!env.SUPPORT_MAIL || !env.SUPPORT_EMAIL) return false
  try {
    await env.SUPPORT_MAIL.send({
      from: { email: SUPPORT_SENDER, name: 'Tawi alerts' },
      to: env.SUPPORT_EMAIL,
      ...mail,
    })
    return true
  } catch {
    return false
  }
}

const sourcesOf = (env: Env): Sources | undefined => {
  const credentials = credentialsOf(env)
  return credentials ? cloudflareSources(credentials) : undefined
}

const lastSent = async (env: Env): Promise<Record<string, number>> => {
  const { results } = await env.DB.prepare('SELECT kind, sent_at FROM alert_state').all<{
    kind: string
    sent_at: number
  }>()
  return Object.fromEntries(results.map((row) => [row.kind, row.sent_at]))
}

const markSent = async (env: Env, alerts: readonly Alert[], now: number): Promise<void> => {
  await env.DB.batch(
    alerts.map((alert) =>
      env.DB.prepare(
        'INSERT INTO alert_state (kind, sent_at) VALUES (?, ?) ON CONFLICT (kind) DO UPDATE SET sent_at = excluded.sent_at',
      ).bind(alert.kind, now),
    ),
  )
}

export interface RunDeps {
  readonly sources?: Sources | undefined
  readonly now?: number
  readonly config?: AlertConfig
}

/** The alerts that fired this time and the ones that were emailed. */
export const checkNow = async (
  env: Env,
  { sources = sourcesOf(env), now = Date.now(), config = alertConfig }: RunDeps = {},
): Promise<{ fired: Alert[]; sent: Alert[] }> => {
  if (!sources) {
    log({ reason: 'not-configured' })
    return { fired: [], sent: [] }
  }
  const [errors, rollback, uploads, usage] = await Promise.all([
    sources.events(config.serverErrors.windowMinutes),
    sources.events(config.vaultRollback.windowMinutes),
    sources.events(config.firstUpload.windowMinutes),
    sources.usage(),
  ])
  const unreadable = [
    errors ? [] : ['requests'],
    rollback ? [] : ['vault'],
    uploads ? [] : ['uploads'],
  ].flat()
  if (unreadable.length > 0) log({ reason: 'unreadable', errorCode: unreadable.join('-') })

  const fired = [
    ...evaluateIncidents(
      { errors: errors ?? [], rollback: rollback ?? [], uploads: uploads ?? [] },
      config,
    ),
    ...evaluateUsage(usage, config),
  ]
  const due = dueAlerts(fired, await lastSent(env), now, config)
  if (due.length === 0) return { fired, sent: [] }

  if (!(await send(env, alertEmail(due, now)))) {
    log({ reason: 'email-not-sent' })
    return { fired, sent: [] }
  }
  await markSent(env, due, now)
  return { fired, sent: due }
}

export const sendDigest = async (
  env: Env,
  { sources = sourcesOf(env), now = Date.now(), config = alertConfig }: RunDeps = {},
): Promise<boolean> => {
  if (!sources) {
    log({ reason: 'not-configured' })
    return false
  }
  const [rows, usage, feedback] = await Promise.all([
    sources.events(24 * 60),
    sources.usage(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM feedback WHERE created_at > ?')
      .bind(now - 24 * 3_600_000)
      .first<{ n: number }>()
      .catch(() => null),
  ])
  const unreadable = [
    ...(rows ? [] : ['event counts']),
    ...usageKeys(config).filter((key) => usage[key] === undefined),
  ]
  const mail = digestEmail(
    { rows: rows ?? [], usage, feedback: feedback?.n, unreadable },
    config,
    now,
  )
  const sent = await send(env, mail)
  if (!sent) log({ reason: 'email-not-sent' })
  return sent
}

export const scheduled = async (controller: ScheduledController, env: Env): Promise<void> => {
  if (controller.cron === alertConfig.digestCron) await sendDigest(env)
  else await checkNow(env)
}
