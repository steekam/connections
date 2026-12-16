/** Adding relatives on the tree itself: the plus-points, the marriage diamonds and the panel. */
import axe from 'axe-core'
import type { Locator, Page } from 'flashwright/test'
import { go, openApp, sample, seedFamily } from './family-data'
import { expect, offline, reload, test } from './fixtures'
import {
  heading,
  makeAccount,
  notInIt,
  PASSWORD,
  phone,
  shareWith,
  startFamily,
} from './shared-family'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    navigator.serviceWorker.register = () => new Promise(() => {})
    localStorage.setItem('tawi.settings', JSON.stringify({ reducedMotion: true }))
  })
})

const id = (label: string) => sample.people[label]!
const card = (page: Page, label: string) => page.locator(`.chart-card[data-person="${id(label)}"]`)
const named = (page: Page, name: string) => page.locator('.chart-card', { hasText: name })
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' })
const panel = (page: Page) => page.getByRole('complementary')

const open = async (page: Page, path = '/family/tree') => {
  await seedFamily(page)
  await openApp(page, path)
  await expect(page.locator('.chart-card').first()).toBeVisible()
}

/** The form takes focus once it listens: a name typed sooner is dropped (slow WebKit). */
const ready = (page: Page) => expect(panel(page).locator(':focus')).toBeAttached()

const save = async (page: Page, name: string) => {
  await ready(page)
  await page.getByRole('textbox', { name: 'First name' }).fill(name)
  await button(page, 'Save').click()
  await expect(named(page, name)).toBeVisible()
}

const noViolations = async (page: Page) => {
  await page.evaluate(axe.source)
  const found = await page.evaluate(async () => {
    const result = await (window as unknown as { axe: typeof axe }).axe.run()
    return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)
  })
  expect(found).toEqual([])
}

test('a plus-point adds a child, the child is selected, and Undo removes it', async ({ page }) => {
  await open(page)
  await card(page, 'otieno').click()
  await expect(page).toHaveURL(/\/family\/tree$/)
  await expect(card(page, 'otieno')).toHaveAttribute('aria-pressed', 'true')
  await noViolations(page)
  await button(page, 'Add a child of Otieno').click()
  await expect(panel(page).getByRole('heading', { name: 'Add a child of Otieno' })).toBeFocused()
  await noViolations(page)
  await save(page, 'Zawadi')
  await expect(named(page, 'Zawadi')).toHaveAttribute('aria-pressed', 'true')
  await expect(named(page, 'Zawadi')).toBeFocused()
  await button(page, 'Undo').click()
  await expect(named(page, 'Zawadi')).toHaveCount(0)
  await expect(panel(page)).toHaveCount(0)
})

/** Add buttons lying on another card's name or on a house label. */
const onWords = (page: Page) =>
  overlapping(page, AROUND, '.chart-card:not([aria-pressed=true]) .chart-name, .chart-house')

for (const [width, height] of [
  [390, 844],
  [1280, 800],
] as const) {
  test(`a man with three wives has clear add buttons at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page, `/family/tree/${id('ochieng')}`)
    await card(page, 'ochieng').click()
    await expect(button(page, /^Add a child of Ochieng and /)).toHaveCount(0)
    await expect(button(page, 'Add a child of Ochieng')).toBeInViewport({ ratio: 1 })
    await expect.poll(() => onWords(page)).toBe(0)
    await button(page, 'Add a child of Ochieng').click()
    // With several wives the form asks whose child it is, and the next one keeps the answer.
    await page.getByRole('textbox', { name: 'First name' }).fill('Zawadi')
    await page.getByRole('radio', { name: /Awino/ }).click()
    await button(page, 'Save and add another').click()
    await expect(page.getByRole('textbox', { name: 'First name' })).toHaveValue('')
    await expect(page.getByRole('radio', { name: /Awino/ })).toBeChecked()
    await save(page, 'Baraka')
    await page.getByRole('link', { name: 'Open page' }).click()
    await expect(page.getByRole('region', { name: /^Parents/ })).toContainText('Awino')
  })

  test(`a child’s add buttons keep off names and house labels at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page)
    for (const label of ['otieno', 'atieno', 'akoth']) {
      // The chart has moved to the last selection, so this card may be off the screen.
      await card(page, label).dispatchEvent('click')
      await expect(card(page, label)).toHaveAttribute('aria-pressed', 'true')
      await expect.poll(() => onWords(page)).toBe(0)
      await button(page, 'Close').click()
    }
  })
}

test('a marriage diamond offers a child of that couple', async ({ page }) => {
  await open(page)
  await button(page, /^Couple of .*Otieno/).click()
  await expect(panel(page)).toContainText('No marriage recorded')
  await noViolations(page)
  await button(page, /^Add a child of .*Adhiambo/).click()
  await save(page, 'Zawadi')
  await page.getByRole('link', { name: 'Open page' }).click()
  const parents = page.getByRole('region', { name: /^Parents/ })
  await expect(parents).toContainText('Otieno')
  await expect(parents).toContainText('Adhiambo')
})

test('the tree’s parent form starts as a step-parent for someone with two birth parents', async ({
  page,
}) => {
  await open(page)
  await card(page, 'otieno').dispatchEvent('click')
  await button(page, 'Add a parent of Otieno').click()
  await ready(page)
  await expect(panel(page).getByText('Otieno already has two birth parents')).toBeVisible()
  await expect(panel(page).getByRole('radio', { name: /^Step-parent/ })).toBeChecked()
  await panel(page).getByRole('radio', { name: 'No, or not sure' }).click()
  await page.getByRole('textbox', { name: 'First name' }).fill('Zawadi')
  await button(page, 'Save').click()
  await expect(page.locator('.chart-card[aria-label^="Zawadi."]')).toBeVisible()
})

test('on a wide window the panel holds the add form beside the chart', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await open(page)
  await card(page, 'otieno').click()
  const side = page.getByRole('complementary', { name: 'Selected person' })
  expect((await side.boundingBox())!.width).toBe(360)
  await side.getByRole('button', { name: 'Brother or sister' }).click()
  await expect(page.getByRole('textbox', { name: 'First name' })).toBeFocused()
  // Not a modal: the chart beside it is still there to use.
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await noViolations(page)
  await save(page, 'Baraka')
  await expect(side.getByRole('heading', { name: /^Baraka/ })).toBeVisible()
})

test('on a phone the new person’s place stays above the form', async ({ page }) => {
  await open(page)
  await card(page, 'otieno').click()
  await button(page, 'Add a child of Otieno').click()
  const place = page.locator('[data-new]')
  await expect(place).toBeInViewport({ ratio: 1 })
  const form = page.getByRole('complementary', { name: 'New relative' })
  await expect
    .poll(async () => {
      const spot = (await place.boundingBox())!
      return spot.y + spot.height - (await form.boundingBox())!.y
    })
    .toBeLessThanOrEqual(0)
  await button(page, 'Cancel').click()
  await expect(place).toHaveCount(0)
  await expect(card(page, 'otieno')).toBeFocused()
})

test('the age and duplicate questions are asked on the tree too', async ({ page }) => {
  await open(page)
  await card(page, 'otieno').click()
  await button(page, 'Add a child of Otieno').click()
  await page.getByRole('textbox', { name: 'First name' }).fill('Brian')
  await button(page, 'Save').click()
  await expect(page.getByTestId('same-person')).toContainText('Is this the same person as Brian')
  await button(page, 'No, different person').click()
  await expect(named(page, 'Brian')).toHaveCount(2)

  // The new Brian is selected; back to the father for the next one.
  await card(page, 'otieno').click()
  await button(page, 'Add a child of Otieno').click()
  await page.getByRole('textbox', { name: 'First name' }).fill('Kamau')
  await page.getByRole('button', { name: 'Add a year, if you know it' }).click()
  await page.getByRole('textbox', { name: 'Year born' }).fill('1920')
  await button(page, 'Save').click()
  await expect(page.getByTestId('age-check')).toContainText('older than their')
  await expect(named(page, 'Kamau')).toHaveCount(0)
  await button(page, 'Save anyway').click()
  await expect(named(page, 'Kamau')).toBeVisible()
})

test('a long name wraps to a second line', async ({ page }) => {
  await open(page)
  await card(page, 'otieno').click()
  await button(page, 'Add a child of Otieno').click()
  await ready(page)
  await page.getByRole('textbox', { name: 'First name' }).fill('Nyaboke Moraa Kerubo')
  await button(page, 'Save').click()
  const lines = named(page, 'Nyaboke').locator('.chart-name')
  await expect(lines).toHaveCount(2)
  await expect(lines).toHaveText(['Nyaboke Moraa', 'Kerubo'])
})

test('Focus on this branch shows one line, and Show everyone returns', async ({ page }) => {
  await open(page)
  await expect(card(page, 'omondi')).toBeAttached()
  await card(page, 'otieno').click()
  await button(page, 'Focus on this branch').click()
  await expect(page).toHaveURL(new RegExp(`/family/tree/${id('otieno')}\\?branch=1$`))
  await expect(page.getByText('Showing Otieno’s branch')).toBeVisible()
  await expect(card(page, 'brian')).toBeAttached()
  await expect(card(page, 'omondi')).toHaveCount(0)
  await noViolations(page)
  await button(page, 'Show everyone').click()
  await expect(page.getByText('Showing Otieno’s branch')).toHaveCount(0)
  await expect(card(page, 'omondi')).toBeAttached()
})

test('the keyboard selects, adds and lets go', async ({ page }) => {
  await open(page)
  await card(page, 'otieno').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: 'selected' })).toHaveText(
    'Otieno Ochieng selected.',
  )
  await page.keyboard.press('c')
  await expect(panel(page).getByRole('heading', { name: 'Add a child of Otieno' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('textbox', { name: 'First name' })).toHaveCount(0)
  await expect(card(page, 'otieno')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
})

test('a relative can be added with no internet', async ({ page, context, problems }) => {
  await open(page)
  await card(page, 'otieno').click()
  // The form's script is fetched once here; installed apps hold it from the start (pwa.spec).
  await button(page, 'Add a child of Otieno').click()
  await save(page, 'Zawadi')
  await offline(context, true)
  await card(page, 'otieno').click()
  await button(page, 'Add a child of Otieno').click()
  await save(page, 'Baraka')
  await offline(context, false)
  // Sending in the background fails while offline, and the browser says so.
  problems.splice(
    0,
    problems.length,
    ...problems.filter((text) => !text.startsWith('Failed to load resource')),
  )
})

const HIDDEN = 'Only people who can make changes see a living relative’s dates.'

test('a member who may only look sees no way to add, nor a living relative’s dates @multi', async ({
  page,
  browser,
}) => {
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
  await button(page, 'Save').click()
  await expect(page.getByText('Born 1990')).toBeVisible()
  const wanjiru = await shareWith(page, browser, 'Wanjiru')

  await go(page, '/family')
  await go(page, '/family/share')
  await page.getByLabel('Their name').fill('Chege')
  await page.getByRole('radio', { name: 'Only look' }).click()
  await button(page, 'Make an invite').click()
  const link = (await page.getByTestId('invite-link').textContent({ timeout: 30_000 }))!.trim()
  const viewer = await phone(browser)
  await viewer.goto(link)
  await viewer.getByRole('link', { name: 'Create my account' }).click()
  await makeAccount(viewer, 'Chege', undefined, { start: false })
  await heading(viewer, 'You are invited')
  await viewer.getByRole('button', { name: 'Ask to join' }).click()
  const code = (await viewer.getByTestId('safety-code').textContent({ timeout: 30_000 }))!.trim()
  await expect(page.getByTestId('safety-code')).toHaveText(code, { timeout: 30_000 })
  await page.getByRole('button', { name: 'The numbers match, let them in' }).click()
  await notInIt(viewer)
  await heading(viewer, /Amina/)
  await expect(viewer.getByText(/^You can look\. .*Amina.* can make changes\.$/)).toBeVisible({
    timeout: 30_000,
  })
  await expect(viewer.getByRole('link', { name: /^Share with a relative/ })).toHaveCount(0)
  await viewer.getByRole('button', { name: 'Menu' }).click()
  await expect(viewer.getByRole('menuitem', { name: 'Share this tree' })).toHaveCount(0)
  await viewer.keyboard.press('Escape')

  await go(viewer, '/family/tree')
  const amina = viewer.getByRole('button', { name: /^Amina/ })
  await amina.click()
  const side = viewer.getByRole('complementary', { name: 'Selected person' })
  await expect(side.getByRole('link', { name: 'Open page' })).toBeVisible()
  await expect(side.getByRole('link', { name: 'Edit' })).toHaveCount(0)
  await expect(viewer.getByRole('button', { name: /^Add a / })).toHaveCount(0)
  await expect(viewer.getByRole('link', { name: /^Add a / })).toHaveCount(0)
  await amina.press('c')
  await expect(viewer.getByRole('textbox', { name: 'First name' })).toHaveCount(0)

  await go(viewer, baraka)
  await heading(viewer, 'Baraka')
  await expect(viewer.getByText(HIDDEN)).toBeVisible({ timeout: 30_000 })
  await expect(viewer.getByText('No dates or places yet.')).toHaveCount(0)
  await expect(viewer.locator('body')).not.toContainText('1990')
  await expect(button(viewer, 'Ask for their side')).toHaveCount(0)

  await go(wanjiru, baraka)
  await heading(wanjiru, 'Baraka')
  await expect(wanjiru.getByText('Born 1990')).toBeVisible({ timeout: 30_000 })
  await expect(wanjiru.getByText(HIDDEN)).toHaveCount(0)
  await expect(button(wanjiru, 'Ask for their side')).toBeVisible()

  // Nor do the list, the person page, Home or Search, in either mode.
  const changing = /^(Add |Change |Remove |Bring )/
  const offers = async (path: string, shown: string | RegExp) => {
    await go(viewer, path)
    await heading(viewer, shown)
    await expect(viewer.getByRole('button', { name: changing })).toHaveCount(0)
    await expect(viewer.getByRole('link', { name: changing })).toHaveCount(0)
  }
  const look = async () => {
    await offers('/family/list', /Chege|Amina|Wanjiru/)
    const person = viewer.getByRole('link', { name: /^See all about/ })
    await person.click()
    await expect(viewer).toHaveURL(/\/family\/person\//)
    await expect(viewer.getByRole('button', { name: changing })).toHaveCount(0)
    await expect(viewer.getByRole('link', { name: changing })).toHaveCount(0)
    await viewer.getByRole('button', { name: 'Menu' }).click()
    await expect(viewer.getByRole('menuitem', { name: 'Show in the tree' })).toBeVisible()
    await expect(viewer.getByRole('menuitem', { name: changing })).toHaveCount(0)
    await viewer.keyboard.press('Escape')
  }
  await look()
  await offers('/search', 'Find a relative')
  await offers('/', /Amina/)
  await viewer.evaluate(() =>
    localStorage.setItem('tawi.settings', JSON.stringify({ simpleMode: true })),
  )
  await reload(viewer)
  await viewer.getByLabel('Your password').fill(PASSWORD)
  await viewer.getByRole('button', { name: 'Open', exact: true }).click()
  await look()
})

/** What is on screen of the selection that a label or message must not lie over. */
const overlapping = (page: Page, selector: string, others: string) =>
  page.evaluate(
    ([selector, others]) => {
      const boxes = (query: string) =>
        [...document.querySelectorAll(query)]
          .filter((el) => getComputedStyle(el).visibility !== 'hidden')
          .map((el) => el.getBoundingClientRect())
      const under = boxes(others!)
      return boxes(selector!).filter((a) =>
        under.some(
          (b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom,
        ),
      ).length
    },
    [selector, others],
  )

const clipped = (page: Page) =>
  page.evaluate(() => {
    const window = document.querySelector('.tree-canvas')!.getBoundingClientRect()
    const panel = document.querySelector('.tree-panel')?.getBoundingClientRect()
    const side = panel && panel.width < window.width
    const right = side ? panel.left : window.right
    const bottom = panel && !side ? panel.top : window.bottom
    return [...document.querySelectorAll('.chart-gen')]
      .filter((el) => getComputedStyle(el).visibility !== 'hidden')
      .filter((el) => {
        const box = el.getBoundingClientRect()
        return box.left < window.left - 1 || box.right > right + 1 || box.bottom > bottom + 1
      })
      .map((el) => el.textContent)
  })

const AROUND = '.tree-point-dot, .tree-point-caption'

for (const [width, height] of [
  [390, 844],
  [1280, 800],
] as const) {
  test(`labels and messages keep clear of the selection at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page)
    await card(page, 'otieno').click()
    await expect(button(page, 'Add a child of Otieno')).toBeVisible()
    expect(await overlapping(page, '.chart-gen', `${AROUND}, .chart-card[aria-pressed=true]`)).toBe(
      0,
    )
    expect(await clipped(page)).toEqual([])
    await button(page, 'Add a child of Otieno').click()
    await save(page, 'Zawadi')
    await expect(button(page, 'Add a child of Zawadi')).toBeVisible()
    await expect(page.locator('.toast')).toBeVisible()
    await expect
      .poll(() => overlapping(page, '.toast', `${AROUND}, .tree-panel, .tree-tools`))
      .toBe(0)
    expect(await clipped(page)).toEqual([])
    await button(page, 'Undo').click()
    await expect(named(page, 'Zawadi')).toHaveCount(0)
  })
}

test('relatives who are not close to the selected person are drawn quietly', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 })
  await open(page)
  const far = (label: string) => page.locator('.chart-far', { has: card(page, label) })
  await card(page, 'otieno').click()
  await expect(far('anyango')).toHaveCount(1)
  // Mother, partner, child, sister and half-brother.
  for (const near of ['akoth', 'adhiambo', 'brian', 'atieno', 'omondi']) {
    await expect(far(near)).toHaveCount(0)
  }
  // A quiet card still takes a tap.
  for (let step = 0; step < 2; step += 1) await button(page, 'Zoom out').click()
  await card(page, 'anyango').click()
  await expect(card(page, 'anyango')).toHaveAttribute('aria-pressed', 'true')
  await expect(far('atieno')).toHaveCount(1)
  await expect(far('omondi')).toHaveCount(0)
  await button(page, 'Close').click()
  await expect(page.locator('.chart-far')).toHaveCount(0)
})

test('Tab goes from the card to its add buttons and panel, and Escape returns', async ({
  page,
}) => {
  await open(page)
  await card(page, 'otieno').focus()
  await page.keyboard.press('Enter')
  const focused = () =>
    page.evaluate(
      () =>
        document.activeElement?.getAttribute('aria-label') ??
        document.activeElement?.textContent?.trim(),
    )
  const order: (string | undefined)[] = []
  for (let step = 0; step < 12 && order.at(-1) !== 'Close'; step += 1) {
    await page.keyboard.press('Tab')
    order.push(await focused())
  }
  // His diamonds come first, then the buttons around the card, then the panel.
  expect(order.filter((name) => !/^(Couple|Marriage) of /.test(name ?? ''))).toEqual([
    'Add a parent of Otieno',
    'Add a partner of Otieno',
    'Add a brother or sister of Otieno',
    'Add a child of Otieno',
    'Close',
  ])
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(card(page, 'otieno')).toBeFocused()

  const diamond = button(page, /^Couple of .*Otieno/)
  await diamond.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: 'selected' })).toHaveText(
    /Otieno and Adhiambo selected\.|Adhiambo and Otieno selected\./,
  )
  await button(page, 'Close').focus()
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(diamond).toBeFocused()
})

for (const [width, height] of [
  [390, 844],
  [360, 640],
] as const) {
  test(`every add form shows the name box in the biggest writing at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    await page.addInitScript(() => {
      localStorage.setItem(
        'tawi.settings',
        JSON.stringify({ reducedMotion: true, textSize: 'biggest' }),
      )
    })
    await open(page)
    for (const relative of ['parent', 'partner', 'brother or sister', 'child']) {
      await card(page, 'otieno').dispatchEvent('click')
      // On the short phone the panel lies over some of the add buttons.
      await button(page, `Add a ${relative} of Otieno`).dispatchEvent('click')
      await ready(page)
      const name = page.getByRole('textbox', { name: 'First name' })
      await expect.poll(() => uncovered(name), relative).toBe(true)
      await button(page, 'Cancel').click()
      await expect(card(page, 'otieno')).toBeFocused()
      await button(page, 'Close').click()
    }
  })
}

/** True when the whole box is on screen with nothing lying over its top or bottom edge. */
const uncovered = (field: Locator) =>
  field.evaluate((input) => {
    const { left, width, top, bottom } = input.getBoundingClientRect()
    return [top + 2, bottom - 2].every(
      (y) => document.elementFromPoint(left + width / 2, y) === input,
    )
  })
