/** What the two picture specs share: a steady phone, moving inside the app, and joining a family. */
import { randomBytes } from 'node:crypto'
import type { Browser, BrowserContext, Page } from 'flashwright/test'
import { go } from '../tests/family-data'
import { expect, quiet, test } from '../tests/fixtures'
import { heading, makeAccount } from '../tests/shared-family'

const SETTINGS_KEY = 'tawi.settings'
export const NOW = new Date('2026-06-15T09:00:00')

export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A fixed clock, and no motion, so two runs draw the same pictures. The server refuses a keeper whose clock is far off, so sharing needs the real one. */
export const steadyContext = async (
  browser: Browser,
  settings: object,
  fixedClock = true,
  deviceScaleFactor = 1,
): Promise<BrowserContext> => {
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL!,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor,
    serviceWorkers: 'block',
    extraHTTPHeaders: { 'cf-connecting-ip': randomBytes(8).toString('hex') },
  })
  context.setDefaultTimeout(30_000)
  await context.addInitScript(
    ([key, value]) => localStorage.setItem(key!, value!),
    [SETTINGS_KEY, JSON.stringify({ reducedMotion: true, ...settings })],
  )
  if (fixedClock) await context.clock.setFixedTime(NOW)
  return context
}

/** Waits for fonts and for the screen to stop changing. */
export const still = async (page: Page) => {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  await quiet(page)
  await pause(800)
  // The tree scrolls to its first house after it draws; wait until nothing scrolls any more.
  const offsets = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('*')]
        .filter((el) => el.scrollTop || el.scrollLeft)
        .map((el) => `${el.scrollTop},${el.scrollLeft}`)
        .join(' '),
    )
  let before = await offsets()
  for (;;) {
    await pause(250)
    const now = await offsets()
    if (now === before) break
    before = now
  }
}

/** Moves inside the running app, keeping the address's query. */
export const visit = async (page: Page, to: string) => {
  const [path] = to.split('?')
  await page.evaluate((target) => {
    history.pushState(null, '', target)
    dispatchEvent(new PopStateEvent('popstate'))
  }, to)
  await expect(page).toHaveURL((url) => url.pathname === path)
  await page.mouse.move(0, 0)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

/** Seeds the random numbers, so the recovery words are the same on every run. */
export const seedRandom = (context: BrowserContext, seed = 0x2545f491) =>
  context.addInitScript((start) => {
    let state = start
    const next = () => {
      state = (state + 0x6d2b79f5) | 0
      let t = Math.imul(state ^ (state >>> 15), 1 | state)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) & 255
    }
    crypto.getRandomValues = ((array: ArrayBufferView) => {
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength)
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = next()
      return array
    }) as typeof crypto.getRandomValues
  }, seed)

/** The recovery page is saved first, as a keeper does before sharing or taking a backup. */
export const saveRecoveryPage = async (page: Page) => {
  await visit(page, '/recovery-kit')
  await page.getByRole('switch', { name: 'I have printed or saved this page' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page).toHaveURL((url) => url.pathname !== '/recovery-kit')
}

/** The keeper makes an invite; `only` is the choice of what they may do. Returns the link. */
export const invite = async (keeper: Page, name: string, only?: string) => {
  await go(keeper, '/family/share')
  await expect(keeper.getByRole('list', { name: 'Members' })).toBeVisible({ timeout: 30_000 })
  await keeper.getByLabel('Their name').fill(name)
  if (only) await keeper.getByRole('radio', { name: only }).click()
  await keeper.getByRole('button', { name: 'Make an invite' }).click()
  return (await keeper.getByTestId('invite-link').textContent({ timeout: 30_000 }))!.trim()
}

/** A relative opens the invite, makes an account and asks to join. Returns their waiting phone. */
export const join = async (browser: Browser, link: string, name: string, seed: number) => {
  const context = await steadyContext(browser, {}, false)
  await seedRandom(context, seed)
  const page = await context.newPage()
  await page.goto(link)
  await page.getByRole('link', { name: 'Create my account' }).click()
  await makeAccount(page, name, `${name.toLowerCase()}.joins@example.org`, { start: false })
  await heading(page, 'You are invited')
  await page.getByRole('button', { name: 'Ask to join' }).click()
  await expect(page.getByRole('heading', { name: 'Waiting for them to let you in' })).toBeVisible({
    timeout: 30_000,
  })
  return page
}

export const letIn = async (keeper: Page, name: string) => {
  await go(keeper, '/')
  const waiting = keeper.getByRole('region', { name: new RegExp(`^${name} wants to join`) })
  await waiting.getByRole('link', { name: 'Check and let them in' }).click({ timeout: 45_000 })
  await keeper.getByRole('button', { name: 'The numbers match, let them in' }).click()
  await expect(keeper.getByRole('list', { name: 'Members' })).toContainText(name, {
    timeout: 30_000,
  })
}
