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
  await heading(page, 'Add your name')
  await expect(page.getByRole('switch', { name: 'Simple mode' })).toBeVisible()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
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
