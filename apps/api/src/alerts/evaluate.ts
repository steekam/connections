/**
 * Pure alert logic: rows in, alerts and email text out. Nothing here reads the network, the clock
 * or the database, so the thresholds are tested without a Worker. Rows hold counts, never an id or
 * free text, and so do the emails.
 */
import type { AlertConfig, UsageKey } from './config'

/** One group of Analytics Engine points (`sources.ts` selects these columns). */
export interface EventRow {
  readonly name: string
  readonly kind: string
  readonly detail: string
  readonly origin: string
  readonly status: number
  /** Points in the group, with sampling already applied. */
  readonly n: number
}

/** Today's use of the free plan (UTC day). A field is absent when it could not be read. */
export type Usage = Partial<Record<UsageKey, number>>

export type AlertKind =
  | 'server_errors'
  | 'vault_rollback_refused'
  | 'first_upload_failures'
  | `usage_${UsageKey}`

export interface Alert {
  readonly kind: AlertKind
  readonly title: string
  readonly detail: string
}

const sum = (rows: readonly EventRow[], keep: (row: EventRow) => boolean): number =>
  rows.reduce((total, row) => (keep(row) ? total + row.n : total), 0)

const isApi = (row: EventRow): boolean =>
  row.name === 'api' && row.kind === 'span' && row.origin === 'api'

const percent = (part: number, whole: number): string =>
  whole === 0 ? '0%' : `${((part / whole) * 100).toFixed(1)}%`

export const serverErrorStats = (rows: readonly EventRow[]) => {
  const total = sum(rows, isApi)
  const failed = sum(rows, (row) => isApi(row) && row.status >= 500)
  return { total, failed, rate: total === 0 ? 0 : failed / total }
}

export const firstUploadStats = (rows: readonly EventRow[]) => {
  const first = (row: EventRow) => row.name === 'first_upload' && row.kind === 'timing'
  const failed = sum(rows, (row) => first(row) && row.detail === 'fail')
  const total = sum(rows, first)
  return { total, failed, rate: total === 0 ? 0 : failed / total }
}

export const rollbackCount = (rows: readonly EventRow[]): number =>
  sum(rows, (row) => row.name === 'vault_rollback_refused')

/** The rows of each window the immediate check read. */
export interface IncidentWindows {
  readonly errors: readonly EventRow[]
  readonly rollback: readonly EventRow[]
  readonly uploads: readonly EventRow[]
}

export const evaluateIncidents = (windows: IncidentWindows, config: AlertConfig): Alert[] => {
  const alerts: Alert[] = []

  const errors = serverErrorStats(windows.errors)
  if (
    errors.total >= config.serverErrors.minRequests &&
    errors.rate > config.serverErrors.maxRate
  ) {
    alerts.push({
      kind: 'server_errors',
      title: 'Server errors are high',
      detail: `${errors.failed} of ${errors.total} requests failed with a 5xx (${percent(errors.failed, errors.total)}) in the last ${config.serverErrors.windowMinutes} minutes. Limit: ${config.serverErrors.maxRate * 100}%.`,
    })
  }

  const rollbacks = rollbackCount(windows.rollback)
  if (rollbacks > config.vaultRollback.maxCount) {
    alerts.push({
      kind: 'vault_rollback_refused',
      title: 'A phone refused an older vault',
      detail: `${rollbacks} refusal${rollbacks === 1 ? '' : 's'} in the last ${config.vaultRollback.windowMinutes} minutes. The server showed an older vault than the phone had already seen.`,
    })
  }

  const uploads = firstUploadStats(windows.uploads)
  if (
    uploads.total >= config.firstUpload.minAttempts &&
    uploads.rate > config.firstUpload.maxFailRate
  ) {
    alerts.push({
      kind: 'first_upload_failures',
      title: 'First uploads are failing',
      detail: `${uploads.failed} of ${uploads.total} first uploads failed (${percent(uploads.failed, uploads.total)}) in the last ${config.firstUpload.windowMinutes / 60} hours, from phones that send reports. Limit: ${config.firstUpload.maxFailRate * 100}%.`,
    })
  }

  return alerts
}

const usageKeys = (config: AlertConfig): UsageKey[] => Object.keys(config.usage) as UsageKey[]

export const evaluateUsage = (usage: Usage, config: AlertConfig): Alert[] =>
  usageKeys(config).flatMap((key): Alert[] => {
    const used = usage[key]
    const { label, limit, warnAt } = config.usage[key]
    if (used === undefined || used < warnAt) return []
    return [
      {
        kind: `usage_${key}`,
        title: `${label} are near the free-plan limit`,
        detail: `${used.toLocaleString('en-US')} of ${limit.toLocaleString('en-US')} today (${percent(used, limit)}). The alert starts at ${warnAt.toLocaleString('en-US')}. Writes fail until 00:00 UTC once the limit is hit.`,
      },
    ]
  })

const cooldownFor = (kind: AlertKind, config: AlertConfig): number => {
  const { cooldownMinutes } = config
  if (kind === 'first_upload_failures') return cooldownMinutes.firstUpload
  if (kind.startsWith('usage_')) return cooldownMinutes.usage
  return cooldownMinutes.incident
}

/** The alerts not sent within their cooldown. `lastSent` maps a kind to epoch milliseconds. */
export const dueAlerts = (
  alerts: readonly Alert[],
  lastSent: Readonly<Record<string, number>>,
  now: number,
  config: AlertConfig,
): Alert[] =>
  alerts.filter((alert) => {
    const sent = lastSent[alert.kind]
    return sent === undefined || now - sent >= cooldownFor(alert.kind, config) * 60_000
  })

export const alertEmail = (
  alerts: readonly Alert[],
  now: number,
): { subject: string; text: string } => ({
  subject:
    alerts.length === 1
      ? `Tawi alert: ${alerts[0]!.title}`
      : `Tawi alert: ${alerts.length} things need a look`,
  text: [
    ...alerts.flatMap((alert) => [
      alert.title,
      alert.detail,
      `What to do: see "${alert.kind}" in docs/delivery/playbooks.md.`,
      '',
    ]),
    `Checked ${new Date(now).toISOString().slice(0, 16)}Z. Each kind is sent at most once per cooldown.`,
  ].join('\n'),
})
