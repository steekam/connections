/**
 * Three phones. Amina and Bob each keep a family that records the same grandfather, Baraka. Wanjiru
 * belongs to both. She proposes "same person", Amina approves for her family, and Wanjiru then asks
 * how Amina and Bob are related across the two families. A second run shows a decline.
 */
import { randomBytes } from 'node:crypto'
import type { Browser, Page } from 'flashwright/test'
import { addRelative, go } from './family-data'
import { expect, test } from './fixtures'
import { notInIt } from './shared-family'

const PASSWORD = 'mango tree by the river'

const phone = async (browser: Browser) => {
  const { baseURL, ignoreHTTPSErrors, viewport } = test.info().project.use
  const context = await browser.newContext({
    baseURL: baseURL!,
    ignoreHTTPSErrors: ignoreHTTPSErrors ?? false,
    viewport: viewport ?? null,
    extraHTTPHeaders: { 'cf-connecting-ip': randomBytes(8).toString('hex') },
  })
  context.setDefaultTimeout(30_000)
  return context.newPage()
}

const heading = (page: Page, name: string | RegExp) =>
  expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 30_000 })

const makeAccount = async (page: Page, name: string) => {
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

const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).click()

/** An account whose family holds the person and their grandfather Baraka Otieno (1920 to 1990). */
const keeper = async (page: Page, first: string) => {
  await page.goto('/sign-up')
  await makeAccount(page, first)
  await heading(page, 'Add your name')
  await page.getByRole('textbox', { name: 'First name' }).fill(first)
  await page.getByRole('textbox', { name: 'Family name' }).fill('Otieno')
  await page.getByRole('button', { name: 'More about you' }).click()
  await page.getByRole('radio', { name: 'Female' }).click()
  await save(page)
  await page.getByRole('link', { name: 'Open page' }).click()
  await addRelative(page, 'A parent')
  await page.getByRole('textbox', { name: 'First name' }).fill('Baraka')
  await page.getByRole('textbox', { name: 'Family name' }).fill('Otieno')
  await page.getByRole('radio', { name: 'Father' }).click()
  await page.getByText('More about them').click()
  await page.getByRole('radio', { name: 'Deceased' }).click()
  await page.getByRole('textbox', { name: 'Year born' }).fill('1920')
  await page.getByRole('textbox', { name: 'Year they died' }).fill('1990')
  await save(page)
  await heading(page, new RegExp(first))
}

/** The keeper invites a second keeper and lets them in; returns the newcomer's page. */
const letIn = async (owner: Page, guest: Page, name: string, fresh: boolean) => {
  await go(owner, '/family/share')
  // The member list arrives a moment later and moves the button.
  await expect(owner.getByRole('list', { name: 'Members' })).toBeVisible({ timeout: 30_000 })
  await owner.getByLabel('Their name').fill(name)
  await owner.getByRole('button', { name: 'Make an invite' }).click()
  const link = (await owner.getByTestId('invite-link').textContent({ timeout: 30_000 }))!.trim()
  await guest.goto(link)
  const password = guest.getByLabel('Your password')
  if (
    !fresh &&
    (await password.waitFor({ timeout: 15_000 }).then(
      () => true,
      () => false,
    ))
  ) {
    await password.fill(PASSWORD)
    await guest.getByRole('button', { name: 'Open', exact: true }).click()
  }
  await expect(guest.getByText('has asked you to join')).toBeVisible({ timeout: 30_000 })
  if (fresh) {
    await guest.getByRole('link', { name: 'Create my account' }).click()
    await makeAccount(guest, name)
  }
  await heading(guest, 'You are invited')
  await guest.getByRole('button', { name: 'Ask to join' }).click()
  const code = (await guest.getByTestId('safety-code').textContent({ timeout: 30_000 }))!.trim()
  await expect(owner.getByTestId('safety-code')).toHaveText(code, { timeout: 30_000 })
  await owner.getByRole('button', { name: 'The numbers match, let them in' }).click()
  await expect(owner.getByRole('list', { name: 'Members' })).toContainText(name, {
    timeout: 30_000,
  })
  await notInIt(guest)
}

/** Amina and Bob share a family each; Wanjiru joins Amina's, then Bob's, which stays open. */
const threeFamilies = async (browser: Browser, page: Page) => {
  await keeper(page, 'Amina')
  const bob = await phone(browser)
  await keeper(bob, 'Bob')
  const wanjiru = await phone(browser)
  await letIn(page, wanjiru, 'Wanjiru', true)
  await heading(wanjiru, /Amina/)
  await letIn(bob, wanjiru, 'Wanjiru', false)
  await heading(wanjiru, /Bob/)
  return { bob, wanjiru }
}

/** Asks Amina's family for news until its answer arrives; her phone sends it a moment later. */
const untilLinkSays = async (wanjiru: Page, text: string) => {
  await expect(async () => {
    await go(wanjiru, '/connections/families')
    await wanjiru.getByRole('button', { name: 'Update' }).first().click()
    await expect(wanjiru.getByRole('region', { name: 'Messages' })).toContainText('Up to date.', {
      timeout: 30_000,
    })
    await go(wanjiru, '/connections/links')
    await expect(wanjiru.getByText(text)).toBeVisible({ timeout: 5_000 })
  }).toPass({ timeout: 120_000, intervals: [2_000] })
}

/** The other family's phone sends its edits a moment after they are made, so ask again until Baraka shows. */
const proposeBaraka = async (wanjiru: Page) => {
  const match = wanjiru.getByRole('link', { name: /Baraka Otieno may be Baraka Otieno/ }).first()
  await expect(async () => {
    await go(wanjiru, '/connections/families')
    await wanjiru.getByRole('button', { name: 'Update' }).first().click()
    // The toast and the screen reader's announcer both carry the words.
    await expect(wanjiru.getByRole('region', { name: 'Messages' })).toContainText('Up to date.', {
      timeout: 30_000,
    })
    await go(wanjiru, '/connections/matches')
    await expect(match).toBeVisible({ timeout: 5_000 })
  }).toPass({ timeout: 120_000, intervals: [2_000] })
  // The matches are worked out again as families change, which can swallow a click.
  await expect(async () => {
    if (await match.isVisible()) await match.click()
    await expect(wanjiru.getByRole('heading', { level: 1, name: 'Same person?' })).toBeVisible()
  }).toPass({ timeout: 30_000 })
}

test('propose, approve in the other family, then ask across both @multi', async ({
  page,
  browser,
}) => {
  test.slow()
  const { wanjiru } = await threeFamilies(browser, page)

  await proposeBaraka(wanjiru)
  await wanjiru.getByRole('button', { name: 'Yes, the same person' }).click()
  await expect(wanjiru.getByText('Sent. Both families must agree before it counts.')).toBeVisible()
  await go(wanjiru, '/connections/links')
  await expect(wanjiru.getByText('One family agreed. The other has not answered yet')).toBeVisible()

  await go(page, '/connections/approvals')
  await expect(page.getByText(/is the same person as/)).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Yes, the same person' }).click()
  await expect(page.getByText('Linked.')).toBeVisible()

  await untilLinkSays(wanjiru, 'Both families agreed')

  await go(wanjiru, '/connections/finder')
  for (const [label, name] of [
    ['First person', 'Amina'],
    ['Second person', 'Bob'],
  ] as const) {
    const change = wanjiru
      .getByRole('region', { name: label })
      .getByRole('button', { name: /Choose a person|Change/ })
    if (await change.count()) await change.click()
    await wanjiru.getByRole('searchbox').fill(name)
    await wanjiru
      .getByRole('link', { name: new RegExp(name) })
      .first()
      .click()
  }
  await expect(wanjiru.locator('.verdict')).toContainText(/sister|brother|sibling/, {
    timeout: 30_000,
  })
})
