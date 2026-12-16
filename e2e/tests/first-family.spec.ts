/** A first visit: the welcome page, then the tree with a hint for the first family. */
import { go } from './family-data'
import { expect, test } from './fixtures'
import { heading, makeAccount } from './shared-family'

test('a visitor with no account starts at the welcome page', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/welcome$/)
  await page.getByRole('link', { name: 'Start my family' }).click()
  await heading(page, 'Create your account')
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Saved on this phone' })).toHaveCount(0)
})

test('a first family is guided on the tree, and children are added in a row', async ({ page }) => {
  await page.goto('/sign-up')
  await makeAccount(page, 'Wanjiru')
  await expect(page).toHaveURL(/\/family\/tree$/)
  const me = page.locator('.chart-card[data-me]')
  await expect(me).toHaveAttribute('aria-pressed', 'true')
  const hint = page.locator('.tree-guide')
  await expect(hint).toContainText('add your mother and father')
  // The hint takes room from the tree, so the panel under it leaves out a button.
  const branch = page.getByRole('button', { name: 'Focus on this branch' })
  await expect(page.getByRole('link', { name: 'Open page' })).toBeVisible()
  await expect(branch).toHaveCount(0)

  await page.getByRole('link', { name: 'Add a parent of Wanjiru' }).click()
  await page.getByRole('radio', { name: 'Father' }).click()
  await page.getByRole('textbox', { name: 'First name' }).fill('Kamau')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.chart-card', { hasText: 'Kamau' })).toBeVisible()
  await expect(hint).toContainText('add your mother and father')
  await me.dispatchEvent('click')
  await page.getByRole('button', { name: 'Add a parent of Wanjiru' }).click()
  await page.getByRole('textbox', { name: 'First name' }).fill('Njeri')
  await page.getByRole('radio', { name: /^Yes, with Kamau/ }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(hint).toContainText('more than one wife')

  await page.locator('.chart-card', { hasText: 'Kamau' }).dispatchEvent('click')
  await page.getByRole('link', { name: 'Open page' }).click()
  await page.getByRole('button', { name: 'Add a relative' }).click()
  await page.getByRole('link', { name: 'A child' }).click()
  const first = page.getByRole('textbox', { name: 'First name' })
  for (const child of ['Otieno', 'Achieng']) {
    await first.fill(child)
    await page.getByRole('button', { name: 'Save and add another' }).click()
    await expect(first).toHaveValue('')
  }

  await go(page, '/family/tree')
  await expect(hint).toContainText('Save and add another')
  await hint.getByRole('button', { name: 'Not now' }).click()
  await expect(hint).toHaveCount(0)
  await me.dispatchEvent('click')
  await expect(branch).toBeVisible()
})

test('sign-up asks one first name, sex and Simple mode, then opens the tree', async ({ page }) => {
  await page.goto('/sign-up')
  await expect(page.getByRole('textbox')).toHaveCount(1)
  await expect(page.getByRole('radio')).toHaveCount(2)
  await expect(page.getByRole('switch', { name: 'Simple mode' })).toBeVisible()
  await makeAccount(page, 'Wanjiru', undefined, { sex: 'Female' })
  await expect(page).toHaveURL(/\/family\/tree$/)
  // The first spouse is worded by the sex given at sign-up.
  await go(page, '/family/tree')
  await page.getByRole('link', { name: 'Open page' }).click()
  await page.getByRole('button', { name: 'Add a relative' }).click()
  await page.getByRole('link', { name: 'A husband, wife or partner' }).click()
  await heading(page, 'Add Wanjiru’s husband')
})

test('Simple mode chosen at sign-up lands on the person page', async ({ page }) => {
  await page.goto('/sign-up')
  await makeAccount(page, 'Wanjiru', undefined, { simple: true })
  await expect(page).toHaveURL(/\/family\/person\//)
})

test('adding a relative asks for a name, sex and whether they died', async ({ page }) => {
  await page.goto('/sign-up')
  await makeAccount(page, 'Wanjiru')
  await go(page, '/family/add/new')
  for (const name of ['First name', 'Family name']) {
    await expect(page.getByRole('textbox', { name })).toBeVisible()
  }
  await expect(page.getByRole('textbox')).toHaveCount(2)
  await expect(page.getByRole('radio')).toHaveCount(2)
  await expect(page.getByRole('switch', { name: 'They have died' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Year born' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Add a year, if you know it' })).toBeVisible()
  for (const gone of ['Who told you this?', 'Clan', 'Where they were born', 'Other names']) {
    await expect(page.getByText(gone, { exact: true })).toHaveCount(0)
  }
})
