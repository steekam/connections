import { randomBytes } from 'node:crypto'
import { expect, test as base } from 'flashwright/test'
import type { BrowserContext, Page, Request } from 'flashwright/test'

const SETTLE_MS = 5_000

interface Tracker {
  inFlight: Set<Request>
  cutOff: Map<string, number>
  /** When the test last reloaded, navigated or went offline: the app may start a request just then. */
  leftAt: number
}

const trackers = new WeakMap<Page, Tracker>()
const offlineContexts = new WeakSet<BrowserContext>()

const isApi = (url: string) => new URL(url).pathname.startsWith('/api/')

/** Follows the page's /api requests, so a test can tell which ones it cut off itself. */
export const track = (page: Page): Tracker => {
  const known = trackers.get(page)
  if (known) return known
  const tracker: Tracker = { inFlight: new Set(), cutOff: new Map(), leftAt: 0 }
  trackers.set(page, tracker)
  page.on('request', (request) => {
    if (!isApi(request.url())) return
    // The app aborts a request and sends it again; the browser never reports the aborted one.
    for (const earlier of tracker.inFlight) {
      if (earlier.url() === request.url() && earlier.method() === request.method()) {
        tracker.inFlight.delete(earlier)
      }
    }
    tracker.inFlight.add(request)
    if (offlineContexts.has(page.context())) tracker.cutOff.set(request.url(), Date.now())
  })
  page.on('requestfinished', (request) => tracker.inFlight.delete(request))
  page.on('requestfailed', (request) => {
    if (tracker.inFlight.delete(request) && offlineContexts.has(page.context())) {
      tracker.cutOff.set(request.url(), Date.now())
    }
  })
  return tracker
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Waits for the page's /api requests to finish, then notes any that are still going as cut off. */
const settle = async (pages: Page[]) => {
  const tracked = pages.map(track)
  const deadline = Date.now() + SETTLE_MS
  while (tracked.some((t) => t.inFlight.size > 0) && Date.now() < deadline) await pause(50)
  for (const tracker of tracked) {
    tracker.leftAt = Date.now()
    for (const request of tracker.inFlight) tracker.cutOff.set(request.url(), Date.now())
  }
}

/** Waits until the page has no /api request in flight, for a test that is about to clear its session. */
export const quiet = (page: Page) => settle([page])

/** Reloads once the page's /api requests are done, so none is cut off by the reload. */
export const reload = async (page: Page) => {
  await settle([page])
  await page.reload()
}

/** Goes to an address once the page's /api requests are done, so none is cut off by leaving. */
export const navigate = async (page: Page, url: string) => {
  await settle([page])
  await page.goto(url)
}

/** Switches the whole context offline or back once its pages' /api requests are done. */
export const offline = async (context: BrowserContext, on: boolean) => {
  await settle(context.pages())
  if (on) offlineContexts.add(context)
  else offlineContexts.delete(context)
  await context.setOffline(on)
}

const CUT_OFF_REPORT =
  /access control checks|WebKit encountered an internal error|net::ERR_(INTERNET_DISCONNECTED|ABORTED)/

/**
 * Whether a message is only the browser reporting a request the test itself cut off (reload,
 * navigation or going offline), a few seconds ago. Linux WebKit logs those as errors.
 */
export const cutOffByTest = (page: Page, text: string, from = ''): boolean => {
  if (!CUT_OFF_REPORT.test(text)) return false
  const now = Date.now()
  // The app polls: a request can start in the moment between settling and leaving.
  if ((text + from).includes('/api/') && now - track(page).leftAt <= SETTLE_MS) return true
  for (const [url, at] of track(page).cutOff) {
    if (now - at <= SETTLE_MS && (text.includes(url) || from === url)) return true
  }
  return false
}

/**
 * Every test fails if the page throws, logs an error, breaks the Content Security Policy or
 * asks another origin for anything (docs/delivery/deployment.md).
 */
export const test = base.extend<{ problems: string[]; address: void }>({
  // Every family is kept on the server, so every test signs in; limits count per address.
  address: [
    async ({ context }, use) => {
      await context.setExtraHTTPHeaders({ 'cf-connecting-ip': randomBytes(8).toString('hex') })
      await use()
    },
    { auto: true },
  ],
  problems: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = []
      // The app asks whether its session is still open (a 401 is the answer), and sends the locked
      // copy of the family in the background. WebKit reports a refused or cut-off fetch of either
      // as an error message or as a page error.
      const expected = (text: string) =>
        /\/api\/(accounts\/me|trees\b).*access control checks/.test(text)
      const sessionAnswer = (text: string, url: string) =>
        url.endsWith('/api/accounts/me') && text.includes('status of 401')
      track(page)
      page.on('pageerror', (error) => {
        if (!expected(String(error)) && !cutOffByTest(page, String(error)))
          problems.push(String(error))
      })
      page.on('console', (message) => {
        if (message.type() !== 'error' || expected(message.text())) return
        const { url } = message.location()
        if (sessionAnswer(message.text(), url) || cutOffByTest(page, message.text(), url)) return
        // Reports are limited by address, and WebKit can send them without the test's own one.
        if (url.endsWith('/api/telemetry/batch') && message.text().includes('429')) return
        problems.push(`${message.text()} ${url}`)
      })
      page.on('request', (request) => {
        const url = request.url()
        if (url.startsWith('http') && !url.startsWith(baseURL!)) problems.push(`request: ${url}`)
      })
      await use(problems)
      expect(problems).toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
