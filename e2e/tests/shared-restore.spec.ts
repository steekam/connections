/** A backup restored over a family that has been shared adds what is missing and nothing else. */
import { go } from './family-data'
import { expect, test } from './fixtures'
import {
  addPerson,
  fakeCamera,
  heading,
  linkSecondPhone,
  makeAccount,
  noShareSheet,
  phone,
  restoreFrom,
  saveBackup,
  sees,
  shareWith,
  startFamily,
} from './shared-family'

test('a backup with someone the shared family lacks adds them once, and nobody else @multi', async ({
  page,
  browser,
  problems,
}) => {
  test.slow()
  await page.addInitScript(fakeCamera)
  await page.addInitScript(noShareSheet)
  const words = await startFamily(page, 'Amina', 'Baraka')
  const wanjiru = await shareWith(page, browser, 'Wanjiru')
  await heading(wanjiru, /Amina/)
  await sees(wanjiru, 'Baraka')
  const second = await linkSecondPhone(page, browser, 'Amina')
  await heading(second, /Amina/)
  await sees(second, 'Baraka')

  // Amina's phone is offline when it makes a change and saves a backup of it. The backup screen is
  // opened once first: this test is not about whether its code was stored for offline use in time.
  await go(page, '/me/export')
  await expect(page.getByText('Your recovery page opens it.')).toBeVisible({ timeout: 30_000 })
  await page.context().setOffline(true)
  await addPerson(page, 'Zawadi')
  const file = await saveBackup(page)

  // The second phone has never heard of Zawadi, and takes the backup.
  await restoreFrom(second, file, words)
  await expect(second.locator('.toast').getByText('Added 1 person from the backup.')).toBeVisible({
    timeout: 30_000,
  })
  await sees(second, 'Zawadi')
  await sees(wanjiru, 'Zawadi')

  // When Amina's phone is back, her own copy of the change meets the restored one: one Zawadi.
  await page.context().setOffline(false)
  // Going offline on purpose makes the browser report the requests that could not be sent.
  const offline = /ERR_INTERNET_DISCONNECTED|WebKit encountered an internal error/
  problems.splice(0, problems.length, ...problems.filter((p) => !offline.test(p)))
  await expect(async () => {
    await go(page, '/family/share')
    await expect(page.getByRole('list', { name: 'Members' })).toContainText('Wanjiru')
    await expect(page.locator('.notice')).toHaveCount(0)
  }).toPass({ timeout: 30_000 })
  for (const who of [page, wanjiru, second]) {
    await go(who, '/search')
    await who.getByRole('searchbox').fill('Zawadi')
    await expect(who.getByRole('link', { name: /Zawadi/ })).toHaveCount(1, { timeout: 30_000 })
  }

  // Restoring the same backup again changes nothing.
  await restoreFrom(second, file, words)
  await expect(
    second.getByText('Everything in this backup is already in your family.'),
  ).toBeVisible({ timeout: 30_000 })
})

test('a backup of another family is refused, and the shared family stays as it was @multi', async ({
  page,
  browser,
}) => {
  test.slow()
  await page.addInitScript(noShareSheet)
  await startFamily(page, 'Amina', 'Baraka')
  await shareWith(page, browser, 'Wanjiru')

  const stranger = await phone(browser)
  await stranger.addInitScript(noShareSheet)
  await stranger.goto('/sign-up')
  const strangerWords = await makeAccount(stranger, 'Neema')
  await heading(stranger, 'Add your name')
  await stranger.getByRole('button', { name: 'Save', exact: true }).click()
  await heading(stranger, /Neema/)
  await addPerson(stranger, 'Ouma')
  const file = await saveBackup(stranger)

  await restoreFrom(page, file, strangerWords)
  await expect(page.locator('.problem')).toContainText('This backup is of another family')
  await sees(page, 'Baraka')
  await go(page, '/search')
  await page.getByRole('searchbox').fill('Ouma')
  await expect(page.getByRole('link', { name: /Ouma/ })).toHaveCount(0)
})
