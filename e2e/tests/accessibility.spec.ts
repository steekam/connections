import axe from 'axe-core'
import type { Page } from 'flashwright/test'
import { chooseFromMenu, personPath, seedFamily, openApp, reloadApp } from './family-data'
import { expect, navigate, test } from './fixtures'

const ochieng = personPath('ochieng')
const pages = [
  '/',
  '/welcome',
  '/kit',
  '/me/text-size',
  '/search',
  '/me',
  '/me/add-phone',
  '/me/export',
  '/me/restore',
  '/recovery-kit',
  '/family/list',
  '/family/tree',
  ochieng,
  `${ochieng}/edit`,
  `${ochieng}/add/partner`,
  `${ochieng}/add/child`,
  `${ochieng}/links`,
  `${ochieng}/relationship`,
]

const looks = [
  { name: 'light', settings: {}, target: 48 },
  { name: 'dark, biggest writing', settings: { theme: 'dark', textSize: 'biggest' }, target: 48 },
  { name: 'simple mode', settings: { simpleMode: true }, target: 56 },
]

const use = (page: Page, settings: object) =>
  page.addInitScript(
    (value) => localStorage.setItem('tawi.settings', value),
    JSON.stringify(settings),
  )

const violations = async (page: Page) => {
  // Evaluated through the browser's protocol, so the page's CSP does not block it.
  await page.evaluate(axe.source)
  return page.evaluate(async () => {
    const result = await (window as unknown as { axe: typeof axe }).axe.run()
    return result.violations.map(
      (violation) => `${violation.id}: ${violation.nodes.map((node) => node.target).join(', ')}`,
    )
  })
}

/** Everything a finger can press, smaller than the minimum by the minimum: 48px, or 56px in Simple mode. */
const smallTargets = (page: Page, minimum: number) =>
  page.evaluate((minimum) => {
    const pressable = 'a[href], button, input, [role="switch"], [role="option"], [role="tab"]'
    return (
      [...document.querySelectorAll<HTMLElement>(pressable)]
        .map((element) => {
          // A radio or checkbox is pressed through its whole row.
          const target =
            element.closest('.choice') ??
            element.closest('.check-row') ??
            element.closest('.search-field-group')
          return { element, box: (target ?? element).getBoundingClientRect() }
        })
        // 1px boxes are the hidden inputs behind switches and radios.
        .filter(({ element, box }) => element.checkVisibility() && box.width > 1)
        .filter(({ box }) => box.width < minimum - 0.5 || box.height < minimum - 0.5)
        .map(
          ({ element, box }) =>
            `${element.className} "${element.textContent}" ${box.width}x${box.height}`,
        )
    )
  }, minimum)

for (const look of looks) {
  test(`no axe violations or small targets: ${look.name}`, async ({ page }) => {
    await use(page, { ...look.settings, reducedMotion: true })
    await seedFamily(page)
    for (const path of pages) {
      await openApp(page, path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await violations(page), path).toEqual([])
      expect(await smallTargets(page, look.target), path).toEqual([])
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      )
      expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0)
    }
  })
}

test('the writing size is kept after closing the app', async ({ page }) => {
  await openApp(page, '/me')
  await chooseFromMenu(page, 'Writing size')
  await page.getByRole('radio', { name: 'Biggest' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await reloadApp(page)
  await expect(page.locator('html')).toHaveAttribute('data-text', 'biggest')
  await expect(page.locator('body')).toHaveCSS('font-size', '28px')
})

test('simple mode keeps all four tabs', async ({ page }) => {
  await use(page, { simpleMode: true })
  await seedFamily(page)
  await openApp(page, '/family')
  await expect(page.getByRole('heading', { level: 1, name: 'Otieno Ochieng' })).toBeVisible()
  const tabs = page.getByRole('navigation', { name: 'Main' }).getByRole('link', {
    name: /^(Family|Search|Connections|Me)$/,
  })
  await expect(tabs).toHaveText(['Family', 'Search', 'Connections', 'Me'])
})

// The screens a phone without an account sees.
for (const look of looks) {
  test(`no axe violations or small targets before signing in: ${look.name}`, async ({ page }) => {
    await use(page, { ...look.settings, reducedMotion: true })
    for (const path of ['/sign-up', '/sign-in', '/recover', '/recover/page']) {
      await navigate(page, path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await violations(page), path).toEqual([])
      expect(await smallTargets(page, look.target), path).toEqual([])
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      )
      expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0)
    }
  })
}
