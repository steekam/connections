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

const post = (path: string, body: unknown, overrides?: Partial<Env>, ip = '198.51.100.1') =>
  app(overrides).fetch(new Request(url(path), json(body, { 'cf-connecting-ip': ip })))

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
  expect(points.map((p) => p.blobs)).toEqual([
    ['screen', '0.1.0', '/family/person/:personId', '', ''],
    ['error', '0.1.0', '/', 'TypeError', 'assets/index-Ab12.js:1:2034'],
  ])
  expect(JSON.stringify(points)).not.toContain('198.51.100.1')
})

test.each([
  ['an unknown event', { event: 'tree_opened', appVersion: '1' }],
  ['an unknown field', { ...screen, accountId: '01J000000000000000000000AB' }],
  ['a message on an error', { ...error, message: 'Amina is undefined' }],
  ['a screen holding an id', { ...screen, screen: '/family/person/01J000000000000000000000AB' }],
  ['an unknown error type', { ...error, type: 'AminaError' }],
  ['a frame outside the bundle', { ...error, frames: ['https://example.org/Amina.js:1:1'] }],
  ['a field of another event', { ...screen, ms: 12 }],
])('refuses %s', async (_, body) => {
  expect((await post('/api/telemetry', body)).status).toBe(400)
  expect(points).toEqual([])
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
    { from: { email: 'tawi-support@steekam.me' }, to: 'support@example.org' },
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
