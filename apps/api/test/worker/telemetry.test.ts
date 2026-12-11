import { env, exports } from 'cloudflare:workers'
import { beforeEach, expect, test } from 'vitest'
import { makeApp } from '../../src/app'
import type { Env } from '../../src/env'
import { json, url } from './helpers'

let points: AnalyticsEngineDataPoint[] = []
beforeEach(async () => {
  points = []
  await env.DB.prepare('DELETE FROM feedback').run()
})

const app = (overrides: Partial<Env> = {}) =>
  makeApp({
    ...env,
    EVENTS: { writeDataPoint: (point) => void points.push(point!) },
    ...overrides,
  })

const post = (
  path: string,
  body: unknown,
  overrides?: Partial<Env>,
  ip = '198.51.100.1',
  headers: Record<string, string> = {},
) =>
  app(overrides).fetch(new Request(url(path), json(body, { 'cf-connecting-ip': ip, ...headers })))

/** The points a phone's events wrote (the server's own `api` points are checked in tracing.test.ts). */
const phonePoints = () => points.filter((p) => p.blobs?.[11] === 'phone')

const screen = { event: 'screen', appVersion: '0.1.0', screen: '/family/person/:personId' }
const error = {
  event: 'error',
  appVersion: '0.1.0',
  type: 'TypeError',
  frames: ['assets/index-Ab12.js:1:2034'],
  screen: '/',
}

test('an allow-listed event is written without anything about the sender', async () => {
  expect((await post('/api/telemetry', screen)).status).toBe(204)
  expect((await post('/api/telemetry', error)).status).toBe(204)
  expect(phonePoints().map((p) => p.blobs)).toEqual([
    ['screen', 'dev', '/family/person/:personId', '', '', 'event', '', '', '', '', '', 'phone'],
    [
      'error',
      'dev',
      '/',
      'TypeError',
      '',
      'error',
      '',
      '',
      '',
      expect.any(String),
      'assets/index-Ab12.js:1:2034',
      'phone',
    ],
  ])
  expect(JSON.stringify(points)).not.toContain('198.51.100.1')
})

test('the new client events are written with their screen, attempt or stage', async () => {
  const base = { appVersion: '0.1.0' }
  for (const body of [
    { ...base, event: 'module_load_failed', screen: '/family/tree', attempt: 2 },
    { ...base, event: 'sw_update', update: 'applied' },
    { ...base, event: 'vault_rollback_refused' },
  ]) {
    expect((await post('/api/telemetry', body)).status).toBe(204)
  }
  expect(phonePoints().map((p) => p.blobs?.slice(0, 6))).toEqual([
    ['module_load_failed', 'dev', '/family/tree', '', '', 'event'],
    ['sw_update', 'dev', '', 'applied', '', 'event'],
    ['vault_rollback_refused', 'dev', '', '', '', 'event'],
  ])
  for (const bad of [
    { ...base, event: 'sw_update', update: 'whatever' },
    { ...base, event: 'module_load_failed', screen: '/family/tree', attempt: 0 },
    { ...base, event: 'vault_rollback_refused', accountId: '01J000000000000000000000AB' },
  ]) {
    expect((await post('/api/telemetry', bad)).status).toBe(400)
  }
})

test.each([
  ['an unknown event', { event: 'tree_opened', appVersion: '1' }],
  ['an unknown field', { ...screen, accountId: '01J000000000000000000000AB' }],
  ['a message on an error', { ...error, message: 'Amina is undefined' }],
  ['a screen holding an id', { ...screen, screen: '/family/person/01J000000000000000000000AB' }],
  ['an unknown error type', { ...error, type: 'AminaError' }],
  ['a frame outside the bundle', { ...error, frames: ['https://example.org/Amina.js:1:1'] }],
  ['a field of another event', { ...screen, ms: 12 }],
  ['an exact duration', { event: 'timing', appVersion: '1', name: 'unlock', ms: 1234 }],
  ['an unknown timing name', { event: 'timing', appVersion: '1', name: 'amina', ms: 100 }],
  [
    'a breadcrumb holding an id',
    {
      ...error,
      breadcrumbs: [{ kind: 'screen', name: '/family/person/01J000000000000000000000AB' }],
    },
  ],
  [
    'a breadcrumb that is a sentence',
    { ...error, breadcrumbs: [{ kind: 'action', name: 'Amina moved' }] },
  ],
  [
    'eleven breadcrumbs',
    {
      ...error,
      breadcrumbs: Array.from({ length: 11 }, () => ({ kind: 'action', name: 'upload' })),
    },
  ],
])('refuses %s', async (_, body) => {
  expect((await post('/api/telemetry', body)).status).toBe(400)
  expect(phonePoints()).toEqual([])
})

test("a timing, a fingerprint, breadcrumbs and the phone's release and trace are kept", async () => {
  const trace = '4bf92f3577b34da6a3ce929d0e0e4736'
  const traceparent = `00-${trace}-00f067aa0ba902b7-01`
  const timing = {
    event: 'timing',
    appVersion: '0.1.0',
    release: 'abc12345',
    name: 'unlock',
    ms: 2500,
  }
  expect((await post('/api/telemetry', timing, {}, '198.51.100.1', { traceparent })).status).toBe(
    204,
  )
  const withCrumbs = {
    ...error,
    release: 'abc12345',
    fingerprint: '4b7832d5',
    breadcrumbs: [
      { kind: 'screen', name: '/me' },
      { kind: 'action', name: 'unlock' },
    ],
  }
  expect(
    (await post('/api/telemetry', withCrumbs, {}, '198.51.100.1', { traceparent })).status,
  ).toBe(204)
  const [t, e] = phonePoints()
  expect(t!.blobs!.slice(0, 7)).toEqual(['unlock', 'abc12345', '', '', 'lt2500ms', 'timing', trace])
  expect(t!.doubles).toEqual([2500, 0])
  expect(e!.blobs).toEqual([
    'error',
    'abc12345',
    '/',
    'TypeError',
    '',
    'error',
    trace,
    '',
    '',
    '4b7832d5',
    'assets/index-Ab12.js:1:2034',
    'phone',
  ])
})

test('TELEMETRY_LIMIT gives reports their own limit of 30 a minute per client', async () => {
  const send = (ip: string) =>
    exports.default.fetch(url('/api/telemetry'), json(screen, { 'cf-connecting-ip': ip }))
  const statuses: number[] = []
  for (let i = 0; i < 31; i++) statuses.push((await send('198.51.100.9')).status)
  expect(statuses.filter((status) => status === 204)).toHaveLength(30)
  expect(statuses.at(-1)).toBe(429)
  expect((await send('198.51.100.10')).status).toBe(204)
})

const traceId = '4bf92f3577b34da6a3ce929d0e0e4736'
const traceparent = `00-${traceId}-00f067aa0ba902b7-01`
const item = (body: object) => ({ ...body, traceparent })

test('a batch of good events is one 204, and each event keeps its own trace', async () => {
  const other = '00-11111111111111111111111111111111-00f067aa0ba902b7-01'
  const res = await post('/api/telemetry/batch', {
    events: [item(screen), { ...item(error), traceparent: other }],
  })
  expect(res.status).toBe(204)
  expect(phonePoints().map((p) => [p.blobs?.[0], p.blobs?.[6]])).toEqual([
    ['screen', traceId],
    ['error', '11111111111111111111111111111111'],
  ])
})

test('a batch keeps the good events and counts the refused ones', async () => {
  const res = await post('/api/telemetry/batch', {
    events: [
      item(screen),
      item({ ...screen, accountId: '01J000000000000000000000AB' }),
      screen,
      item({ event: 'tree_opened', appVersion: '1' }),
    ],
  })
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ accepted: 1, rejected: 3 })
  expect(phonePoints()).toHaveLength(1)
})

test.each([
  ['a body that is not an object', 'screen'],
  ['no events', { events: [] }],
  ['eleven events', { events: Array.from({ length: 11 }, () => item(screen)) }],
  ['events that are not a list', { events: item(screen) }],
  ['a field besides events', { events: [item(screen)], note: 'x' }],
])('a batch with %s is refused as a whole', async (_, body) => {
  expect((await post('/api/telemetry/batch', body)).status).toBe(400)
  expect(phonePoints()).toEqual([])
})

test('a batch counts as one request against TELEMETRY_LIMIT', async () => {
  const send = (ip: string) =>
    exports.default.fetch(
      url('/api/telemetry/batch'),
      json({ events: [item(screen), item(screen)] }, { 'cf-connecting-ip': ip }),
    )
  const statuses: number[] = []
  for (let i = 0; i < 31; i++) statuses.push((await send('198.51.100.30')).status)
  expect(statuses.filter((status) => status === 204)).toHaveLength(30)
  expect(statuses.at(-1)).toBe(429)
})

test('the single-event endpoint still works beside the batch', async () => {
  expect((await post('/api/telemetry', screen)).status).toBe(204)
  expect(phonePoints()).toHaveLength(1)
})

test('feedback keeps the recent activity only when it was sent, and refuses anything off the list', async () => {
  const activity = [
    {
      at: 1_700_000_040_000,
      kind: 'timing',
      name: 'unlock',
      attrs: {},
      duration: 'lt2500ms',
      trace: '4bf92f3577b34da6a3ce929d0e0e4736',
    },
    { at: 1_700_000_040_000, kind: 'event', name: 'sync_failure', attrs: { kind: 'network' } },
  ]
  const sent: { text: string }[] = []
  const withMail = mail(async (message) => void sent.push(message as { text: string }))
  expect(
    (await post('/api/feedback', { ...feedback, activity }, withMail, '198.51.100.20')).status,
  ).toBe(204)
  expect((await post('/api/feedback', feedback, {}, '198.51.100.21')).status).toBe(204)
  const stored = await rows()
  expect(JSON.parse(String(stored[0]!.activity))).toEqual(activity)
  expect(stored[1]!.activity).toBeNull()
  expect(sent[0]!.text).toContain('Recent activity (2 events')
  expect(sent[0]!.text).toContain('trace=4bf92f3577b34da6a3ce929d0e0e4736')
  for (const bad of [
    [{ ...activity[1], attrs: { name: 'Amina Wanjiru' } }],
    [{ ...activity[1], attrs: { code: '01J9ZK3Q7M8N4P5R6S7T8V9W0X' } }],
    [{ ...activity[1], note: 'free text' }],
    Array.from({ length: 501 }, () => activity[1]),
  ]) {
    expect(
      (await post('/api/feedback', { ...feedback, activity: bad }, {}, '198.51.100.22')).status,
    ).toBe(400)
  }
})

const context = {
  appVersion: '0.1.0',
  build: 'abc1234',
  browser: 'Chrome 142',
  os: 'Android 15',
  display: 'browser',
  screen: '/family',
  online: true,
  sync: 'phone',
  errorCodes: ['HttpClientError'],
  textSize: 'bigger',
  language: 'en-GB',
  time: '2026-11-29T10:00:00.000Z',
}
const feedback = { kind: 'problem', rating: 4, message: 'The tree would not open', context }

const rows = async () =>
  (await env.DB.prepare('SELECT * FROM feedback').all<Record<string, unknown>>()).results

const mail = (send: (message: unknown) => Promise<unknown>): Partial<Env> => ({
  SUPPORT_MAIL: { send } as unknown as SendEmail,
  SUPPORT_EMAIL: 'support@example.org',
})

test('feedback is stored and emailed', async () => {
  const sent: unknown[] = []
  const res = await post(
    '/api/feedback',
    feedback,
    mail(async (message) => sent.push(message)),
    '198.51.100.2',
  )
  expect(res.status).toBe(204)
  expect(sent).toMatchObject([
    { from: { email: 'support@tawi.steekam.me' }, to: 'support@example.org' },
  ])
  const [row] = await rows()
  expect(row).toMatchObject({ kind: 'problem', rating: 4, message: feedback.message })
  expect(row!.emailed_at).not.toBeNull()
  expect(JSON.stringify(row)).not.toContain('198.51.100.2')
})

test('feedback is kept, and the person told it was sent, when email fails', async () => {
  const failing = mail(async () => {
    throw new Error('not verified')
  })
  expect((await post('/api/feedback', feedback, failing, '198.51.100.3')).status).toBe(204)
  expect(await rows()).toMatchObject([{ message: feedback.message, emailed_at: null }])
})

test('feedback refuses unknown fields', async () => {
  for (const body of [
    { ...feedback, treeId: 'x' },
    { ...feedback, context: { ...context, accountId: 'x' } },
  ]) {
    expect((await post('/api/feedback', body, {}, '198.51.100.4')).status).toBe(400)
  }
  expect(await rows()).toEqual([])
})

test('FEEDBACK_LIMIT allows 5 messages a minute per client', async () => {
  const send = (ip: string) =>
    exports.default.fetch(url('/api/feedback'), json(feedback, { 'cf-connecting-ip': ip }))
  const statuses: number[] = []
  for (let i = 0; i < 6; i++) statuses.push((await send('198.51.100.5')).status)
  expect(statuses).toEqual([204, 204, 204, 204, 204, 429])
  expect((await send('198.51.100.6')).status).toBe(204)
})

test('another site cannot post', async () => {
  const res = await app().fetch(
    new Request(url('/api/feedback'), json(feedback, { origin: 'https://evil.test' })),
  )
  expect(res.status).toBe(403)
})
