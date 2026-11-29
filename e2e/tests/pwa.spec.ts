import { expect, test } from './fixtures'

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
    theme_color: '#f4b400',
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

test('the app opens without internet after the first visit', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Kamau’s family' })).toBeVisible()
  await page.goto('/connections/finder')
  await expect(page.getByRole('heading', { level: 1, name: 'How are we related?' })).toBeVisible()
})
