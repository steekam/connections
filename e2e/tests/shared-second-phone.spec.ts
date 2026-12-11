/** A second phone of an account that holds a shared family gets the family, and syncs it. */
import { go } from './family-data'
import { expect, test } from './fixtures'
import {
  addPerson,
  fakeCamera,
  heading,
  linkSecondPhone,
  lockAndOpen,
  sees,
  shareWith,
  startFamily,
} from './shared-family'

test('a second phone linked by QR opens the shared family and syncs both ways @multi', async ({
  page,
  browser,
}) => {
  test.slow()
  await page.addInitScript(fakeCamera)
  await startFamily(page, 'Amina', 'Baraka')
  const wanjiru = await shareWith(page, browser, 'Wanjiru')
  await heading(wanjiru, /Amina/)
  await addPerson(wanjiru, 'Chege')
  await sees(page, 'Chege')

  const second = await linkSecondPhone(page, browser, 'Amina')
  const problems: string[] = []
  second.on('pageerror', (error) => problems.push(String(error)))
  // The family opens straight away: no backup to restore.
  await heading(second, /Amina/)
  await sees(second, 'Baraka')
  await sees(second, 'Chege')
  await go(page, '/me/devices')
  await expect(page.getByText('Another phone')).toBeVisible()

  // Edits travel from the new phone to the others, and back.
  await addPerson(second, 'Dalila')
  await sees(page, 'Dalila')
  await sees(wanjiru, 'Dalila')
  await addPerson(wanjiru, 'Eshe')
  await sees(second, 'Eshe')

  // And it stays after locking and opening again, with no warning.
  await lockAndOpen(second)
  await heading(second, /Amina/)
  await sees(second, 'Dalila')
  await go(second, '/family/share')
  await expect(second.getByRole('list', { name: 'Members' })).toContainText('Wanjiru')
  await expect(second.locator('.notice')).toHaveCount(0)
  expect(problems).toEqual([])
})
