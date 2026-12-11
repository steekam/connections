/**
 * Reads the numbers the alerts need from Cloudflare, with one read-only API token
 * (`CF_API_TOKEN`, permission "Account Analytics: Read"):
 * - Analytics Engine SQL API: the points the Worker and phones wrote (`@tawi/telemetry`).
 * - GraphQL Analytics API: today's Workers requests, D1 rows and Durable Object rows.
 * - Data points written today are counted in our own dataset through the SQL API, because the
 *   GraphQL API has no account-level dataset for Analytics Engine writes.
 * A source that fails returns `undefined`; the caller says so instead of reporting zero.
 */
import type { Env } from '../env'
import type { EventRow, Usage } from './evaluate'

const API = 'https://api.cloudflare.com/client/v4'

const eventNames = [
  'api',
  'first_upload',
  'sync_failure',
  'sync_refused',
  'vault_rollback_refused',
  'module_load_failed',
  'sw_update',
] as const

export interface Credentials {
  readonly token: string
  readonly accountId: string
  readonly dataset: string
}

/** Absent until the token, account and dataset are set (docs/delivery/playbooks.md). */
export const credentialsOf = (env: Env): Credentials | undefined =>
  env.CF_API_TOKEN && env.CF_ACCOUNT_ID && env.AE_DATASET
    ? { token: env.CF_API_TOKEN, accountId: env.CF_ACCOUNT_ID, dataset: env.AE_DATASET }
    : undefined

export interface Sources {
  /** Points grouped by name, kind, route, detail, origin and status over the last `minutes`. */
  readonly events: (minutes: number) => Promise<EventRow[] | undefined>
  /** Today's use of the free plan; each missing field could not be read. */
  readonly usage: () => Promise<Usage>
}

const eventsSql = (dataset: string, minutes: number): string => {
  if (!/^[A-Za-z0-9_]+$/.test(dataset) || !Number.isInteger(minutes) || minutes < 1) {
    throw new Error('invalid dataset or window')
  }
  const names = eventNames.map((name) => `'${name}'`).join(', ')
  return `SELECT blob1 AS name, blob6 AS kind, blob3 AS route, blob4 AS detail, blob12 AS origin, double2 AS status, SUM(_sample_interval) AS n
FROM ${dataset}
WHERE timestamp > NOW() - INTERVAL '${minutes}' MINUTE AND blob1 IN (${names})
GROUP BY name, kind, route, detail, origin, status`
}

export const writesTodaySql = (dataset: string): string => {
  if (!/^[A-Za-z0-9_]+$/.test(dataset)) throw new Error('invalid dataset')
  return `SELECT SUM(_sample_interval) AS n FROM ${dataset} WHERE timestamp >= toStartOfInterval(NOW(), INTERVAL '1' DAY)`
}

const asRow = (row: Record<string, unknown>): EventRow => ({
  name: String(row['name'] ?? ''),
  kind: String(row['kind'] ?? ''),
  route: String(row['route'] ?? ''),
  detail: String(row['detail'] ?? ''),
  origin: String(row['origin'] ?? ''),
  status: Number(row['status'] ?? 0),
  n: Number(row['n'] ?? 0),
})

const todayUtc = (now: number): { day: string; start: string; end: string } => {
  const iso = new Date(now).toISOString()
  return {
    day: iso.slice(0, 10),
    start: `${iso.slice(0, 10)}T00:00:00Z`,
    end: iso.slice(0, 19) + 'Z',
  }
}

export const cloudflareSources = (
  credentials: Credentials,
  now: () => number = Date.now,
  fetcher: typeof fetch = fetch,
): Sources => {
  const headers = { Authorization: `Bearer ${credentials.token}` }

  const events = async (minutes: number): Promise<EventRow[] | undefined> => {
    const response = await fetcher(
      `${API}/accounts/${credentials.accountId}/analytics_engine/sql`,
      { method: 'POST', headers, body: eventsSql(credentials.dataset, minutes) },
    ).catch(() => undefined)
    if (!response?.ok) return undefined
    const body = (await response.json().catch(() => undefined)) as
      | { data?: Record<string, unknown>[] }
      | undefined
    return body?.data?.map(asRow)
  }

  const group = async (
    dataset: string,
    filter: string,
    fields: string[],
  ): Promise<Record<string, number> | undefined> => {
    const { day, start, end } = todayUtc(now())
    const query = `query($accountTag: string!, $day: Date, $start: Time, $end: Time) {
      viewer { accounts(filter: { accountTag: $accountTag }) {
        ${dataset}(limit: 10000, filter: { ${filter} }) { sum { ${fields.join(' ')} } }
      } }
    }`
    const response = await fetcher(`${API}/graphql`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query,
        variables: { accountTag: credentials.accountId, day, start, end },
      }),
    }).catch(() => undefined)
    if (!response?.ok) return undefined
    const body = (await response.json().catch(() => undefined)) as
      | {
          errors?: unknown[] | null
          data?: { viewer?: { accounts?: Record<string, { sum?: Record<string, number> }[]>[] } }
        }
      | undefined
    if (body?.errors && body.errors.length > 0) return undefined
    const groups = body?.data?.viewer?.accounts?.[0]?.[dataset]
    if (!groups) return undefined
    return Object.fromEntries(
      fields.map((field) => [field, groups.reduce((total, g) => total + (g.sum?.[field] ?? 0), 0)]),
    )
  }

  const aeWrites = async (): Promise<number | undefined> => {
    const response = await fetcher(
      `${API}/accounts/${credentials.accountId}/analytics_engine/sql`,
      { method: 'POST', headers, body: writesTodaySql(credentials.dataset) },
    ).catch(() => undefined)
    if (!response?.ok) return undefined
    const body = (await response.json().catch(() => undefined)) as
      | { data?: Record<string, unknown>[] }
      | undefined
    const n = Number(body?.data?.[0]?.['n'] ?? 0)
    return Number.isFinite(n) ? n : undefined
  }

  const usage = async (): Promise<Usage> => {
    const [workers, d1, durable, writes] = await Promise.all([
      group('workersInvocationsAdaptive', 'datetime_geq: $start, datetime_leq: $end', ['requests']),
      group('d1AnalyticsAdaptiveGroups', 'date_geq: $day, date_leq: $day', [
        'rowsRead',
        'rowsWritten',
      ]),
      group('durableObjectsPeriodicGroups', 'date_geq: $day, date_leq: $day', ['rowsWritten']),
      aeWrites(),
    ])
    return {
      ...(workers ? { workerRequests: workers['requests']! } : {}),
      ...(d1 ? { d1RowsRead: d1['rowsRead']!, d1RowsWritten: d1['rowsWritten']! } : {}),
      ...(durable ? { doRowsWritten: durable['rowsWritten']! } : {}),
      ...(writes !== undefined ? { aeWrites: writes } : {}),
    }
  }

  return { events, usage }
}
