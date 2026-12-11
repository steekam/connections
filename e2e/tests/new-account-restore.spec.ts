/** A backup restored under a new account, by someone who lost the old one. */
import { test } from './fixtures'
import {
  heading,
  linkSecondPhone,
  makeAccount,
  noShareSheet,
  phone,
  restoreFrom,
  saveBackup,
  sees,
  startFamily,
  fakeCamera,
} from './shared-family'

test('a family restored under a new account reaches the server @multi', async ({
  page,
  browser,
}) => {
  test.slow()
  await page.addInitScript(noShareSheet)
  const words = await startFamily(page, 'Kamau', 'Mama')
  const file = await saveBackup(page)

  const fresh = await phone(browser)
  await fresh.addInitScript(fakeCamera)
  await fresh.goto('/sign-up')
  await makeAccount(fresh, 'Kamau')
  await heading(fresh, 'Add your name')
  await restoreFrom(fresh, file, words)
  await heading(fresh, /Kamau/)
  await sees(fresh, 'Mama')

  // A second phone of the new account can only have the family from the server.
  const second = await linkSecondPhone(fresh, browser)
  await sees(second, 'Mama')
})
