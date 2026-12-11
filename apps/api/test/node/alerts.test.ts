import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { alertConfig } from '../../src/alerts/config'
import {
  alertEmail,
  digestEmail,
  dueAlerts,
  evaluateIncidents,
  evaluateUsage,
  type EventRow,
} from '../../src/alerts/evaluate'

const row = (overrides: Partial<EventRow>): EventRow => ({
  name: 'api',
  kind: 'span',
  route: '/api/vault',
  detail: 'ok',
  origin: 'api',
  status: 200,
  n: 1,
  ...overrides,
})
const api = (status: number, n: number, route = '/api/trees'): EventRow =>
  row({ status, n, route, detail: status >= 500 ? 'error' : 'ok' })
const upload = (outcome: 'ok' | 'fail', n: number): EventRow =>
  row({
    name: 'first_upload',
    kind: 'timing',
    origin: 'phone',
    detail: outcome,
    route: '',
    status: 0,
    n,
  })
const none = { errors: [], rollback: [], uploads: [] }

test('a 5xx rate above 2% fires, and exactly 2% does not', () => {
  const over = evaluateIncidents({ ...none, errors: [api(200, 95), api(500, 5)] }, alertConfig)
  expect(over.map((a) => a.kind)).toEqual(['server_errors'])
  const at = evaluateIncidents({ ...none, errors: [api(200, 98), api(503, 2)] }, alertConfig)
  expect(at).toEqual([])
})

test('too few requests cannot trip the 5xx alert', () => {
  expect(evaluateIncidents({ ...none, errors: [api(500, 3), api(200, 2)] }, alertConfig)).toEqual(
    [],
  )
})

test('only api spans count as requests, and 4xx are not errors', () => {
  const rows = [api(200, 90), api(404, 10), row({ name: 'treesync.flush', status: 500, n: 99 })]
  expect(evaluateIncidents({ ...none, errors: rows }, alertConfig)).toEqual([])
})

test('one refused vault rollback fires', () => {
  const rollback = [row({ name: 'vault_rollback_refused', kind: 'event', origin: 'phone', n: 1 })]
  const [alert] = evaluateIncidents({ ...none, rollback }, alertConfig)
  expect(alert?.kind).toBe('vault_rollback_refused')
  expect(evaluateIncidents(none, alertConfig)).toEqual([])
})

test('first uploads fail above 10% once there are enough of them', () => {
  expect(
    evaluateIncidents({ ...none, uploads: [upload('ok', 8), upload('fail', 2)] }, alertConfig).map(
      (a) => a.kind,
    ),
  ).toEqual(['first_upload_failures'])
  expect(
    evaluateIncidents({ ...none, uploads: [upload('ok', 9), upload('fail', 1)] }, alertConfig),
  ).toEqual([])
  expect(evaluateIncidents({ ...none, uploads: [upload('fail', 2)] }, alertConfig)).toEqual([])
})

test('usage alerts start at the warning level, and an unreadable number is skipped', () => {
  expect(evaluateUsage({ doRowsWritten: 59_999 }, alertConfig)).toEqual([])
  const [alert] = evaluateUsage({ doRowsWritten: 60_000 }, alertConfig)
  expect(alert?.kind).toBe('usage_doRowsWritten')
  expect(alert?.detail).toContain('60,000 of 100,000')
  expect(evaluateUsage({}, alertConfig)).toEqual([])
  expect(
    evaluateUsage({ d1RowsRead: 3_000_000, workerRequests: 70_000 }, alertConfig),
  ).toHaveLength(2)
})

test('Analytics Engine writes alert below, at and above the warning level, with their own cooldown', () => {
  expect(evaluateUsage({ aeWrites: 59_999 }, alertConfig)).toEqual([])
  const [atWarn] = evaluateUsage({ aeWrites: 60_000 }, alertConfig)
  expect(atWarn?.kind).toBe('usage_aeWrites')
  expect(atWarn?.detail).toContain('60,000 of 100,000')
  const [over] = evaluateUsage({ aeWrites: 100_000 }, alertConfig)
  expect(over?.detail).toContain('100,000 of 100,000')
  const now = 10_000_000_000
  const minutes = (m: number) => m * 60_000
  expect(dueAlerts([over!], { usage_aeWrites: now - minutes(59) }, now, alertConfig)).toEqual([])
  expect(dueAlerts([over!], { usage_aeWrites: now - minutes(6 * 60) }, now, alertConfig)).toEqual([
    over,
  ])
})

test('an alert is sent again only after its cooldown', () => {
  const [alert] = evaluateUsage({ doRowsWritten: 70_000 }, alertConfig)
  const now = 10_000_000_000
  const minutes = (m: number) => m * 60_000
  expect(dueAlerts([alert!], {}, now, alertConfig)).toEqual([alert])
  expect(dueAlerts([alert!], { usage_doRowsWritten: now - minutes(60) }, now, alertConfig)).toEqual(
    [],
  )
  expect(
    dueAlerts([alert!], { usage_doRowsWritten: now - minutes(6 * 60) }, now, alertConfig),
  ).toEqual([alert])
  const incident = evaluateIncidents({ ...none, errors: [api(500, 50), api(200, 50)] }, alertConfig)
  expect(dueAlerts(incident, { server_errors: now - minutes(59) }, now, alertConfig)).toEqual([])
  expect(dueAlerts(incident, { server_errors: now - minutes(60) }, now, alertConfig)).toEqual(
    incident,
  )
  // Another kind's recent email does not hold this one back.
  expect(dueAlerts(incident, { usage_doRowsWritten: now }, now, alertConfig)).toEqual(incident)
})

test('the alert email names each kind and carries only counts', () => {
  const alerts = evaluateIncidents({ ...none, errors: [api(500, 50), api(200, 50)] }, alertConfig)
  const mail = alertEmail(alerts, Date.UTC(2026, 11, 6, 8, 30))
  expect(mail.subject).toBe('Tawi alert: Server errors are high')
  expect(mail.text).toContain('50 of 100 requests failed with a 5xx (50.0%)')
  expect(mail.text).toContain('server_errors')
  expect(mail.text).toContain('2026-12-06T08:30Z')
})

test('the digest summarises the day and says what it could not read', () => {
  const rows = [
    api(200, 900),
    api(500, 10),
    api(429, 4),
    api(201, 3, '/api/accounts'),
    api(409, 2, '/api/vault'),
    upload('ok', 6),
    upload('fail', 1),
    row({ name: 'sync_failure', kind: 'event', origin: 'phone', detail: 'network', n: 5 }),
    row({ name: 'sync_refused', kind: 'event', origin: 'treesync', detail: 'refused', n: 2 }),
    row({ name: 'module_load_failed', kind: 'event', origin: 'phone', n: 1 }),
    row({ name: 'sw_update', kind: 'event', origin: 'phone', detail: 'offered', n: 4 }),
  ]
  const mail = digestEmail(
    { rows, usage: { doRowsWritten: 61_000 }, feedback: 2, unreadable: ['Workers requests'] },
    alertConfig,
    Date.UTC(2026, 11, 6, 7),
  )
  expect(mail.subject).toBe('Tawi daily digest (2 over a threshold)')
  for (const line of [
    'Total: 919',
    '5xx: 10 (1.1%)',
    'Rate limited (429): 4',
    'Sign-ups: 3',
    'Feedback messages: 2',
    'Attempts: 7, failed: 1 (14.3%)',
    'network 5',
    'Messages the sync object refused: 2',
    'Vault write conflicts (409): 2',
    'Screens that failed to load: 1',
    'offered / applied / failed: 4 / 0 / 0',
    'Durable Object rows written: 61,000 of 100,000 (61.0%)',
    'D1 rows read: not readable',
    'Could not read: Workers requests',
  ]) {
    expect(mail.text).toContain(line)
  }
})

test('the production cron triggers are the ones config.ts names', () => {
  const text = readFileSync(join(import.meta.dirname, '../../wrangler.jsonc'), 'utf8')
  const config = JSON.parse(text.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1')) as {
    env: { production: { triggers: { crons: string[] } } }
  }
  expect(config.env.production.triggers.crons).toEqual([
    alertConfig.checkCron,
    alertConfig.digestCron,
  ])
})
