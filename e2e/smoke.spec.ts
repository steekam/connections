/**
 * After a deploy: the live app answers, serves the build in dist-manifest.json, sends its security
 * headers, and one new family can be created and saved to the server.
 *
 * The sign-up leaves a test account behind. Its login and first name start with `smoke-`, so the
 * accounts can be found and deleted later. SMOKE_SIGNUP=0 skips it; SMOKE_SITE_URL moves the
 * landing page; SMOKE_SKIP_MANIFEST=1 skips the build comparison.
 */
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from 'flashwright/test'

const siteURL = process.env.SMOKE_SITE_URL ?? 'https://tawi.steekam.me'

test('health answers', async ({ request }) => {
  const response = await request.get('/api/health')
  expect(response.status()).toBe(200)
  expect(await response.json()).toEqual({ ok: true })
})

test('the landing page and the Help page respond', async ({ request }) => {
  for (const path of ['/', '/help/']) {
    const response = await request.get(`${siteURL}${path}`)
    expect(response.status(), `${siteURL}${path}`).toBe(200)
    expect(response.headers()['content-type']).toContain('text/html')
  }
})

test('the live build is the one in dist-manifest.json', async ({ request }) => {
  test.skip(process.env.SMOKE_SKIP_MANIFEST === '1', 'SMOKE_SKIP_MANIFEST=1')
  const html = await (await request.get('/')).text()
  const live = [...html.matchAll(/assets\/(index-[\w-]+\.(?:js|css))/g)].map((m) => m[1]).toSorted()
  const manifest = JSON.parse(
    readFileSync(new URL('../dist-manifest.json', import.meta.url), 'utf8'),
  ) as { assets: Record<string, string>; commit?: string }
  const built = Object.keys(manifest.assets)
    .filter((name) => /^assets\/index-[\w-]+\.(js|css)$/.test(name))
    .map((name) => name.replace('assets/', ''))
    .toSorted()
  expect(live.length).toBeGreaterThan(0)
  expect(live, `the manifest is from commit ${manifest.commit ?? 'unknown'}`).toEqual(built)
})

test('security headers are present', async ({ request }) => {
  for (const path of ['/', '/api/health']) {
    const headers = (await request.get(path)).headers()
    expect(headers['strict-transport-security'], path).toContain('max-age=')
    expect(headers['content-security-policy'], path).toContain("default-src 'none'")
    expect(headers['x-content-type-options'], path).toBe('nosniff')
    expect(headers['referrer-policy'], path).toBe('no-referrer')
  }
})

test('a new family signs up and is saved everywhere', async ({ page }) => {
  test.skip(process.env.SMOKE_SIGNUP === '0', 'SMOKE_SIGNUP=0')
  const tag = `smoke-${randomBytes(4).toString('hex')}`
  const login = `${tag}@example.org`
  console.log(
    `smoke: leaving a test account in place: ${login} (first name ${tag}). Delete accounts that start with smoke- when you clean up.`,
  )

  await page.goto('/welcome')
  await page.getByRole('link', { name: 'Start my family' }).click()
  await page.getByLabel('Your first name').fill(tag)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Lock your family' })).toBeVisible()
  const instead = page.getByRole('button', { name: 'Use a password instead' })
  await expect(instead.or(page.getByLabel('Choose a password'))).toBeVisible()
  if (await instead.isVisible()) await instead.click()
  await page.getByLabel('Phone number or email').fill(login)
  await page.getByLabel('Choose a password').fill('mango tree by the river')
  await page.getByRole('button', { name: 'Continue' }).click()

  await expect(page.getByRole('heading', { level: 1, name: 'Your recovery page' })).toBeVisible()
  await page.getByRole('switch', { name: 'I have printed or saved this page' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByLabel('First name')).toHaveValue(tag)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(tag) })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Saved everywhere' })).toBeVisible({
    timeout: 30_000,
  })
})
