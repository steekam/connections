import type { Page } from 'flashwright/test'
import { expect, navigate, offline, quiet, reload, test } from './fixtures'
import { test as releasable } from './releasable-app'
import { addPerson, heading, PASSWORD, sees, startFamily } from './shared-family'

test('the manifest makes Tawi installable', async ({ page, request }) => {
  await page.goto('/')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/manifest.webmanifest',
  )
  const manifest = await (await request.get('/manifest.webmanifest')).json()
  expect(manifest).toMatchObject({
    name: 'Tawi',
    short_name: 'Tawi',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#172f2c',
  })
  type Icon = { src: string; sizes: string; type: string; purpose?: string }
  const pngs = (manifest.icons as Icon[]).filter((icon) => icon.type === 'image/png')
  expect(pngs.map((icon) => `${icon.sizes} ${icon.purpose ?? 'any'}`)).toEqual([
    '192x192 any',
    '512x512 any',
    '512x512 maskable',
  ])
  for (const icon of pngs) {
    const response = await request.get(icon.src)
    expect(response.headers()['content-type'], icon.src).toBe('image/png')
    // A PNG's width and height are the first two numbers of its header.
    const bytes = await response.body()
    expect(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, icon.src).toBe(icon.sizes)
  }
})

const controlled = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20_000 })

/** Resolves once the service worker stores this page's own scripts and styles. */
const stored = (page: Page) =>
  page.waitForFunction(
    async () => {
      const scripts = [...document.querySelectorAll<HTMLScriptElement>('script[src]')].map(
        (script) => script.src,
      )
      const links = [
        ...document.querySelectorAll<HTMLLinkElement>(
          'link[rel="modulepreload"], link[rel="stylesheet"]',
        ),
      ].map((link) => link.href)
      const urls = [...scripts, ...links].filter((url) => url.startsWith(location.origin))
      if (!urls.length) return false
      const name = (await caches.keys()).find((key) => key.startsWith('workbox-precache'))
      if (!name) return false
      const keys = (await (await caches.open(name)).keys()).map(
        (request) => request.url.split('?')[0],
      )
      return urls.every((url) => keys.includes(url))
    },
    null,
    { timeout: 30_000 },
  )

const forgetServiceWorker = (page: Page) =>
  page.evaluate(async () => {
    for (const registration of await navigator.serviceWorker.getRegistrations())
      await registration.unregister()
    for (const name of await caches.keys()) await caches.delete(name)
  })

/**
 * WebKit sometimes drops the worker's first script fetch, or stalls its install, on the local
 * HTTPS server that only exists because the policy upgrades localhost to https. Taking control
 * and finishing the install are also separate moments. Both are retried here, with a clear
 * failure when the app itself cannot store its scripts.
 */
const startOffline = async (page: Page, url = '/'): Promise<void> => {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await page.goto(url)
    if (
      await controlled(page)
        .then(() => true)
        .catch(() => false)
    ) {
      if (
        await stored(page)
          .then(() => true)
          .catch(() => false)
      )
        return
    }
    await forgetServiceWorker(page)
  }
  throw new Error('the service worker did not store the app')
}

test('the app opens without internet after the first visit', async ({ page, context }) => {
  test.slow()
  await startOffline(page)
  await offline(context, true)
  await reload(page)
  await expect(page.getByRole('heading', { level: 1, name: /^Know your people/ })).toBeVisible()
  await navigate(page, '/sign-up')
  await expect(page.getByRole('heading', { level: 1, name: 'Create your account' })).toBeVisible()
})

/** What the browser does when the app goes to the background and comes back. */
const comeBack = (page: Page) =>
  page.evaluate(() => {
    for (const state of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
      document.dispatchEvent(new Event('visibilitychange'))
    }
  })

releasable(
  'a new version is offered when the open app comes back, and accepting keeps the last edit',
  async ({ page, app, browserName }) => {
    // WebKit does not send the session cookie over the proxy's http.
    releasable.skip(browserName !== 'chromium', 'the proxy has no https')
    releasable.slow()
    await startOffline(page)
    await quiet(page)
    await startFamily(page, 'Wanjiru', 'Baraka')
    await addPerson(page, 'Zawadi')
    app.release()
    await comeBack(page)
    const update = page
      .locator('.toast')
      .filter({ hasText: 'A new version of Tawi is ready.' })
      .getByRole('button', { name: 'Update now' })
    await expect(update).toBeVisible({ timeout: 30_000 })
    await quiet(page)
    const loaded = page.waitForEvent('load')
    await update.click()
    await loaded
    await heading(page, 'Open Tawi')
    await page.getByLabel('Your password').fill(PASSWORD)
    await page.getByRole('button', { name: 'Open' }).click()
    await heading(page, /Wanjiru/)
    await sees(page, 'Zawadi')
  },
)
