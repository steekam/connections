/** Two phones: an owner invites a relative, lets them in, both edit, and the relative is removed. */
import { go, lock } from './family-data'
import { expect, test } from './fixtures'
import {
  addPerson,
  heading,
  makeAccount,
  notInIt,
  PASSWORD,
  phone,
  sees,
  shareWith,
  startFamily,
} from './shared-family'

test('invite, approve, sync both ways, then remove @multi', async ({ page, browser }) => {
  test.slow()
  await page.goto('/sign-up')
  await makeAccount(page, 'Amina')
  await heading(page, 'Add your name')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await heading(page, /Amina/)
  await addPerson(page, 'Baraka')

  // The first invite can only be for a second keeper.
  await go(page, '/family/share')
  await expect(page.getByRole('heading', { name: 'First, choose a second keeper' })).toBeVisible()
  // The member list arrives a moment later and moves the button.
  await expect(page.getByRole('list', { name: 'Members' })).toBeVisible({ timeout: 30_000 })
  await page.getByLabel('Their name').fill('Wanjiru')
  await page.getByRole('button', { name: 'Make an invite' }).click()
  const link = (await page.getByTestId('invite-link').textContent({ timeout: 30_000 }))!.trim()
  const whatsapp = decodeURIComponent(
    (await page.getByRole('link', { name: 'Send by WhatsApp' }).getAttribute('href'))!,
  )
  expect(whatsapp).toMatch(/Amina invites you to join .+ on Tawi\. Open this link: /)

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
  // Home tells the keeper that someone is waiting.
  await go(page, '/')
  const waiting = page.getByRole('region', { name: 'Wanjiru wants to join' })
  await expect(waiting).toContainText('Call them and check the numbers.', { timeout: 30_000 })
  await waiting.getByRole('link', { name: 'Check and let them in' }).click()
  await page.getByRole('button', { name: 'The numbers match, let them in' }).click()
  await expect(page.getByRole('list', { name: 'Members' })).toContainText('Wanjiru', {
    timeout: 30_000,
  })

  // The tree arrives, the newcomer says who they are, and edits travel both ways.
  await heading(other, 'Which one is you?')
  await other.getByRole('link', { name: /^Baraka/ }).click()
  await expect(other.locator('.chart-card[data-me]')).toContainText('Baraka')
  await heading(other, /Amina/)
  await sees(other, 'Baraka')
  await addPerson(other, 'Chege')
  await sees(page, 'Chege')
  await addPerson(page, 'Dalila')
  await sees(other, 'Dalila')

  // Locking and opening again keeps the shared family in step.
  await lock(other)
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

test('another keeper lets a relative in by the numbers they read out @multi', async ({
  page,
  browser,
}) => {
  test.slow()
  const amina = await phone(browser)
  await startFamily(amina, 'Amina', 'Baraka')
  const wanjiru = await shareWith(amina, browser, 'Wanjiru')
  await go(amina, '/family')
  await go(amina, '/family/share')
  await amina.getByLabel('Their name').fill('Chege')
  await amina.getByRole('radio', { name: 'Only look' }).click()
  await amina.getByRole('button', { name: 'Make an invite' }).click()
  const link = (await amina.getByTestId('invite-link').textContent({ timeout: 30_000 }))!.trim()
  await amina.context().close()

  const chege = page
  await chege.goto(link)
  await chege.getByRole('link', { name: 'Create my account' }).click()
  await makeAccount(chege, 'Chege')
  await heading(chege, 'You are invited')
  await chege.getByRole('button', { name: 'Ask to join' }).click()
  const code = (await chege.getByTestId('safety-code').textContent({ timeout: 30_000 }))!.trim()

  await go(wanjiru, '/')
  const notice = wanjiru.getByRole('region', { name: 'Chege wants to join: can only look' })
  await notice.getByRole('link', { name: 'Check and let them in' }).click({ timeout: 45_000 })
  const card = wanjiru.getByRole('region', { name: 'Chege wants to join' })
  await expect(card).toContainText('An invite for Chege was used.', { timeout: 30_000 })
  await expect(card).toContainText('Can only look')
  await expect(wanjiru.locator('body')).not.toContainText(code)

  const numbers = card.getByLabel('The safety numbers they read to you')
  await numbers.fill(code.slice(0, -1) + ((Number(code.at(-1)) + 1) % 10))
  await card.getByRole('button', { name: 'Let them in' }).click()
  await expect(card.getByRole('alert')).toContainText('Those numbers do not match.')
  // Long enough for Chege's phone to ask again.
  await chege.waitForResponse((r) => r.url().endsWith('/redemptions') && r.ok())
  await expect(chege.getByRole('heading', { name: 'Waiting for them to let you in' })).toBeVisible()

  await numbers.fill(code.replaceAll(' ', ''))
  await card.getByRole('button', { name: 'Let them in' }).click()
  await expect(card).toBeHidden({ timeout: 30_000 })
  await expect(
    wanjiru
      .getByRole('list', { name: 'Members' })
      .getByRole('listitem')
      .filter({ hasText: 'Chege' }),
  ).toContainText('Can only look', { timeout: 30_000 })
  await notInIt(chege)
  await sees(chege, 'Baraka')
  await wanjiru.context().close()
})
