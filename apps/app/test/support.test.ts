import { Feedback, TelemetryItem } from '@tawi/api-contract'
import { Schema } from 'effect'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  clearActivity,
  describe,
  forFeedback,
  readActivity,
  summary,
} from '../src/support/activity'
import { setSharing } from '../src/support/consent'
import { collectContext, contextLines } from '../src/support/context'
import { errorType, ownFrames, reportError } from '../src/support/errors'
import { arriveAt, screenTemplate } from '../src/support/screen-name'
import {
  action,
  crumb,
  loadTelemetry,
  reportModuleLoadFailed,
  reportSwUpdate,
  reportVaultRollbackRefused,
  timing,
  trackError,
  traceparent,
  withTelemetry,
} from '../src/support/telemetry'
import { parseTraceparent } from '@tawi/telemetry/trace'

const ID = '01J9ZK3Q7M8N4P5R6S7T8V9W0X'
const origin = 'https://tawi.example'
let sent: string[] = []

beforeEach(() => {
  sent = []
  vi.stubGlobal('navigator', {
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
    language: 'en-GB',
    onLine: true,
    storage: { estimate: async () => ({ usage: 4_200_000, quota: 900_000_000 }) },
  })
  vi.stubGlobal('window', {
    location: { origin, pathname: `/family/person/${ID}` },
    matchMedia: () => ({ matches: false }),
  })
  vi.stubGlobal('document', { title: 'Amina Wanjiru · Tawi' })
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    for (const event of (JSON.parse(String(init.body)) as { events: unknown[] }).events) {
      sent.push(JSON.stringify(event))
    }
    return new Response(null, { status: 204 })
  })
})
afterEach(() => {
  setSharing(false)
  vi.unstubAllGlobals()
})

const strictly = { onExcessProperty: 'error' } as const
const sendQueued = () => withTelemetry((rt) => rt.t.flush())

test('addresses become route templates, so ids stay on the phone', () => {
  expect(screenTemplate(`/family/person/${ID}/note/${ID}`)).toBe(
    '/family/person/:personId/note/:noteId',
  )
  expect(screenTemplate('/family/add/new')).toBe('/family/add/new')
  expect(screenTemplate('/welcome/who')).toBe('other')
  expect(screenTemplate('/Amina')).toBe('other')
})

test('the feedback context holds only technical details', async () => {
  arriveAt(`/family/person/${ID}`)
  arriveAt('/feedback')
  const context = await collectContext()
  expect(context).toMatchObject({
    browser: 'Chrome 142',
    os: 'Android 15',
    display: 'browser',
    screen: '/family/person/:personId',
    storageUsedMb: 4,
    storageQuotaMb: 900,
  })
  expect(() =>
    Schema.decodeUnknownSync(Feedback)({ kind: 'idea', message: 'x', context }, strictly),
  ).not.toThrow()
  const everything = JSON.stringify([context, contextLines(context)])
  expect(everything).not.toContain(ID)
  expect(everything).not.toContain('Amina')
})

test('an error report has the type and our own files, never the message', async () => {
  const error = new TypeError('Amina Wanjiru is undefined')
  error.stack = [
    'TypeError: Amina Wanjiru is undefined',
    `    at save (${origin}/assets/index-Ab_1.js:3:456)`,
    '    at https://elsewhere.example/assets/x.js:1:1',
    `open@${origin}/assets/tree-9.js:10:2`,
  ].join('\n')
  expect(ownFrames(error.stack, origin)).toEqual([
    'assets/index-Ab_1.js:3:456',
    'assets/tree-9.js:10:2',
  ])
  expect(errorType({ name: 'AminaError' })).toBe('Other')

  reportError(error)
  await loadTelemetry()
  expect(sent).toEqual([]) // no agreement yet
  setSharing(true)
  for (let line = 1; line <= 9; line++) {
    const next = new RangeError('Amina')
    next.stack = `at ${origin}/assets/a.js:${line}:1`
    reportError(next)
  }
  await sendQueued()
  // Five reports a page load, and the first one above used one of them.
  expect(sent).toHaveLength(4)
  expect(sent.join()).not.toMatch(/Amina|message/)
  for (const body of sent) {
    expect(() => Schema.decodeUnknownSync(TelemetryItem)(JSON.parse(body), strictly)).not.toThrow()
  }
})

test('an error report carries a fingerprint and the last breadcrumbs, and groups the same error', async () => {
  setSharing(true)
  await loadTelemetry()
  crumb('screen', '/family')
  crumb('action', 'upload')
  crumb('screen', `/family/person/${ID}`) // an id is not a screen name: refused
  // reportError stops after five a page load, and the test above used them.
  trackError({ errorType: 'TypeError', frames: ['assets/crumbs-Ab12CdEf.js:7:7'], screen: '/' })
  await sendQueued()
  const body = JSON.parse(sent.at(-1)!) as { fingerprint: string; breadcrumbs: unknown[] }
  expect(body.fingerprint).toMatch(/^[0-9a-f]{8}$/)
  expect(body.breadcrumbs.slice(-2)).toEqual([
    { kind: 'screen', name: '/family' },
    { kind: 'action', name: 'upload' },
  ])
  expect(body.breadcrumbs.length).toBeLessThanOrEqual(10)
  expect(JSON.stringify(body)).not.toContain(ID)
})

test('every API request can name its trace, and an action has its own', async () => {
  const session = parseTraceparent(traceparent())!
  expect(session.traceId).toMatch(/^[0-9a-f]{32}$/)
  expect(parseTraceparent(traceparent())!.traceId).toBe(session.traceId)
  let inside = ''
  await action('unlock', async () => {
    inside = traceparent()
  })
  expect(parseTraceparent(inside)!.traceId).not.toBe(session.traceId)
  // After the action the session trace is back.
  expect(parseTraceparent(traceparent())!.traceId).toBe(session.traceId)
})

test('timings are sent as buckets and kept in the local activity buffer without consent', async () => {
  setSharing(false)
  await loadTelemetry()
  timing('unlock', 1337)
  expect(sent).toEqual([])
  const entries = await withTelemetry((rt) => rt.buffer.entries())
  expect(
    entries?.some((e) => e.kind === 'timing' && e.name === 'unlock' && e.duration === 'lt2500ms'),
  ).toBe(true)
  setSharing(true)
  timing('first_upload', 1337)
  await sendQueued()
  expect(JSON.parse(sent.at(-1)!)).toMatchObject({
    event: 'timing',
    name: 'first_upload',
    ms: 2500,
  })
  expect(() =>
    Schema.decodeUnknownSync(TelemetryItem)(JSON.parse(sent.at(-1)!), strictly),
  ).not.toThrow()
})

test('recent activity reads in plain words and fits the feedback endpoint', async () => {
  setSharing(false)
  await loadTelemetry()
  crumb('screen', '/family')
  timing('unlock', 1337)
  await action('upload', async () => {})
  const entries = await readActivity()
  expect(entries.length).toBeGreaterThan(0)
  const lines = entries.map(describe)
  expect(lines.some((line) => /Unlocking took under 2.5 seconds/.test(line))).toBe(true)
  expect(lines.some((line) => /Sending the family to the server/.test(line))).toBe(true)
  const context = await collectContext()
  expect(summary(entries)).toMatch(/^\d+ events?$/)
  expect(() =>
    Schema.decodeUnknownSync(Feedback)(
      { kind: 'idea', message: 'x', context, activity: forFeedback(entries) },
      strictly,
    ),
  ).not.toThrow()
  expect(JSON.stringify(entries)).not.toContain(ID)
  await clearActivity()
  expect(await readActivity()).toEqual([])
})

test('module load, update and vault rollback events are sent only with consent, and fit the endpoint', async () => {
  setSharing(false)
  await loadTelemetry()
  reportModuleLoadFailed('/family/person/:personId', 2)
  reportSwUpdate('offered')
  reportVaultRollbackRefused()
  expect(sent).toEqual([])
  const entries = await readActivity()
  expect(entries.map((e) => e.name)).toEqual(
    expect.arrayContaining(['module_load_failed', 'sw_update', 'vault_rollback_refused']),
  )
  expect(entries.map(describe).join('\n')).not.toContain('module_load_failed')

  setSharing(true)
  reportModuleLoadFailed('/family/person/:personId', 2)
  reportSwUpdate('failed')
  reportVaultRollbackRefused()
  await sendQueued()
  const events = sent.map((body) => JSON.parse(body))
  expect(events).toMatchObject([
    { event: 'module_load_failed', screen: '/family/person/:personId', attempt: 2 },
    { event: 'sw_update', update: 'failed' },
    { event: 'vault_rollback_refused' },
  ])
  for (const event of events) {
    expect(() => Schema.decodeUnknownSync(TelemetryItem)(event, strictly)).not.toThrow()
  }
})
