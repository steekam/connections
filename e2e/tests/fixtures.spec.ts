import { offline, reload, test } from './fixtures'

const report = (page: import('flashwright/test').Page, path: string) =>
  page.evaluate(
    (url) => console.error(`WebKit encountered an internal error ${location.origin}${url}`),
    path,
  )

test('a console error about a request the test cut off is forgiven', async ({ page, context }) => {
  await page.goto('/welcome')
  await page.waitForLoadState('networkidle')
  await offline(context, true)
  await page.evaluate(() => fetch('/api/health').catch(() => undefined))
  await report(page, '/api/health')
  await offline(context, false)
})

test('a console error about a request the test did not cut off still fails the test', async ({
  page,
}) => {
  test.fail()
  await page.goto('/welcome')
  await page.waitForLoadState('networkidle')
  await report(page, '/api/forms/check')
})

test('a console error well after the test left the page still fails the test', async ({ page }) => {
  test.fail()
  await page.goto('/welcome')
  await page.waitForLoadState('networkidle')
  await reload(page)
  await page.waitForTimeout(6_000)
  await report(page, '/api/forms/check')
})
