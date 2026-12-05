/** Two phones: an owner invites a relative, lets them in, both edit, and the relative is removed. */
import { go } from './family-data'
import { expect, test } from './fixtures'
import { addPerson, heading, makeAccount, PASSWORD, phone, sees } from './shared-family'

test('invite, approve, sync both ways, then remove @multi', async ({ page, browser }) => {
  test.slow()
  await page.goto('/sign-up')
  await makeAccount(page, 'Amina')
  await heading(page, 'Let’s start with you')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await heading(page, /Amina/)
  await addPerson(page, 'Baraka')

  // The first invite can only be for a second keeper.
  await go(page, '/family/share')
  await expect(page.getByRole('heading', { name: 'First, choose a second keeper' })).toBeVisible()
  await page.getByLabel('Their name').fill('Wanjiru')
  await page.getByRole('button', { name: 'Make an invite' }).click()
  const link = (await page.getByTestId('invite-link').textContent({ timeout: 30_000 }))!.trim()

  const other = await phone(browser)
  const problems: string[] = []
  other.on('pageerror', (error) => problems.push(String(error)))
  await other.goto(link)
  await expect(other.getByText('has asked you to join')).toBeVisible({ timeout: 30_000 })
  await other.getByRole('link', { name: 'Create my account' }).click()
  await makeAccount(other, 'Wanjiru')
  await heading(other, 'You are invited')
  await other.getByRole('button', { name: 'Ask to join' }).click()
  const code = (await other.getByTestId('safety-code').textContent({ timeout: 30_000 }))!.trim()
  expect(code.replaceAll(' ', '')).toMatch(/^\d{30}$/)

  await expect(page.getByTestId('safety-code')).toHaveText(code, { timeout: 30_000 })
  await page.getByRole('button', { name: 'The numbers match, let them in' }).click()
  await expect(page.getByRole('list', { name: 'Members' })).toContainText('Wanjiru', {
    timeout: 30_000,
  })

  // The tree arrives, and edits travel both ways.
  await heading(other, /Amina/)
  await sees(other, 'Baraka')
  await addPerson(other, 'Chege')
  await sees(page, 'Chege')
  await addPerson(page, 'Dalila')
  await sees(other, 'Dalila')

  // Locking and opening again keeps the shared family in step.
  await go(other, '/me')
  await other.getByRole('button', { name: 'Lock Tawi' }).press('Enter')
  await other.getByLabel('Your password').fill(PASSWORD)
  await other.getByRole('button', { name: 'Open', exact: true }).click()
  await heading(other, /Amina/)
  await addPerson(other, 'Gathoni')
  await sees(page, 'Gathoni')

  // Removal: what the removed relative changes afterwards reaches nobody.
  await go(page, '/family/share')
  await page.getByRole('button', { name: 'Take Wanjiru out' }).click()
  await page.getByRole('button', { name: 'Yes, take Wanjiru out' }).click()
  await expect(page.getByRole('list', { name: 'Members' })).not.toContainText('Wanjiru', {
    timeout: 30_000,
  })
  await expect(other.getByRole('button', { name: 'No longer shared with you' })).toBeVisible({
    timeout: 30_000,
  })
  await addPerson(other, 'Eshe')
  await addPerson(page, 'Faraji')
  await go(page, '/search')
  await page.getByRole('searchbox').fill('Eshe')
  await expect(page.getByRole('link', { name: /Eshe/ })).toHaveCount(0)
  await go(other, '/search')
  await other.getByRole('searchbox').fill('Faraji')
  await expect(other.getByRole('link', { name: /Faraji/ })).toHaveCount(0)
  expect(problems).toEqual([])
})
