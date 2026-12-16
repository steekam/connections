import type { Page } from 'flashwright/test'
import { sample, seedAccount, seedFamily, openApp, written } from './family-data'
import { expect, test } from './fixtures'

// Offline use is pwa.spec's subject. Installing the service worker again for each of these tests
// loaded WebKit enough that pwa.spec's own install hung about every other run.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    navigator.serviceWorker.register = () => new Promise(() => {})
  })
})

const id = (label: string) => sample.people[label]!

const card = (page: Page, label: string) => page.locator(`.chart-card[data-person="${id(label)}"]`)

const open = async (page: Page, path = '/family/tree') => {
  await seedFamily(page)
  await openApp(page, path)
  await expect(page.locator('.chart-card').first()).toBeVisible()
}

const zoomOut = async (page: Page, times: number) => {
  for (let i = 0; i < times; i += 1) {
    await page.getByRole('button', { name: 'Zoom out' }).click()
  }
}

test('the family tab opens the tree around the phone owner, with large names', async ({ page }) => {
  await open(page, '/family')
  await expect(page.getByRole('heading', { level: 1, name: 'Ochieng family' })).toBeVisible()
  await expect(card(page, 'otieno')).toBeInViewport({ ratio: 1 })
  await expect(card(page, 'otieno')).toHaveAccessibleName(/^Otieno Ochieng\. You\. born 1949/)
  const nameLine = card(page, 'otieno').locator('.chart-name')
  await expect(nameLine).toBeVisible()
  const name = await nameLine.boundingBox()
  expect(name!.height).toBeGreaterThanOrEqual(17)
})

test("every co-wife's household is drawn and named, side by side", async ({ page }) => {
  await open(page, `/family/tree/${id('ochieng')}`)
  const chart = page.getByRole('group', { name: 'Family chart' })
  for (const title of ['First house', 'Second house', 'Third house']) {
    await expect(chart.getByText(title)).toBeAttached()
  }
  // The houses are as wide as their grandchildren need: the chip shows them all at once.
  await page.getByRole('button', { name: 'Whole family' }).click()
  for (const wife of ['akoth', 'anyango', 'awino']) {
    await expect(card(page, wife)).toBeInViewport({ ratio: 1 })
  }
  const tops = await Promise.all(
    ['akoth', 'anyango', 'awino'].map(async (w) => (await card(page, w).boundingBox())!),
  )
  expect(Math.max(...tops.map((b) => b.y)) - Math.min(...tops.map((b) => b.y))).toBeLessThan(2)
  expect(tops.map((b) => b.x)).toEqual(tops.map((b) => b.x).sort((a, b) => a - b))
  for (const child of ['otieno', 'omondi', 'okoth']) {
    await expect(card(page, child)).toBeAttached()
  }
})

test('Find puts a person in the middle, and Back to me returns', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Find a person' }).click()
  await page.getByRole('searchbox').fill('anyan')
  await page.getByRole('link', { name: /^Anyango born/ }).click()
  await expect(page).toHaveURL(new RegExp(`/family/tree/${id('anyango')}$`))
  await expect(page.getByText('Around Anyango · your step-mother')).toBeVisible()
  await expect(card(page, 'anyango')).toBeInViewport({ ratio: 1 })

  await page.getByRole('button', { name: 'Back to me' }).click()
  await expect(page).toHaveURL(/\/family\/tree$/)
  await expect(card(page, 'otieno')).toBeInViewport({ ratio: 1 })
})

test('hidden relatives open on a tap', async ({ page }) => {
  await open(page, `/family/tree/${id('anyango')}`)
  await expect(card(page, 'brian')).toHaveCount(0)
  const more = page.getByRole('button', { name: 'Show 1 child of Otieno' })
  await more.focus()
  await page.keyboard.press('Enter')
  await expect(card(page, 'brian')).toBeAttached()
  await expect(more).toHaveCount(0)
})

test('a tap selects a person, and Back from their page returns to the same view', async ({
  page,
}) => {
  // The chart then moves in one step.
  await page.addInitScript(() =>
    localStorage.setItem('tawi.settings', JSON.stringify({ reducedMotion: true })),
  )
  await open(page)
  await zoomOut(page, 1)
  await card(page, 'adhiambo').click()
  await expect(card(page, 'adhiambo')).toHaveAttribute('aria-pressed', 'true')
  const panel = page.getByRole('complementary', { name: 'Selected person' })
  await expect(panel.getByRole('heading', { name: 'Adhiambo Were' })).toBeVisible()
  // The chart moves the card in from the edge, to make room for the buttons beside it.
  const right = async () => {
    const box = (await card(page, 'adhiambo').boundingBox())!
    return box.x + box.width
  }
  await expect.poll(right).toBeLessThanOrEqual(page.viewportSize()!.width - 80)
  const before = await card(page, 'adhiambo').boundingBox()
  await panel.getByRole('link', { name: 'Open page' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Adhiambo Were' })).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(card(page, 'adhiambo')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => card(page, 'adhiambo').boundingBox()).toEqual(before)
})

test('dragging moves the chart without opening anyone', async ({ page }) => {
  await open(page)
  const start = (await card(page, 'otieno').boundingBox())!
  const x = start.x + start.width / 2
  const y = start.y + start.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y + 40, { steps: 6 })
  await page.mouse.up()
  await expect
    .poll(async () => (await card(page, 'otieno').boundingBox())!.x)
    .toBeGreaterThan(start.x + 40)
  await expect(page).toHaveURL(/\/family\/tree$/)
})

// Synthetic events: the test browsers cannot make a two-finger gesture.
test('two fingers and the wheel zoom the chart', async ({ page }) => {
  await open(page)
  const width = async () => (await card(page, 'otieno').boundingBox())!.width
  const before = await width()

  await page.locator('.tree-canvas').evaluate((canvas) => {
    const { x, y, width, height } = canvas.getBoundingClientRect()
    const finger = (type: string, pointerId: number, dx: number) =>
      canvas.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId,
          pointerType: 'touch',
          button: 0,
          clientX: x + width / 2 + dx,
          clientY: y + height / 2,
        }),
      )
    finger('pointerdown', 11, -100)
    finger('pointerdown', 12, 100)
    finger('pointermove', 11, -60)
    finger('pointermove', 12, 60)
    finger('pointerup', 11, -60)
    finger('pointerup', 12, 60)
  })
  await expect.poll(width).toBeLessThan(before * 0.8)
  const pinched = await width()

  await page.locator('.tree-canvas').evaluate((canvas) => {
    const wheel = { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -30 }
    canvas.dispatchEvent(new WheelEvent('wheel', wheel))
  })
  await expect.poll(width).toBeGreaterThan(pinched * 1.2)
  await expect(page).toHaveURL(/\/family\/tree$/)
})

test('the arrow keys walk the family and Enter selects a person', async ({ page }) => {
  await open(page, `/family/tree/${id('ochieng')}`)
  await card(page, 'ochieng').focus()
  const steps = [
    ['ArrowDown', 'akoth'],
    ['ArrowRight', 'anyango'],
    ['ArrowRight', 'awino'],
    ['ArrowDown', 'ouma'],
    ['ArrowDown', 'adongo'],
    ['ArrowUp', 'ouma'],
    ['ArrowUp', 'awino'],
    ['ArrowUp', 'ochieng'],
    ['ArrowDown', 'akoth'],
  ] as const
  for (const [key, label] of steps) {
    await page.keyboard.press(key)
    await expect(card(page, label), `${key} to ${label}`).toBeFocused()
    await expect(card(page, label)).toBeInViewport()
  }
  // Only one card is in the Tab order.
  await expect(page.locator('.chart-card[tabindex="0"]')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(card(page, 'akoth')).toHaveAttribute('aria-pressed', 'true')
  // The selection travels with the focus.
  await page.keyboard.press('ArrowRight')
  await expect(card(page, 'anyango')).toHaveAttribute('aria-pressed', 'true')
  await expect(card(page, 'akoth')).toHaveAttribute('aria-pressed', 'false')
})

test('List and Tree switch both ways, keeping the person', async ({ page }) => {
  await open(page, `/family/tree/${id('anyango')}`)
  const views = page.getByRole('navigation', { name: 'Way of looking' })
  await views.getByRole('link', { name: 'List' }).click()
  await expect(page).toHaveURL(new RegExp(`/family/list/${id('anyango')}$`))
  await expect(page.getByRole('region', { name: /^Children/ })).toBeVisible()
  await views.getByRole('link', { name: 'Tree' }).click()
  await expect(page).toHaveURL(new RegExp(`/family/tree/${id('anyango')}$`))
  await expect(card(page, 'anyango')).toBeVisible()
})

test('one person is offered places to add relatives', async ({ page }) => {
  await seedAccount(page)
  await page.getByRole('link', { name: 'Add my name' }).click()
  await page.getByRole('textbox', { name: 'First name' }).fill('Wanjiru')
  await page.getByRole('button', { name: 'More about you' }).click()
  await page.getByRole('radio', { name: 'Female' }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Wanjiru' })).toBeVisible()
  await written(page)
  await openApp(page, '/family/tree')
  // A first family opens with its own card selected, under a hint: both can be put away.
  await page.getByRole('button', { name: 'Not now' }).click()
  await page.getByRole('button', { name: 'Close' }).click()
  for (const relative of ['parent', 'partner', 'child']) {
    await expect(
      page.getByRole('link', { name: `Add a ${relative} of Wanjiru`, exact: true }),
    ).toBeVisible()
  }
  await page.getByRole('link', { name: /Add a child/ }).click()
  await expect(page.getByRole('heading', { name: 'Add a child of Wanjiru' })).toBeVisible()
  await expect(page).toHaveURL(/\/family\/tree$/)
})
