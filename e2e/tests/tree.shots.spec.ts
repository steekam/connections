import type { Page } from 'flashwright/test'
import { openApp, sample, seedFamily } from './family-data'
import { test } from './fixtures'

// Rewrites docs/design/applied/canvas-tree/*.png. Run with env TREE_SHOTS=1; skipped otherwise.
test.skip(!process.env['TREE_SHOTS'], 'screenshots are made on request')

const dir = new URL('../../docs/design/applied/canvas-tree/', import.meta.url).pathname

const card = (page: Page, label: string) =>
  page.locator(`.chart-card[data-person="${sample.people[label]}"]`)

const shoot = async (page: Page, width: number, height: number) => {
  await page.setViewportSize({ width, height })
  await page.addInitScript(() =>
    localStorage.setItem('tawi.settings', JSON.stringify({ reducedMotion: true })),
  )
  await seedFamily(page)
  await openApp(page, '/family/tree')
  await card(page, 'otieno').waitFor()
  const snap = async (state: string) => {
    await page.waitForTimeout(350)
    await page.screenshot({ path: `${dir}${width}-${state}.png` })
  }
  await snap('idle')
  await card(page, 'otieno').click()
  await snap('selected')
  await page.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: /^Couple of .*Otieno/ }).click()
  await snap('marriage')
  await page.getByRole('button', { name: 'Find a person' }).click()
  await page.getByRole('searchbox', { name: 'Find by name' }).fill('Ochieng Odh')
  await page.getByRole('link', { name: /^Ochieng Odhiambo/ }).click()
  await card(page, 'ochieng').click()
  await snap('wives')
  await page.getByRole('button', { name: 'Add a child of Ochieng and Anyango' }).click()
  await page.getByRole('textbox', { name: 'First name' }).fill('Zawadi')
  await snap('adding')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.locator('.chart-card', { hasText: 'Zawadi' }).waitFor()
  await snap('added')
  await openApp(page, `/family/tree/${sample.people['otieno']}?branch=1`)
  await card(page, 'otieno').waitFor()
  await snap('branch')
  await openApp(page, '/family/tree')
  await card(page, 'otieno').waitFor()
  await page.getByRole('button', { name: 'Zoom out' }).click()
  await page.getByRole('button', { name: 'Zoom out' }).click()
  await snap('zoomed-out')
}

test('390', ({ page }) => shoot(page, 390, 844))
test('1280', ({ page }) => shoot(page, 1280, 800))

const dark = async (page: Page, width: number, height: number) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width, height })
  await page.addInitScript(() =>
    localStorage.setItem('tawi.settings', JSON.stringify({ reducedMotion: true })),
  )
  await seedFamily(page)
  await openApp(page, '/family/tree')
  await card(page, 'otieno').click()
  await page.waitForTimeout(350)
  await page.screenshot({ path: `${dir}${width}-dark-selected.png` })
}

test('390 dark', ({ page }) => dark(page, 390, 844))
test('1280 dark', ({ page }) => dark(page, 1280, 800))
