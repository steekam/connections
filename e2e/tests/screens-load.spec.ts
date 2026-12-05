import { expect, test } from './fixtures'

test.use({ serviceWorkers: 'block' })

const signUpScript = '**/assets/sign-up-*.js'

test('a screen whose script fails once still opens', async ({ page, problems, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari remembers a failed script until the page reloads')
  let requests = 0
  await page.route(signUpScript, (route) => (requests++ < 1 ? route.abort() : route.continue()))
  await page.goto('/welcome')
  await page.getByRole('link', { name: 'Start my family' }).click()
  await expect(page.getByLabel('Your first name')).toBeVisible({ timeout: 15_000 })
  expect(requests).toBeGreaterThan(1)
  problems.length = 0 // the dropped request is the point of this test
})

test('a screen that keeps failing says so, and opens after Try again once the connection is back', async ({
  page,
  problems,
}) => {
  let down = true
  await page.route(signUpScript, (route) => (down ? route.abort() : route.continue()))
  await page.goto('/welcome')
  await page.getByRole('link', { name: 'Start my family' }).click()
  await expect(page.getByRole('heading', { name: 'This page did not load' })).toBeVisible({
    timeout: 20_000,
  })
  down = false
  await page.getByRole('button', { name: 'Try again' }).click()
  // The reload may land on the welcome page; what matters is that the app opens again.
  await expect(page.getByRole('heading', { name: 'This page did not load' })).toBeHidden()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  problems.length = 0
})
