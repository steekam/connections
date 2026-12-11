import type { Page } from 'flashwright/test'
import { openApp, personPath, sample, seedFamily, written } from './family-data'
import { expect, test } from './fixtures'

// Offline use is pwa.spec's subject (see tree.spec.ts).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    navigator.serviceWorker.register = () => new Promise(() => {})
  })
  await seedFamily(page)
})

const id = (label: string) => sample.people[label]!

const pair = (path: string, a: string, b: string) => `${path}?a=${id(a)}&b=${id(b)}`

const shot = async (page: Page, name: string) => {
  // WebKit's screenshot adds a style that the Content Security Policy refuses.
  if (!process.env.SCREENS || page.context().browser()!.browserType().name() !== 'chromium') return
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.setViewportSize({ width: 390, height })
  await page.screenshot({ path: `${process.env.SCREENS}/${name}.png`, scale: 'css' })
}

test('search waits for two letters, then finds Ndũta by typing "nduta"', async ({ page }) => {
  await openApp(page, '/family/add/new')
  await page.getByRole('textbox', { name: 'First name' }).fill('Ndũta')
  await page.getByRole('radio', { name: 'Female' }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Ndũta/ })).toBeVisible()
  await written(page)

  await openApp(page, '/search')
  const box = page.getByRole('searchbox', { name: 'Find a relative' })
  await box.fill('n')
  await expect(page.getByRole('heading', { name: 'Search by any name' })).toBeVisible()
  await box.fill('nduta')
  await expect(page.getByRole('link', { name: /Ndũta/ })).toBeVisible()
})

test('search tells people apart by years and parents, and labels similar names', async ({
  page,
}) => {
  await openApp(page, '/search')
  const box = page.getByRole('searchbox', { name: 'Find a relative' })
  await box.fill('Omondi')
  await expect(page.getByRole('link', { name: /Omondi Ochieng/ }).first()).toContainText(
    /born 1953 · child of /,
  )
  await box.fill('Akothi')
  await expect(page.getByRole('heading', { name: 'Similar names' })).toBeVisible()
  await box.fill('Zebedayo')
  await expect(page.getByRole('heading', { name: /No one called “Zebedayo”/ })).toBeVisible()

  await openApp(page, '/search?q=Omondi')
  await expect(page.getByRole('link', { name: /Omondi Ochieng/ }).first()).toBeVisible()
})

test('the finder names a half-brother, chosen by name', async ({ page }) => {
  await openApp(page, '/connections/finder')
  const second = page.getByRole('region', { name: 'Second person' })
  await second.getByRole('searchbox', { name: 'Find by name' }).fill('omondi')
  await second.getByRole('link', { name: /^.*Omondi Ochieng/ }).click()
  await expect(page.locator('.verdict[role="status"]')).toHaveText('Omondi is your half-brother.')
  await expect(page.getByText('Shared ancestor: Ochieng Odhiambo.')).toBeVisible()
  const chain = page.getByRole('list', { name: 'How they are connected' }).first()
  await expect(chain).toContainText('your father')
  await expect(chain).toContainText('his son')
  await expect(chain).toContainText('your father, shared by both')
  await shot(page, 'finder')
})

test('a step-mother’s husband is not called shared by both', async ({ page }) => {
  await openApp(page, pair('/connections/finder', 'otieno', 'anyango'))
  await expect(page.locator('.verdict[role="status"]')).toHaveText('Anyango is your step-mother.')
  const chain = page.getByRole('list', { name: 'How they are connected' }).first()
  await expect(chain).toContainText('your father')
  await expect(chain).not.toContainText('shared by both')
  await expect(page.getByRole('link', { name: 'Check before a marriage' })).toHaveCount(0)
})

test('the finder names a co-wife', async ({ page }) => {
  await openApp(page, pair('/connections/finder', 'akoth', 'anyango'))
  await expect(page.locator('.verdict[role="status"]')).toHaveText('Anyango is Akoth’s co-wife.')
  await expect(page.getByRole('link', { name: 'Check before a marriage' })).toBeVisible()
})

test('the couple check asks both, then shows verdict, percentage and clan', async ({ page }) => {
  await openApp(page, pair('/connections/couple', 'otieno', 'achieng'))
  await expect(page.getByRole('heading', { name: 'How much family you share' })).toBeHidden()
  await page.getByRole('button', { name: 'We are both here. Show us' }).click()
  await expect(page.locator('.verdict[role="status"]')).toHaveText(
    /^Related: half-brother and half-sister$/i,
  )
  await expect(page.getByText('25%', { exact: true })).toBeVisible()
  await expect(page.getByText(/^Same clan: both are Kakello\./)).toBeVisible()
  await shot(page, 'couple')
})

test('a couple with no family link hears how far back the tree goes', async ({ page }) => {
  await openApp(page, pair('/connections/couple', 'akoth', 'adhiambo'))
  await page.getByRole('button', { name: 'We are both here. Show us' }).click()
  await expect(page.locator('.verdict[role="status"]')).toHaveText('Not closely related')
  await expect(page.getByText(/family here goes back no generations/)).toBeVisible()
})

test('a relation on a person page comes from the worker', async ({ page }) => {
  await openApp(page, personPath('omondi'))
  await expect(page.getByText('your half-brother').first()).toBeVisible()
})
