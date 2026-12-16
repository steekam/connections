/** Every family is kept on the server, so any one of the person's secrets brings it all back. */
import { randomBytes } from 'node:crypto'
import type { Page } from 'flashwright/test'
import { go } from './family-data'
import { expect, navigate, quiet, test } from './fixtures'
import {
  PASSWORD,
  addPerson,
  heading,
  makeAccount,
  sees,
  shareWith,
  startFamily,
} from './shared-family'

// A new address each time: sign-in attempts are limited per address.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'cf-connecting-ip': randomBytes(8).toString('hex') })
})

/** The save button says the locked copy is online. */
const keptOnServer = (page: Page) =>
  expect(page.getByRole('button', { name: 'Saved everywhere' })).toBeVisible({ timeout: 30_000 })

const deleteDatabase = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        localStorage.clear()
        sessionStorage.clear()
        const request = indexedDB.deleteDatabase('tawi')
        request.onsuccess = request.onblocked = request.onerror = () => resolve()
      }),
  )

/** The phone is lost: nothing it stored is left, and it is not signed in. */
const wipe = async (page: Page) => {
  await quiet(page)
  // Leaving the app ends its database connection and any save it still has queued, which would
  // otherwise recreate the database after it is deleted.
  await navigate(page, '/favicon.svg')
  await deleteDatabase(page)
  await navigate(page, '/welcome')
  await expect(page.getByRole('link', { name: 'Start my family' })).toBeVisible()
  await quiet(page)
  await page.context().clearCookies()
}

const lockWithPassword = async (page: Page, password = PASSWORD) => {
  await heading(page, 'Lock this phone')
  const instead = page.getByRole('button', { name: 'Use a password instead' })
  await expect(instead.or(page.getByLabel('Choose a password'))).toBeVisible()
  if (await instead.isVisible()) await instead.click()
  await page.getByLabel('Choose a password').fill(password)
  await page.getByRole('button', { name: 'Continue' }).click()
}

test('a private family comes back from the recovery page, with no backup file', async ({
  page,
}) => {
  test.slow()
  const words = await startFamily(page, 'Amina', 'Baraka')
  await keptOnServer(page)

  await wipe(page)
  await navigate(page, '/recover/page')
  await page.getByLabel('Or type the 24 words').fill(words)
  await page.getByRole('button', { name: 'Continue' }).click()
  await lockWithPassword(page, 'a different phone password')

  await heading(page, /Amina/)
  await sees(page, 'Baraka')
  // It is the live family: a change made here is kept too.
  await addPerson(page, 'Chege')
  await keptOnServer(page)
  await sees(page, 'Chege')
})

test('a shared family comes back with the password, and still syncs with the others @multi', async ({
  page,
  browser,
}) => {
  test.slow()
  const login = `${randomBytes(6).toString('hex')}@example.org`
  await startFamily(page, 'Amina', 'Baraka', login)
  const wanjiru = await shareWith(page, browser, 'Wanjiru')
  await heading(wanjiru, /Amina/)
  await addPerson(wanjiru, 'Chege')
  await sees(page, 'Chege')
  await keptOnServer(page)

  await wipe(page)
  await navigate(page, '/sign-in')
  await page.getByLabel('Phone number or email').fill(login)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in with password' }).click()

  // No backup and no old phone: the shared family opens, checked against the account's vault.
  await heading(page, /Amina/)
  await sees(page, 'Baraka')
  await sees(page, 'Chege')
  await go(page, '/family/share')
  await expect(page.getByRole('list', { name: 'Members' })).toContainText('Wanjiru')
  await expect(page.locator('.notice')).toHaveCount(0)

  await addPerson(page, 'Dalila')
  await sees(wanjiru, 'Dalila')
  await addPerson(wanjiru, 'Eshe')
  await sees(page, 'Eshe')
})

test('a family comes back with the passkey', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium has a virtual authenticator')
  test.slow()
  const session = await context.newCDPSession(page)
  await session.send('WebAuthn.enable')
  await session.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      hasPrf: true,
    },
  })
  await page.goto('/sign-up')
  await page.getByLabel('Your first name').fill('Amina')
  await page.getByRole('button', { name: 'Continue' }).click()
  await heading(page, 'Lock your family')
  await page.getByRole('button', { name: 'Use my fingerprint or face' }).click()
  await heading(page, 'Your recovery page')
  await page.getByRole('button', { name: 'Remind me later' }).click()
  await page.getByRole('button', { name: 'Add my name' }).click()
  await heading(page, /Amina/)
  await addPerson(page, 'Baraka')
  await keptOnServer(page)

  await wipe(page)
  await navigate(page, '/sign-in')
  await page.getByRole('button', { name: 'Use my fingerprint or face' }).click()
  await heading(page, /Amina/)
  await sees(page, 'Baraka')
})

test('an account with no family on the server asks for a backup file instead', async ({ page }) => {
  const login = `${randomBytes(6).toString('hex')}@example.org`
  await page.goto('/sign-up')
  await page.getByLabel('Your first name').fill('Amina')
  await page.getByRole('button', { name: 'Continue' }).click()
  await heading(page, 'Lock your family')
  const instead = page.getByRole('button', { name: 'Use a password instead' })
  await expect(instead.or(page.getByLabel('Choose a password'))).toBeVisible()
  if (await instead.isVisible()) await instead.click()
  await page.getByLabel('Phone number or email').fill(login)
  await page.getByLabel('Choose a password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Continue' }).click()
  await heading(page, 'Your recovery page')
  // The phone is lost on the recovery page, before the family is made.
  await wipe(page)
  await navigate(page, '/sign-in')
  await page.getByLabel('Phone number or email').fill(login)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in with password' }).click()
  await heading(page, 'Bring your family back')
  await expect(
    page.getByText('There is no family on our servers for this account yet'),
  ).toBeVisible()
})

test('a phone cleared while its last save is pending can still sign in again', async ({
  page,
  problems,
}) => {
  const login = `${randomBytes(6).toString('hex')}@example.org`
  const pending = '**/api/accounts/me/recovery-kit'
  await page.route(pending, async (route) => {
    await new Promise<void>((resolve) => setTimeout(resolve, 400))
    await route.continue()
  })
  await page.route('**/api/trees', (route) => route.abort())
  await page.goto('/sign-up')
  await makeAccount(page, 'Amina', login)
  // The save of the recovery page is still queued: clearing the site's data now deletes the
  // database under it, and the app writes one row back.
  await deleteDatabase(page)
  await page.unroute(pending)
  await navigate(page, '/welcome')
  await expect(page.getByRole('link', { name: 'Start my family' })).toBeVisible()
  await quiet(page)
  await page.context().clearCookies()
  await navigate(page, '/sign-in')
  await page.getByLabel('Phone number or email').fill(login)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in with password' }).click()
  await heading(page, 'Bring your family back')
  // The refused family upload is reported by the browser, as intended.
  problems.splice(0, problems.length, ...problems.filter((p) => !p.includes('/api/trees')))
})
