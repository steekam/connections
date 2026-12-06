import { env } from 'cloudflare:workers'
import { beforeEach, expect, test } from 'vitest'
import { alertConfig } from '../../src/alerts/config'
import type { EventRow } from '../../src/alerts/evaluate'
import { checkNow, sendDigest } from '../../src/alerts/run'
import type { Sources } from '../../src/alerts/sources'
import type { Env } from '../../src/env'

const failing: EventRow[] = [
  {
    name: 'api',
    kind: 'span',
    route: '/api/trees',
    detail: 'error',
    origin: 'api',
    status: 500,
    n: 40,
  },
  {
    name: 'api',
    kind: 'span',
    route: '/api/trees',
    detail: 'ok',
    origin: 'api',
    status: 200,
    n: 60,
  },
]
const sources = (rows: EventRow[], usage = {}): Sources => ({
  events: async () => rows,
  usage: async () => usage,
})

let sent: { subject: string; text: string; to: string }[] = []
const withMail = (): Env => ({
  ...env,
  SUPPORT_EMAIL: 'owner@example.invalid',
  SUPPORT_MAIL: {
    send: async (message: { subject: string; text: string; to: string }) => void sent.push(message),
  } as unknown as SendEmail,
})

beforeEach(async () => {
  sent = []
  await env.DB.prepare('DELETE FROM alert_state').run()
})

const minutes = (m: number) => m * 60_000
const t0 = 1_800_000_000_000

test('an alert is emailed once, then held back until its cooldown ends', async () => {
  const mailEnv = withMail()
  expect((await checkNow(mailEnv, { sources: sources(failing), now: t0 })).sent).toHaveLength(1)
  expect(sent).toHaveLength(1)
  expect(sent[0]?.subject).toBe('Tawi alert: Server errors are high')

  const again = await checkNow(mailEnv, { sources: sources(failing), now: t0 + minutes(30) })
  expect(again.fired).toHaveLength(1)
  expect(again.sent).toEqual([])
  expect(sent).toHaveLength(1)

  await checkNow(mailEnv, {
    sources: sources(failing),
    now: t0 + minutes(alertConfig.cooldownMinutes.incident),
  })
  expect(sent).toHaveLength(2)
})

test('alerts that fire together share one email', async () => {
  const rollback: EventRow = {
    name: 'vault_rollback_refused',
    kind: 'event',
    route: '',
    detail: '',
    origin: 'phone',
    status: 0,
    n: 1,
  }
  await checkNow(withMail(), {
    sources: sources([...failing, rollback], { doRowsWritten: 65_000 }),
    now: t0,
  })
  expect(sent).toHaveLength(1)
  expect(sent[0]?.subject).toBe('Tawi alert: 3 things need a look')
})

test('a quiet system sends nothing, and a missing token does nothing', async () => {
  await checkNow(withMail(), { sources: sources([]), now: t0 })
  expect(sent).toEqual([])
  const mailEnv = withMail()
  expect(await checkNow(mailEnv, { now: t0 })).toEqual({ fired: [], sent: [] })
  expect(await sendDigest(mailEnv, { now: t0 })).toBe(false)
})

test('a failed email is not recorded, so the next check tries again', async () => {
  const broken = {
    ...withMail(),
    SUPPORT_MAIL: { send: async () => Promise.reject(new Error('down')) } as unknown as SendEmail,
  }
  expect((await checkNow(broken, { sources: sources(failing), now: t0 })).sent).toEqual([])
  expect(
    (await checkNow(withMail(), { sources: sources(failing), now: t0 + minutes(30) })).sent,
  ).toHaveLength(1)
})

test('the digest is emailed with feedback counted from D1', async () => {
  await env.DB.prepare('DELETE FROM feedback').run()
  expect(
    await sendDigest(withMail(), {
      sources: sources(failing, { doRowsWritten: 10 }),
      now: Date.now(),
    }),
  ).toBe(true)
  expect(sent[0]?.subject).toContain('Tawi daily digest')
  expect(sent[0]?.text).toContain('Feedback messages: 0')
})
