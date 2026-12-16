/**
 * Trusted people bring a family back: set up, ask on a new phone, answer, stop, remove.
 * The feature is off in the default build. Run these against a build made with the flag:
 *   env TAWI_TRUSTED_RECOVERY=1 mise run build && env TAWI_TRUSTED_RECOVERY=1 mise run test:e2e:run
 */
import { randomBytes } from 'node:crypto'
import type { Browser, Page } from 'flashwright/test'
import { go } from './family-data'
import { expect, test } from './fixtures'
import { PASSWORD, addPerson, heading, makeAccount, phone, startFamily } from './shared-family'

const flagOn = process.env['TAWI_TRUSTED_RECOVERY'] === '1'
const flagged = flagOn ? test : test.skip

const text = async (page: Page, id: string) =>
  (await page.getByTestId(id).first().textContent({ timeout: 30_000 }))!.trim()

const trustedFamily = async (page: Page, browser: Browser) => {
  const login = `${randomBytes(6).toString('hex')}@example.org`
  // The wait is the owner's own choice, signed into every share. A test shortens it.
  await page.addInitScript(() => localStorage.setItem('tawi-test-recovery-delay', '6'))
  await startFamily(page, 'Amina', 'Baraka', login)
  const names = ['Wanjiru', 'Chege', 'Dalila']
  const helpers: Page[] = []
  for (const name of names) {
    // The owner's numbers are shown while the card is open: read them before the card goes.
    await go(page, '/me/people/add')
    await page.getByLabel('Their name').fill(name)
    await page.getByRole('button', { name: 'Make a link for them' }).click()
    await expect(page).toHaveURL((url) => url.pathname === '/me/people')
    const link = await text(page, 'helper-link')
    const code = await text(page, 'helper-code')
    const helper = await phone(browser)
    await helper.goto(link)
    await helper.getByRole('link', { name: 'Create my account' }).click()
    await makeAccount(helper, name, undefined, { start: false })
    await heading(helper, 'Be someone’s helper')
    await helper.getByLabel('The code they tell you on the phone').fill(code)
    await helper.getByRole('button', { name: 'Continue' }).click()
    const theirs = await text(helper, 'safety-code')
    await page.getByLabel(`The numbers ${name} reads to you`).fill(theirs)
    const mine = await text(page, 'my-safety-numbers')
    await page.getByRole('button', { name: 'Check the numbers' }).click()
    await helper.getByLabel('The numbers they read to you').fill(mine)
    await helper.getByRole('button', { name: 'Check the numbers' }).click()
    await expect(helper.getByText('You are one of their trusted people')).toBeVisible({
      timeout: 30_000,
    })
    helpers.push(helper)
  }
  await page.getByRole('button', { name: 'Make it official' }).click()
  for (const helper of helpers) await go(helper, '/helping')
  await expect(page.getByTestId('set-status')).toContainText('3 of 3 have said yes', {
    timeout: 60_000,
  })
  return { login, helpers }
}

/** The new phone asks, and returns the six words it shows. */
const askFromNewPhone = async (browser: Browser, login: string) => {
  const fresh = await phone(browser)
  await fresh.goto('/recover/people')
  await fresh.getByLabel('Your phone number or email').fill(login)
  await fresh.getByRole('button', { name: 'Ask my trusted people' }).click()
  const words = await text(fresh, 'request-words')
  await fresh.getByRole('link', { name: 'I have called them' }).click()
  return { fresh, words }
}

/** A helper hears the words by phone, answers, and returns the eight words to read back. */
const answer = async (helper: Page, words: string) => {
  await go(helper, '/helping')
  await helper
    .getByRole('link', { name: /asked for your help to get back in/ })
    .first()
    .click()
  await helper.getByLabel('The six words they read you').fill(words)
  const yes = helper.getByRole('button', { name: /Yes, this is/ })
  await expect(yes).toBeEnabled({ timeout: 30_000 })
  await yes.click()
  return text(helper, 'identity-words')
}

flagged('two of three trusted people bring the family back @multi', async ({ page, browser }) => {
  test.setTimeout(420_000)
  const { login, helpers } = await trustedFamily(page, browser)
  const { fresh, words } = await askFromNewPhone(browser, login)
  const first = await answer(helpers[0]!, words)
  const second = await answer(helpers[1]!, words)

  await expect(fresh.getByText('Two people said yes')).toBeVisible({ timeout: 90_000 })
  await fresh.getByLabel('Eight words from the first person').fill(first)
  await fresh.getByLabel('Eight words from the second person').fill(second)
  const instead = fresh.getByRole('button', { name: 'Use a password instead' })
  await expect(instead.or(fresh.getByLabel('Choose a password'))).toBeVisible()
  if (await instead.isVisible()) await instead.click()
  await fresh.getByLabel('Choose a password').fill(PASSWORD)
  await fresh.getByRole('button', { name: 'Continue' }).click()
  await heading(fresh, /Amina/)
  await expect(fresh.getByText('Baraka').first()).toBeVisible({ timeout: 30_000 })

  // The old set is gone: a helper no longer holds a piece for Amina.
  await go(helpers[0]!, '/me')
  await go(helpers[0]!, '/helping')
  await expect(helpers[0]!.getByText('People you help')).toHaveCount(0, { timeout: 30_000 })
})

flagged(
  'one answer is not enough, and the owner stops a request @multi',
  async ({ page, browser }) => {
    test.setTimeout(420_000)
    const { login, helpers } = await trustedFamily(page, browser)
    const { fresh, words } = await askFromNewPhone(browser, login)
    await answer(helpers[0]!, words)
    // Longer than the wait: still only one of two.
    await page.waitForTimeout(9_000)
    await expect(fresh.getByTestId('progress')).toContainText('1 of 2', { timeout: 30_000 })
    await expect(fresh.getByText('Two people said yes')).toHaveCount(0)

    await expect(page.getByText('Someone asked to get into your family')).toBeVisible({
      timeout: 90_000,
    })
    await page.getByRole('button', { name: 'Stop this' }).click()
    await expect(fresh.getByText('This request was stopped')).toBeVisible({ timeout: 60_000 })
  },
)

flagged('a person taken out stops holding a piece @multi', async ({ page, browser }) => {
  test.setTimeout(420_000)
  const { helpers } = await trustedFamily(page, browser)
  await go(page, '/me/people')
  await page.getByRole('button', { name: 'Take Chege out' }).click()
  await page.getByRole('button', { name: 'Yes, take Chege out' }).click()
  await expect(page.getByRole('button', { name: 'Take Chege out' })).toHaveCount(0, {
    timeout: 30_000,
  })
  await go(helpers[1]!, '/me')
  await go(helpers[1]!, '/helping')
  await expect(helpers[1]!.getByText('People you help')).toHaveCount(0, { timeout: 30_000 })
})

flagged('Ways back in shows three ways and the one next step', async ({ page }) => {
  test.slow()
  await startFamily(page, 'Amina', 'Baraka')
  await go(page, '/me/ways')
  await expect(page.getByTestId('ways-summary')).toHaveText('Your family is safe', {
    timeout: 30_000,
  })
  await expect(page.getByTestId('way-page')).toHaveAttribute('data-done', 'true')
  await expect(page.getByTestId('way-everywhere')).toHaveAttribute('data-done', 'true')
  // Offered only once the family has a few people.
  await expect(page.getByTestId('way-people')).toHaveCount(0)
  await addPerson(page, 'Chege')
  await go(page, '/me/ways')
  await expect(page.getByTestId('way-people')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Choose people I trust' })).toBeVisible()
  await expect(page.getByText('More ways')).toHaveCount(0)
})

test('with the flag off, Ways back in has no People I trust and the helper route is gone', async ({
  page,
}) => {
  test.skip(flagOn, 'The default build only')
  test.slow()
  await startFamily(page, 'Amina', 'Baraka')
  for (const name of ['Chege', 'Wanjiru', 'Dalila', 'Njeri', 'Otieno']) await addPerson(page, name)
  await go(page, '/me/ways')
  await expect(page.getByTestId('ways-summary')).toHaveText('Your family is safe', {
    timeout: 30_000,
  })
  await expect(page.getByTestId('way-page')).toBeVisible()
  await expect(page.getByTestId('way-everywhere')).toContainText('sign in with your password and')
  await expect(page.getByTestId('way-people')).toHaveCount(0)
  await expect(page.getByText('People I trust')).toHaveCount(0)
  await go(page, '/')
  await expect(page.getByText('Choose people I trust')).toHaveCount(0)
  await go(page, '/h')
  await expect(page.getByRole('heading', { level: 1, name: 'Be someone’s helper' })).toHaveCount(0)
})
