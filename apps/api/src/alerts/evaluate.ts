/**
 * Pure alert logic: rows in, alerts and email text out. Nothing here reads the network, the clock
 * or the database, so the thresholds are tested without a Worker. Rows hold counts and route
 * templates only, never an id or free text, and so do the emails.
 */
import type { AlertConfig, UsageKey } from './config'

/** One group of Analytics Engine points (`sources.ts` selects these columns). */
export interface EventRow {
  readonly name: string
  readonly kind: string
  readonly route: string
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

const trimSlash = (route: string): string => (route.length > 1 ? route.replace(/\/$/, '') : route)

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

export const usageKeys = (config: AlertConfig): UsageKey[] =>
  Object.keys(config.usage) as UsageKey[]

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

// --- Daily digest ----------------------------------------------------------------------------------

export interface DigestInput {
  /** The last 24 hours of grouped points. */
  readonly rows: readonly EventRow[]
  readonly usage: Usage
  /** Feedback messages in the last 24 hours, or undefined when the count could not be read. */
  readonly feedback: number | undefined
  /** Names of sources that could not be read, so a blank is not mistaken for zero. */
  readonly unreadable: readonly string[]
}

const count = (rows: readonly EventRow[], name: string, detail?: string): number =>
  sum(rows, (row) => row.name === name && (detail === undefined || row.detail === detail))

export const digestEmail = (
  input: DigestInput,
  config: AlertConfig,
  now: number,
): { subject: string; text: string } => {
  const { rows, usage } = input
  const errors = serverErrorStats(rows)
  const uploads = firstUploadStats(rows)
  const api = rows.filter(isApi)
  const signUps = sum(
    api,
    (row) => trimSlash(row.route) === '/api/accounts' && row.status >= 200 && row.status < 300,
  )
  const vault = (keep: (row: EventRow) => boolean) =>
    sum(api, (row) => trimSlash(row.route) === '/api/vault' && keep(row))
  const syncFailures = (kind: string) => count(rows, 'sync_failure', kind)
  const n = (value: number) => value.toLocaleString('en-US')

  const alerts = [
    ...evaluateIncidents({ errors: rows, rollback: rows, uploads: rows }, config),
    ...evaluateUsage(usage, config),
  ]

  const usageLines = usageKeys(config).map((key) => {
    const { label, limit } = config.usage[key]
    const used = usage[key]
    return used === undefined
      ? `  ${label}: not readable`
      : `  ${label}: ${n(used)} of ${n(limit)} (${percent(used, limit)})`
  })

  const text = [
    `Tawi daily digest, ${new Date(now).toISOString().slice(0, 10)} (last 24 hours)`,
    '',
    ...(input.unreadable.length > 0
      ? [`Could not read: ${input.unreadable.join(', ')}. Missing numbers below are not zero.`, '']
      : []),
    alerts.length === 0
      ? 'Nothing is over a threshold.'
      : `Over a threshold in the last 24 hours: ${alerts.map((a) => a.title).join('; ')}.`,
    '',
    'Requests',
    `  Total: ${n(errors.total)}`,
    `  5xx: ${n(errors.failed)} (${percent(errors.failed, errors.total)})`,
    `  Rate limited (429): ${n(sum(api, (row) => row.status === 429))}`,
    '',
    'People',
    `  Sign-ups: ${n(signUps)}`,
    `  Feedback messages: ${input.feedback === undefined ? 'not readable' : n(input.feedback)}`,
    '',
    'First uploads (phones that send reports)',
    `  Attempts: ${n(uploads.total)}, failed: ${n(uploads.failed)} (${percent(uploads.failed, uploads.total)})`,
    '',
    'Sync and vault',
    `  Sync failures on phones: network ${n(syncFailures('network'))}, conflict ${n(syncFailures('conflict'))}, refused ${n(syncFailures('refused'))}, storage ${n(syncFailures('storage'))}, unknown ${n(syncFailures('unknown'))}`,
    `  Messages the sync object refused: ${n(count(rows, 'sync_refused'))}`,
    `  Vault write conflicts (409): ${n(vault((row) => row.status === 409))}`,
    `  Vault server errors (5xx): ${n(vault((row) => row.status >= 500))}`,
    `  Vault rollbacks refused by a phone: ${n(rollbackCount(rows))}`,
    '',
    'App',
    `  Screens that failed to load: ${n(count(rows, 'module_load_failed'))}`,
    `  Updates offered / applied / failed: ${n(count(rows, 'sw_update', 'offered'))} / ${n(count(rows, 'sw_update', 'applied'))} / ${n(count(rows, 'sw_update', 'failed'))}`,
    '',
    'Free plan today (UTC)',
    ...usageLines,
  ].join('\n')

  return {
    subject: `Tawi daily digest${alerts.length > 0 ? ` (${alerts.length} over a threshold)` : ''}`,
    text,
  }
}
