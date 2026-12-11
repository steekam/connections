/** Telemetry: a trace id follows an action to the server's log, and activity goes only when asked. */
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { go } from './family-data'
import { expect, navigate, test } from './fixtures'

// The dev server colours its output.
const ansi = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')

const logFile = new URL(
  `../.logs/http${process.env.E2E_PORT ? `-${process.env.E2E_PORT}` : ''}.log`,
  import.meta.url,
)

test('the trace id on a request is on the server log line for it', async ({
  page,
  browserName,
}) => {
  // WebKit talks to the https server, whose log is another file; chromium covers this.
  test.skip(browserName !== 'chromium', 'read from the http server log')
  // A server that was already running when the tests began has no log for us to read.
  test.skip(!existsSync(logFile), 'the dev server was not started by this run')
  const headers: string[] = []
  page.on('request', (request) => {
    const value = request.headers()['traceparent']
    if (request.url().includes('/api/') && value) headers.push(value)
  })
  await page.goto('/feedback')
  await page.getByLabel('Tell us in your own words').fill('The writing is too small for me.')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('Thank you. Your message was sent.')).toBeVisible()
  expect(headers.length).toBeGreaterThan(0)

  const header = headers[0]!
  expect(header).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$/)
  const traceId = header.split('-')[1]!
  // The dev server prints each log object over several lines, in colour.
  const blocks = () =>
    readFileSync(logFile, 'utf8')
      .replace(ansi, '')
      .split(/^\{$/m)
      .filter((block) => block.includes(traceId))
  await expect.poll(() => blocks().length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2)
  // The handler's own line and the request line carry the same trace id.
  expect(blocks().some((block) => block.includes("event: 'feedback'"))).toBe(true)
  expect(blocks().some((block) => block.includes("event: 'request'"))).toBe(true)
})

test('feedback carries the recent activity only when the box is ticked', async ({
  page,
  context,
}) => {
  await context.setExtraHTTPHeaders({ 'cf-connecting-ip': randomBytes(8).toString('hex') })
  const send = async (tick: boolean) => {
    await navigate(page, '/me')
    await page.getByRole('link', { name: 'Recent activity' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Recent activity' })).toBeVisible()
    await expect(page.getByRole('list', { name: 'Recent activity' })).toBeVisible()
    // Inside the app: a reload within a quarter of a second drops what was not yet saved.
    await go(page, '/feedback')
    const box = page.getByRole('checkbox', { name: /Include my recent activity/ })
    await expect(box).not.toBeChecked()
    if (tick) {
      await box.check()
      await expect(page.getByText('See what will be sent')).toBeVisible()
    }
    await page.getByLabel('Tell us in your own words').fill('The writing is too small for me.')
    const posted = page.waitForRequest('**/api/feedback')
    await page.getByRole('button', { name: 'Send' }).click()
    const body = (await posted).postDataJSON() as { activity?: unknown[] }
    await expect(page.getByText('Thank you. Your message was sent.')).toBeVisible()
    return body
  }

  const without = await send(false)
  expect(without.activity).toBeUndefined()
  const withActivity = await send(true)
  expect(withActivity.activity?.length).toBeGreaterThan(0)
  expect(JSON.stringify(withActivity.activity)).not.toMatch(/Amina|@/)
})

test('recent activity can be cleared', async ({ page }) => {
  await page.goto('/me/activity')
  await expect(page.getByRole('list', { name: 'Recent activity' })).toBeVisible()
  await page.getByRole('button', { name: 'Clear' }).click()
  await expect(page.getByText('Nothing yet.')).toBeVisible()
})
