/** A shared family raises no warning when nothing is wrong, even after locking and opening again. */
import { go } from './family-data'
import { expect, test } from './fixtures'
import { addPerson, heading, lockAndOpen, sees, shareWith, startFamily } from './shared-family'

test('locking and opening again leaves no warning on either phone', async ({ page, browser }) => {
  test.slow()
  await startFamily(page, 'Amina', 'Baraka')
  const other = await shareWith(page, browser, 'Wanjiru')
  await heading(other, /Amina/)
  await sees(other, 'Baraka')
  await addPerson(other, 'Chege')
  await sees(page, 'Chege')

  for (const name of ['Gathoni', 'Hawa']) {
    await lockAndOpen(other)
    await heading(other, /Amina/)
    await addPerson(other, name)
    await sees(page, name)
  }
  for (const phone of [page, other]) {
    await go(phone, '/family/share')
    await expect(phone.getByRole('list', { name: 'Members' })).toBeVisible()
    await expect(phone.locator('.notice')).toHaveCount(0)
  }
})
