/**
 * Draws the landing page's pictures into apps/site/src/assets/shots, each in light and dark at
 * twice the pixel density, and the link-preview picture apps/site/public/og.png.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Browser, BrowserContext, Locator, Page } from 'flashwright/test'
import { chooseFromMenu, go, seedFamily, written } from '../tests/family-data'
import { expect, test } from '../tests/fixtures'
import { heading, noShareSheet } from '../tests/shared-family'
import { landingFamily } from './landing-family'
import { invite, join, letIn, saveRecoveryPage, steadyContext, still, visit } from './steady'

const root = new URL('../../', import.meta.url).pathname
const shots = `${root}apps/site/src/assets/shots/`
const THEMES = ['light', 'dark'] as const
const WIDTH = 390

const family = landingFamily()
const who = (label: string) => family.people[label]!

const SHOWS: Record<string, string> = {
  answer: '“How are we related?”: Achieng and Brian are half second cousins, with the path',
  note: 'Adding a note about Okello, with what Awino remembers of him',
  tree: 'The family tree: Okello and the houses of his three wives',
  'tree-phone':
    'The top of the same tree, for a phone: Okello, the three houses and the three wives',
  houses: 'Okello’s children in the list, under each of his three wives',
  relative: 'The top of “Tell us about your family”, which a relative opens from a link',
  'relative-phone': 'The first question on the same page, for a phone',
  review: 'The keeper’s “Review suggestions” screen for a relative’s answer',
  usual: 'A row and a button of Achieng’s list, without Simple mode',
  simple: 'The same row and button in Simple mode',
  access: 'Three of the people who can see the family, and what each may do',
}

/** A phone tall enough that nothing scrolls, so a picture can be cut anywhere out of it. */
const TALL = 1800

const landingPhone = async (browser: Browser, settings: object = {}, fixedClock = true) => {
  const context = await steadyContext(browser, settings, fixedClock, 2)
  await context.addInitScript(noShareSheet)
  const page = await context.newPage()
  return { context, page }
}

const keeperPhone = async (browser: Browser, settings: object = {}, fixedClock = true) => {
  const { context, page } = await landingPhone(browser, settings, fixedClock)
  await seedFamily(page, family, 'achieng')
  await go(page, '/')
  return { context, page }
}

/** The full width of the screen, from the top of the first element to the foot of the last. */
const between = async (first: Locator, last: Locator, above = 0, below = 0) => {
  const top = (await first.boundingBox())!
  const foot = (await last.boundingBox())!
  return {
    x: 0,
    y: Math.round(top.y - above),
    width: WIDTH,
    height: Math.round(foot.y + foot.height - top.y + above + below),
  }
}

/** A message that has done its job would sit over the screen. */
const dismissMessages = async (page: Page) => {
  const close = page.getByRole('button', { name: 'Close this message' })
  while (await close.count()) await close.first().click()
  await expect(page.locator('.toast')).toHaveCount(0)
}

/** Draws `name` in both themes; `cut` says which part of the screen, else all of the viewport. */
const shoot = async (
  page: Page,
  name: keyof typeof SHOWS,
  cut?: () => ReturnType<typeof between>,
) => {
  await dismissMessages(page)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.mouse.move(0, 0)
  for (const theme of THEMES) {
    await page.emulateMedia({ colorScheme: theme })
    await still(page)
    await expect(page).toHaveScreenshot(
      ['apps', 'site', 'src', 'assets', 'shots', `${name}-${theme}.png`],
      {
        animations: 'disabled',
        caret: 'hide',
        scale: 'device',
        ...(cut ? { clip: await cut() } : {}),
      },
    )
  }
  await page.emulateMedia({ colorScheme: 'light' })
}

/**
 * The picture a link to the site shows in a chat, 1200×630: the mark, the tagline, and the real
 * answer screen in two parts, the sentence beside the path.
 */
const drawPreview = async (browser: Browser, sentence: Buffer, path: Buffer) => {
  const require = createRequire(`${root}packages/tokens/package.json`)
  const data = (bytes: Buffer, type: string) => `data:${type};base64,${bytes.toString('base64')}`
  const font = (name: string, file: string) =>
    `@font-face { font-family: '${name}'; font-weight: 100 900; src: url(${data(readFileSync(require.resolve(file)), 'font/woff2')}) }`
  const context = await browser.newContext({
    viewport: { width: 1200, height: 630 },
    colorScheme: 'light',
  })
  const page = await context.newPage()
  await page.setContent(`<!doctype html>
    <style>
      ${readFileSync(`${root}packages/tokens/tokens.css`, 'utf8')}
      ${font('Archivo Variable', '@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2')}
      body { margin: 0; width: 1200px; height: 630px; overflow: hidden; position: relative;
        background: var(--pd-night); color: var(--pd-pale); font-family: var(--font-display); }
      .brand { position: absolute; left: 64px; top: 48px; display: flex; align-items: center;
        gap: 14px; font-size: 44px; font-weight: var(--weight-display); }
      .brand svg { width: 60px; height: 60px; }
      h1 { position: absolute; left: 64px; top: 138px; margin: 0; width: 540px; font-size: 92px;
        line-height: 1.05; font-weight: var(--weight-display);
        letter-spacing: var(--tracking-display); }
      .sentence { position: absolute; left: 64px; top: 420px; width: 500px; }
      .path { position: absolute; right: 48px; top: 32px; width: 490px; height: 566px;
        display: flex; align-items: center; justify-content: center; border-radius: 12px;
        background: var(--pd-cotton); }
      .path img { width: 470px; }
    </style>
    <div class="brand">
      <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="8"
        stroke-linecap="round" stroke-linejoin="round">
        <rect x="5" y="5" width="90" height="90" rx="10" />
        <path d="M50 84V60M50 60L28 26M50 60L72 26" />
        <path d="M50 47L61 60L50 73L39 60Z" fill="var(--pd-ochre)" stroke-width="4" />
      </svg>
      tawi
    </div>
    <h1>Know your people.</h1>
    <img class="sentence" alt="" src="${data(sentence, 'image/png')}" />
    <div class="path"><img alt="" src="${data(path, 'image/png')}" /></div>`)
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.images].map((image) => image.decode()))
  })
  await expect(page).toHaveScreenshot(['apps', 'site', 'public', 'og.png'])
  await context.close()
}

test('the landing page: the family on the phone', async ({ browser }) => {
  test.setTimeout(600_000)
  const { context, page } = await keeperPhone(browser)
  await written(page)

  await page.setViewportSize({ width: WIDTH, height: TALL })
  const pair = `a=${who('achieng')}&b=${who('brian')}`
  await visit(page, `/connections/finder?${pair}`)
  await expect(page.locator('.verdict[role="status"]')).toHaveText(
    'Brian is your half second cousin.',
  )
  await shoot(page, 'answer', () =>
    between(page.locator('.answer'), page.locator('.chain').first(), 0, 16),
  )

  const part = (selector: string) => page.locator(selector).first().screenshot({ scale: 'device' })
  await drawPreview(browser, await part('.verdict'), await part('.chain'))

  await visit(page, `/family/person/${who('okello')}/note`)
  const note = page.getByRole('textbox', { name: 'Note' })
  await note.fill(
    'Awino told me he walked to Kisumu as a young man and found work on the railway. He planted the mango trees by the gate.',
  )
  await shoot(page, 'note', () => between(page.locator('.appbar-title'), note, 8, 16))

  await visit(page, `/family/list/${who('okello')}`)
  const house = (wife: string) =>
    page.getByRole('region', { name: new RegExp(`^Children with ${wife}`) })
  await shoot(page, 'houses', () => between(house('Akoth'), house('Awino'), 16, 16))

  await context.close()
})

/** The three houses side by side, and a crop of the same tree that is readable on a phone. */
test('the landing page: the three houses', async ({ browser }) => {
  test.setTimeout(300_000)
  const { context, page } = await keeperPhone(browser)
  await written(page)
  await page.setViewportSize({ width: 1200, height: 1000 })
  await visit(page, `/family/tree/${who('okello')}`)
  await expect(page.locator('.chart-card').first()).toBeVisible()
  await still(page)
  await chooseFromMenu(page, 'Generations shown')
  await page.getByRole('radio', { name: /^1/ }).click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.chart-card')).toHaveCount(10)
  const whole = async () => {
    const boxes = await page
      .locator('.chart-household, .chart-card')
      .evaluateAll((all) => all.map((each) => each.getBoundingClientRect().toJSON() as DOMRect))
    const left = Math.min(...boxes.map((box) => box.x)) - 16
    const top = Math.min(...boxes.map((box) => box.y)) - 16
    return {
      x: left,
      y: top,
      width: Math.max(...boxes.map((box) => box.right)) + 16 - left,
      height: Math.max(...boxes.map((box) => box.bottom)) + 16 - top,
    }
  }
  await shoot(page, 'tree', whole)
  // The whole width, so that no house is cut, down to the foot of the wives' cards.
  await shoot(page, 'tree-phone', async () => {
    const tree = await whole()
    const wife = (await page.locator(`.chart-card[data-person="${who('akoth')}"]`).boundingBox())!
    return {
      x: tree.x + 10,
      y: tree.y + 8,
      width: tree.width - 20,
      height: wife.y + wife.height + 12 - (tree.y + 8),
    }
  })
  await context.close()
})

/** The same row and button without Simple mode and with it, to show the difference in size. */
test('the landing page: Simple mode', async ({ browser }) => {
  test.setTimeout(300_000)
  for (const [name, simpleMode] of [
    ['usual', false],
    ['simple', true],
  ] as const) {
    const { context, page } = await keeperPhone(browser, { simpleMode })
    await saveRecoveryPage(page)
    await written(page)
    await page.setViewportSize({ width: WIDTH, height: TALL })
    await visit(page, `/family/list/${who('achieng')}`)
    const row = page.getByRole('link', { name: 'Add a child' })
    // A button that opens a sheet, or in Simple mode a link to a page.
    const label = { name: 'Add a relative of Achieng', exact: true }
    const button = page.getByRole('button', label).or(page.getByRole('link', label))
    await expect(button).toBeVisible()
    if (simpleMode) {
      // Simple mode holds the button to the foot of the screen: close the screen up to the row.
      const gap = (await button.boundingBox())!.y - (await row.boundingBox())!.y
      const spare = gap - (await row.boundingBox())!.height - 24
      await page.setViewportSize({ width: WIDTH, height: Math.round(TALL - spare) })
    }
    // Little room below, or the next button's edge shows.
    await shoot(page, name, () => between(row, button, 8, 7))
    await context.close()
  }
})

test('the landing page: relatives', async ({ browser }) => {
  test.setTimeout(900_000)
  // Links and invites need the server, so these use the real clock. No picture shows a date.
  const { context, page: keeper } = await keeperPhone(browser, {}, false)
  await saveRecoveryPage(keeper)
  await visit(keeper, `/family/person/${who('adhiambo')}`)
  await keeper.getByRole('button', { name: 'Ask for their side', exact: true }).click()
  const link = (await keeper.getByTestId('form-link').textContent({ timeout: 30_000 }))!.trim()

  const { context: visiting, page: rose } = await landingPhone(browser, {}, false)
  await rose.setViewportSize({ width: WIDTH, height: 3200 })
  await rose.goto(link)
  await heading(rose, 'Tell us about your family')
  const box = (name: string) => rose.getByRole('textbox', { name, exact: true })
  await box('Your name').fill('Rose')
  await rose.getByRole('radio', { name: 'A husband' }).click()
  await box('Husband’s name').fill('Joseph Ouko')
  const husband = rose.getByRole('group', { name: 'Husband’s name', exact: true })
  await husband.getByRole('textbox', { name: 'Born' }).fill('about 1944')
  await box('Anything else? (optional)').fill('They live in Nakuru now.')
  await shoot(rose, 'relative-phone', () =>
    between(rose.getByText('Did Adhiambo marry?'), box('Husband’s name'), 12, 16),
  )
  await shoot(rose, 'relative', () =>
    between(rose.locator('.appbar-title'), rose.getByRole('radiogroup').first(), 8, 16),
  )
  await rose.getByRole('button', { name: 'Next', exact: true }).click()
  await rose.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(rose.getByRole('status').filter({ hasText: /^Sent\./ })).toBeVisible({
    timeout: 30_000,
  })
  await visiting.close()

  await go(keeper, '/')
  await expect(keeper.getByRole('heading', { name: '1 answer waiting from Rose' })).toBeVisible({
    timeout: 30_000,
  })
  await keeper.getByRole('link', { name: 'Review suggestions' }).click()
  await heading(keeper, 'Review suggestions')
  await keeper.setViewportSize({ width: WIDTH, height: TALL })
  const card = keeper.locator('.check-card')
  await expect(card.getByRole('button', { name: 'Add to the family' })).toBeEnabled({
    timeout: 30_000,
  })
  await shoot(keeper, 'review', () => between(keeper.locator('.appbar-title'), card, 8, 16))

  const phones: BrowserContext[] = []
  for (const [name, may, seed] of [
    ['Odhiambo', undefined, 21],
    ['Akinyi', 'Add and change', 22],
    ['Brian', 'Only look', 23],
  ] as const) {
    const joining = await join(browser, await invite(keeper, name, may), name, seed)
    phones.push(joining.context())
    await letIn(keeper, name)
  }
  await go(keeper, '/')
  await go(keeper, '/family/share')
  const members = keeper.getByRole('list', { name: 'Members' })
  await expect(members.getByRole('listitem')).toHaveCount(4, { timeout: 30_000 })
  // From Odhiambo down: the heading and your own line say what the words beside the picture say.
  await shoot(keeper, 'access', () => between(members.getByRole('listitem').nth(1), members, 4, 8))
  for (const phone of phones) await phone.close()
  await context.close()
})

/** The list of pictures and their sizes, read from the files themselves. */
test.afterAll(() => {
  if (process.env.SCREENS_FULL !== '1') return
  const size = (file: string) => {
    const png = readFileSync(`${shots}${file}`)
    return `${png.readUInt32BE(16)}×${png.readUInt32BE(20)}`
  }
  const files = readdirSync(shots)
  const rows = Object.entries(SHOWS).flatMap(([name, shows]) => {
    const [light, dark] = THEMES.map((theme) => `${name}-${theme}.png`)
    if (!files.includes(light!) || !files.includes(dark!)) return []
    return [`| \`${name}-<light\\|dark>.png\` | ${shows} | ${size(light!)} |`]
  })
  writeFileSync(
    `${shots}README.md`,
    [
      '# Landing page pictures',
      '',
      'Drawn from the real app by `mise run screens` (`e2e/screens/landing.spec.ts`), with an invented family. Do not edit by hand. Phone width 390 at device scale factor 2; sizes are in pixels.',
      '',
      '| Picture | What it shows | Size |',
      '|---|---|---|',
      ...rows,
      '',
      'The link preview, `apps/site/public/og.png`, is 1200×630 and drawn by the same spec.',
      '',
    ].join('\n'),
  )
})
