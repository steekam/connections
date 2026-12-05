/** Helpers for tests with two phones on one shared family. */
import { randomBytes } from 'node:crypto'
import type { Browser, Page } from 'flashwright/test'
import { go } from './family-data'
import { expect, test } from './fixtures'

export const PASSWORD = 'mango tree by the river'

export const phone = async (browser: Browser) => {
  const { baseURL, ignoreHTTPSErrors, viewport } = test.info().project.use
  const context = await browser.newContext({
    baseURL: baseURL!,
    ignoreHTTPSErrors: ignoreHTTPSErrors ?? false,
    viewport: viewport ?? null,
    // A new address each time: sign-in attempts are limited per address.
    extraHTTPHeaders: { 'cf-connecting-ip': randomBytes(8).toString('hex') },
  })
  context.setDefaultTimeout(30_000)
  return context.newPage()
}

export const heading = (page: Page, name: string | RegExp) =>
  expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 30_000 })

/** From "Create your account" to the saved recovery page. */
export const makeAccount = async (page: Page, name: string) => {
  await page.getByLabel('Your first name').fill(name)
  await page.getByRole('button', { name: 'Continue' }).click()
  await heading(page, 'Lock your family')
  const instead = page.getByRole('button', { name: 'Use a password instead' })
  await expect(instead.or(page.getByLabel('Choose a password'))).toBeVisible()
  if (await instead.isVisible()) await instead.click()
  await page
    .getByLabel('Phone number or email')
    .fill(`${randomBytes(6).toString('hex')}@example.org`)
  await page.getByLabel('Choose a password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Continue' }).click()
  await heading(page, 'Your recovery page')
  await page.getByRole('switch', { name: 'I have printed or saved this page' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
}

export const addPerson = async (page: Page, name: string) => {
  await go(page, '/family/add/new')
  await page.getByLabel('First name').fill(name)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText(`Added ${name} to the family.`)).toBeVisible()
}

export const sees = async (page: Page, name: string) => {
  await go(page, '/family/list')
  await go(page, '/search')
  await page.getByRole('searchbox').fill(name)
  await expect(page.getByRole('link', { name: new RegExp(name) }).first()).toBeVisible({
    timeout: 30_000,
  })
}

/** A new account with a family and a first person, ready to be shared. */
export const startFamily = async (page: Page, name: string, relative: string) => {
  await page.goto('/sign-up')
  await makeAccount(page, name)
  await heading(page, 'Let’s start with you')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await heading(page, new RegExp(name))
  await addPerson(page, relative)
}

/** The owner invites a second keeper, who joins and is let in. Returns the new keeper's phone. */
export const shareWith = async (page: Page, browser: Browser, keeper: string) => {
  await go(page, '/family/share')
  await expect(page.getByRole('heading', { name: 'First, choose a second keeper' })).toBeVisible()
  await page.getByLabel('Their name').fill(keeper)
  await page.getByRole('button', { name: 'Make an invite' }).click()
  const link = (await page.getByTestId('invite-link').textContent({ timeout: 30_000 }))!.trim()

  const other = await phone(browser)
  await other.goto(link)
  await expect(other.getByText('has asked you to join')).toBeVisible({ timeout: 30_000 })
  await other.getByRole('link', { name: 'Create my account' }).click()
  await makeAccount(other, keeper)
  await heading(other, 'You are invited')
  await other.getByRole('button', { name: 'Ask to join' }).click()
  const code = (await other.getByTestId('safety-code').textContent({ timeout: 30_000 }))!.trim()
  await expect(page.getByTestId('safety-code')).toHaveText(code, { timeout: 30_000 })
  await page.getByRole('button', { name: 'The numbers match, let them in' }).click()
  await expect(page.getByRole('list', { name: 'Members' })).toContainText(keeper, {
    timeout: 30_000,
  })
  return other
}

export const lockAndOpen = async (page: Page) => {
  await go(page, '/me')
  await page.getByRole('button', { name: 'Lock Tawi' }).press('Enter')
  await page.getByLabel('Your password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Open', exact: true }).click()
}
