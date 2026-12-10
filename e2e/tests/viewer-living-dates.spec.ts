/** What someone who may only look is told about a living relative's dates. */
import { go } from './family-data'
import { expect, test } from './fixtures'
import { heading, makeAccount, notInIt, phone, shareWith, startFamily } from './shared-family'

const HIDDEN = 'Only people who can make changes see a living relative’s dates.'

test('a viewer never sees when a living relative was born @multi', async ({ page, browser }) => {
  test.slow()
  await startFamily(page, 'Amina', 'Baraka')
  await go(page, '/search')
  await page.getByRole('searchbox').fill('Baraka')
  await page
    .getByRole('link', { name: /Baraka/ })
    .first()
    .click()
  await heading(page, 'Baraka')
  const baraka = new URL(page.url()).pathname
  await go(page, `${baraka}/edit`)
  await page.getByRole('radio', { name: 'Living', exact: true }).click()
  await page.getByLabel('Year born').fill('1990')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Born 1990')).toBeVisible()
  const wanjiru = await shareWith(page, browser, 'Wanjiru')

  await go(page, '/family')
  await go(page, '/family/share')
  await page.getByLabel('Their name').fill('Chege')
  await page.getByRole('radio', { name: 'Only look' }).click()
  await page.getByRole('button', { name: 'Make an invite' }).click()
  const link = (await page.getByTestId('invite-link').textContent({ timeout: 30_000 }))!.trim()
  const chege = await phone(browser)
  await chege.goto(link)
  await chege.getByRole('link', { name: 'Create my account' }).click()
  await makeAccount(chege, 'Chege')
  await heading(chege, 'You are invited')
  await chege.getByRole('button', { name: 'Ask to join' }).click()
  const code = (await chege.getByTestId('safety-code').textContent({ timeout: 30_000 }))!.trim()
  await expect(page.getByTestId('safety-code')).toHaveText(code, { timeout: 30_000 })
  await page.getByRole('button', { name: 'The numbers match, let them in' }).click()
  await notInIt(chege)
  await expect(chege.getByText(/^You can look\./)).toBeVisible({ timeout: 30_000 })

  await go(chege, baraka)
  await heading(chege, 'Baraka')
  await expect(chege.getByText(HIDDEN)).toBeVisible({ timeout: 30_000 })
  await expect(chege.getByText('No dates or places yet.')).toHaveCount(0)
  await expect(chege.locator('body')).not.toContainText('1990')

  await go(wanjiru, baraka)
  await heading(wanjiru, 'Baraka')
  await expect(wanjiru.getByText('Born 1990')).toBeVisible({ timeout: 30_000 })
  await expect(wanjiru.getByText(HIDDEN)).toHaveCount(0)

  await chege.context().close()
  await wanjiru.context().close()
})
