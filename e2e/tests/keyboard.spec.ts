import { expect, test } from './fixtures'

test.beforeEach(async ({ page }) => {
  await page.goto('/kit')
  await expect(page.getByRole('heading', { level: 1, name: 'UI kit' })).toBeVisible()
})

test('a sheet opens, holds focus, closes on Escape and gives focus back', async ({ page }) => {
  const opener = page.getByRole('button', { name: 'Open a sheet' })
  await opener.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Stop sharing with Achieng?' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator(':focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()
})

test('a menu opens, moves with the arrows and closes on Escape', async ({ page }) => {
  const trigger = page.getByRole('button', { name: 'Person actions' })
  await trigger.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Change' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Share' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('a switch toggles with Space', async ({ page }) => {
  const toggle = page.getByRole('switch', { name: 'Still living' })
  await toggle.focus()
  await page.keyboard.press('Space')
  await expect(toggle).toBeChecked()
  await page.keyboard.press('Space')
  await expect(toggle).not.toBeChecked()
})

test('arrows move between radio choices', async ({ page }) => {
  await page.getByRole('radio', { name: 'Born to him' }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('radio', { name: 'Adopted' })).toBeChecked()
})

test('arrows and Enter choose from a list', async ({ page }) => {
  const list = page.getByRole('listbox', { name: 'Who is the other parent?' })
  const wanjiku = list.getByRole('option', { name: 'Wanjiku' })
  const someoneElse = list.getByRole('option', { name: 'Someone else' })
  await wanjiku.focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(someoneElse).toHaveAttribute('aria-selected', 'true')
  await expect(wanjiku).toHaveAttribute('aria-selected', 'false')
})

test('arrows switch tabs', async ({ page }) => {
  await page.getByRole('tab', { name: 'List' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Tree' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('The family as a tree.')).toBeVisible()
})

test('Undo in the message takes back the change', async ({ page }) => {
  await page.getByRole('button', { name: 'Add Njeri' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Njeri is in the family.')).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Njeri is not added yet.')).toBeVisible()
})

test('a text field shows its error and a search can be cleared', async ({ page }) => {
  const year = page.getByRole('textbox', { name: 'Birth year' })
  await expect(year).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByText('Type a year, like 1945.')).toBeVisible()
  const search = page.getByRole('searchbox', { name: 'Find a relative' })
  await search.fill('Kamau')
  await page.getByRole('button', { name: 'Clear the search' }).click()
  await expect(search).toHaveValue('')
})
