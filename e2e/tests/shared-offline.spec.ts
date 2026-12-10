/** Two phones that both edit with no internet end with the same family. */
import type { Page } from 'flashwright/test'
import { go, written } from './family-data'
import { expect, test } from './fixtures'
import { addPerson, heading, PASSWORD, sees, shareWith, startFamily } from './shared-family'

// Going offline on purpose makes the browser report the requests that could not be sent.
const offline =
  /ERR_INTERNET_DISCONNECTED|WebKit encountered an internal error|^Failed to load resource|access control checks/

/** Opens each screen used offline once, so its code is loaded. Returns Baraka's address. */
const visitScreens = async (page: Page) => {
  await sees(page, 'Baraka')
  await page.getByRole('link', { name: /Baraka/ }).click()
  await expect(page).toHaveURL(/\/family\/person\//)
  const baraka = new URL(page.url()).pathname
  await go(page, `${baraka}/edit`)
  await expect(page.getByLabel('Clan', { exact: true })).toBeVisible({ timeout: 30_000 })
  await go(page, '/family/add/new')
  await expect(page.getByLabel('First name')).toBeVisible({ timeout: 30_000 })
  await go(page, '/family/list')
  return baraka
}

const changeBaraka = async (page: Page, baraka: string, field: string, value: string) => {
  await go(page, `${baraka}/edit`)
  await page.getByLabel(field, { exact: true }).fill(value)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page).toHaveURL((url) => url.pathname !== `${baraka}/edit`)
}

test('two phones that edit offline end with the same family @multi', async ({
  page,
  browser,
  problems,
}) => {
  test.slow()
  await startFamily(page, 'Amina', 'Baraka')
  let wanjiru = await shareWith(page, browser, 'Wanjiru')
  const wanjiruProblems: string[] = []
  const watch = (phone: Page) => {
    phone.on('pageerror', (error) => wanjiruProblems.push(String(error)))
    phone.on('console', (message) => {
      if (message.type() === 'error') wanjiruProblems.push(message.text())
    })
  }
  watch(wanjiru)
  await heading(wanjiru, /Amina/)
  const baraka = await visitScreens(page)
  expect(await visitScreens(wanjiru)).toBe(baraka)

  await wanjiru.waitForFunction(
    async () => {
      await navigator.serviceWorker.ready
      return navigator.serviceWorker.controller
    },
    null,
    { timeout: 30_000 },
  )

  await page.context().setOffline(true)
  await wanjiru.context().setOffline(true)

  await addPerson(page, 'Zawadi')
  await changeBaraka(page, baraka, 'Clan', 'Umoja')
  await addPerson(wanjiru, 'Juma')
  await changeBaraka(wanjiru, baraka, 'Year born', '1950')

  // Wanjiru closes the app and opens it again, still offline.
  await written(wanjiru)
  const context = wanjiru.context()
  await wanjiru.close()
  wanjiru = await context.newPage()
  watch(wanjiru)
  await wanjiru.goto('/')
  await wanjiru.getByLabel('Your password').fill(PASSWORD)
  await wanjiru.getByRole('button', { name: 'Open', exact: true }).click()
  await heading(wanjiru, /Amina/)
  await go(wanjiru, baraka)
  await expect(wanjiru.getByText('Born 1950')).toBeVisible()

  await page.context().setOffline(false)
  await wanjiru.context().setOffline(false)

  for (const [phone, other] of [
    [page, 'Wanjiru'],
    [wanjiru, 'Amina'],
  ] as const) {
    for (const name of ['Zawadi', 'Juma']) {
      await sees(phone, name)
      await expect(phone.getByRole('link', { name: new RegExp(name) })).toHaveCount(1)
    }
    await go(phone, baraka)
    await expect(phone.getByText('Clan: Umoja')).toBeVisible({ timeout: 30_000 })
    await expect(phone.getByText('Born 1950')).toBeVisible({ timeout: 30_000 })
    await go(phone, '/family/share')
    await expect(phone.getByRole('list', { name: 'Members' })).toContainText(other, {
      timeout: 30_000,
    })
    await expect(phone.locator('.notice')).toHaveCount(0)
  }

  problems.splice(0, problems.length, ...problems.filter((p) => !offline.test(p)))
  expect(wanjiruProblems.filter((p) => !offline.test(p))).toEqual([])
})
