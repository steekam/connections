/** Draws every main screen of the app and the site into docs/design/screens, with an invented family. */
import { randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import type { Browser, BrowserContext, Page } from 'flashwright/test'
import { go, lock, PASSWORD, personPath, sample, seedFamily, written } from '../tests/family-data'
import { expect, quiet, test } from '../tests/fixtures'
import { addPerson, heading, makeAccount, startFamily } from '../tests/shared-family'

const out = new URL('../../docs/design/screens/', import.meta.url).pathname
const SETTINGS_KEY = 'tawi.settings'
const NOW = new Date('2026-06-15T09:00:00')

interface Look {
  file: string
  width: number
  height: number
  theme: 'light' | 'dark'
  says: string
}

const looks: Look[] = [
  { file: '390-light', width: 390, height: 844, theme: 'light', says: 'phone, light' },
  { file: '390-dark', width: 390, height: 844, theme: 'dark', says: 'phone, dark' },
  { file: '1280-light', width: 1280, height: 800, theme: 'light', says: 'desktop, light' },
  { file: '1280-dark', width: 1280, height: 800, theme: 'dark', says: 'desktop, dark' },
]
const simple: Look = {
  file: '390-simple',
  width: 390,
  height: 844,
  theme: 'light',
  says: 'phone, Simple mode, Biggest text',
}

const listed: { file: string; says: string }[] = []

const id = (label: string) => sample.people[label]!

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A fixed clock, and no motion, so two runs draw the same pictures. The server refuses a keeper whose clock is far off, so sharing needs the real one. */
const steadyContext = async (
  browser: Browser,
  settings: object,
  fixedClock = true,
): Promise<BrowserContext> => {
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL!,
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
    extraHTTPHeaders: { 'cf-connecting-ip': randomBytes(8).toString('hex') },
  })
  context.setDefaultTimeout(30_000)
  await context.addInitScript(
    ([key, value]) => localStorage.setItem(key!, value!),
    [SETTINGS_KEY, JSON.stringify({ reducedMotion: true, ...settings })],
  )
  if (fixedClock) await context.clock.setFixedTime(NOW)
  return context
}

/** Waits for fonts and for the screen to stop changing. */
const still = async (page: Page) => {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  await quiet(page)
  await pause(800)
}

const dress = async (page: Page, look: Look, simpleMode: boolean) => {
  await page.setViewportSize({ width: look.width, height: look.height })
  await page.evaluate(
    ([theme, simple]) => {
      const root = document.documentElement
      root.setAttribute('data-theme', theme!)
      if (simple) {
        root.setAttribute('data-text', 'biggest')
        root.setAttribute('data-simple', '')
      } else {
        root.removeAttribute('data-text')
        root.removeAttribute('data-simple')
      }
    },
    [look.theme, simpleMode ? 'yes' : ''],
  )
}

const shoot = async (
  page: Page,
  dir: 'app' | 'site',
  name: string,
  says: string,
  views: Look[],
  attributes = true,
) => {
  mkdirSync(`${out}${dir}`, { recursive: true })
  for (const look of views) {
    if (attributes) await dress(page, look, look === simple)
    await still(page)
    const file = `${name}-${look.file}.png`
    // A picture is written only when it is new or visibly different: a pixel that is one shade off
    // on another run is not a change.
    await expect(page).toHaveScreenshot([dir, file], {
      animations: 'disabled',
      caret: 'hide',
      fullPage: true,
      // The feedback form shows the build's version and a live event count, which change every commit.
      mask: [page.locator('.sent-details, .activity-list, .activity-raw')],
    })
    listed.push({ file: `${dir}/${file}`, says: `${says}; ${look.says}.` })
  }
}

/** Moves inside the running app, keeping the address's query. */
const visit = async (page: Page, to: string) => {
  const [path] = to.split('?')
  await page.evaluate((target) => {
    history.pushState(null, '', target)
    dispatchEvent(new PopStateEvent('popstate'))
  }, to)
  await expect(page).toHaveURL((url) => url.pathname === path)
  await page.mouse.move(0, 0)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

interface Screen {
  name: string
  says: string
  show: (page: Page) => Promise<void>
}

const card = (page: Page, label: string) => page.locator(`.chart-card[data-person="${id(label)}"]`)

const pair = (path: string, a: string, b: string) => `${path}?a=${id(a)}&b=${id(b)}`

const family: Screen[] = [
  { name: 'home', says: 'Home, the keeper’s first screen', show: (p) => visit(p, '/') },
  {
    name: 'tree',
    says: 'The tree as it opens, nothing picked',
    show: (p) => visit(p, '/family/tree'),
  },
  {
    name: 'tree-person',
    says: 'The tree with Akoth (a wife) picked',
    show: (p) => visit(p, `/family/tree/${id('akoth')}`),
  },
  {
    name: 'tree-man-with-wives',
    says: 'The tree with Ochieng, a man with three wives, picked',
    show: (p) => visit(p, `/family/tree/${id('ochieng')}`),
  },
  {
    name: 'tree-selected',
    says: 'The tree with Akoth selected, and the selected-person panel',
    show: async (p) => {
      await p.setViewportSize({ width: 1280, height: 800 })
      await visit(p, `/family/tree/${id('akoth')}`)
      await card(p, 'akoth').click()
      await expect(card(p, 'akoth')).toHaveAttribute('aria-pressed', 'true')
    },
  },
  {
    name: 'tree-add-wives',
    says: 'The tree with Ochieng selected and the add panel open, asking whose child',
    show: async (p) => {
      await p.setViewportSize({ width: 1280, height: 800 })
      await visit(p, `/family/tree/${id('ochieng')}`)
      await card(p, 'ochieng').click()
      await p.getByRole('button', { name: 'Child with Awino' }).click()
      await expect(p.getByRole('heading', { name: /Add a child of Ochieng/ })).toBeVisible()
    },
  },
  { name: 'connections', says: 'The Connections tab', show: (p) => visit(p, '/connections') },
  { name: 'list', says: 'The family as a list', show: (p) => visit(p, '/family/list') },
  { name: 'person', says: 'Akoth’s page', show: (p) => visit(p, personPath('akoth')) },
  {
    name: 'add-relative',
    says: 'The form to add a child to Akoth',
    show: (p) => visit(p, `${personPath('akoth')}/add/child`),
  },
  {
    name: 'search',
    says: 'Search for “Omondi”, with results',
    show: (p) => visit(p, '/search?q=Omondi'),
  },
  {
    name: 'related',
    says: '“How are we related?” answered for Otieno and Omondi, half-brothers',
    show: async (p) => {
      await visit(p, pair('/connections/finder', 'otieno', 'omondi'))
      await expect(p.locator('.verdict[role="status"]')).toBeVisible()
    },
  },
  {
    name: 'couple-check',
    says: 'The check before a marriage, answered for Atieno and Omondi',
    show: async (p) => {
      await visit(p, pair('/connections/couple', 'atieno', 'omondi'))
      await p.getByRole('button', { name: 'We are both here. Show us' }).click()
      await expect(p.getByRole('button', { name: 'We are both here. Show us' })).toBeHidden()
    },
  },
  {
    name: 'share',
    says: 'Sharing the family, before anyone is invited',
    show: async (p) => {
      await visit(p, '/recovery-kit')
      await p.getByRole('switch', { name: 'I have printed or saved this page' }).click()
      await p.getByRole('button', { name: 'Done' }).click()
      await expect(p).toHaveURL((url) => url.pathname !== '/recovery-kit')
      await visit(p, '/family/share')
      await expect(p.getByRole('list', { name: 'Members' })).toBeVisible({ timeout: 30_000 })
    },
  },
  { name: 'me', says: 'Me, the keeper’s own page', show: (p) => visit(p, '/me') },
  { name: 'ways-back-in', says: 'Ways back in', show: (p) => visit(p, '/me/ways') },
  {
    name: 'writing-size',
    says: 'Writing size and Simple mode',
    show: (p) => visit(p, '/me/text-size'),
  },
  {
    name: 'lock',
    says: 'The lock screen, asking for the password',
    show: async (p) => {
      await lock(p)
      await expect(p.getByRole('heading', { name: 'Open Tawi' })).toBeVisible()
    },
  },
  { name: 'feedback', says: 'The feedback form', show: (p) => visit(p, '/feedback') },
]

const unlock = async (page: Page) => {
  await page.getByLabel('Your password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Open Tawi' })).toBeHidden({ timeout: 30_000 })
}

const walkFamily = async (browser: Browser, settings: object, views: Look[]) => {
  const context = await steadyContext(browser, settings)
  const page = await context.newPage()
  await seedFamily(page)
  await go(page, '/')
  for (const screen of family) {
    await screen.show(page)
    if (screen.name !== 'lock') await written(page)
    await shoot(page, 'app', screen.name, screen.says, views)
    if (screen.name === 'lock') await unlock(page)
  }
  await context.close()
}

/** Seeds the random numbers, so the recovery words are the same on every run. */
const seedRandom = (context: BrowserContext, seed = 0x2545f491) =>
  context.addInitScript((start) => {
    let state = start
    const next = () => {
      state = (state + 0x6d2b79f5) | 0
      let t = Math.imul(state ^ (state >>> 15), 1 | state)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) & 255
    }
    crypto.getRandomValues = ((array: ArrayBufferView) => {
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength)
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = next()
      return array
    }) as typeof crypto.getRandomValues
  }, seed)

test('the app, as a keeper sees it', async ({ browser }) => {
  test.setTimeout(900_000)

  const visitor = await steadyContext(browser, {})
  await seedRandom(visitor)
  const page = await visitor.newPage()
  const views = [...looks, simple]
  await page.goto('/welcome')
  await expect(page.getByRole('link', { name: 'Start my family' })).toBeVisible()
  await shoot(page, 'app', 'welcome', 'The welcome page of someone with no account', views)
  await page.goto('/sign-in')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await shoot(page, 'app', 'sign-in', 'Opening the family on a phone that has no account', views)
  await page.goto('/recover')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await shoot(page, 'app', 'recover', 'Getting back in with the recovery words', views)

  await page.goto('/welcome')
  await page.getByRole('link', { name: 'Start my family' }).click()
  await expect(page.getByLabel('Your first name')).toBeVisible()
  await shoot(page, 'app', 'sign-up-name', 'Sign-up, step one: your first name', views)
  await page.getByLabel('Your first name').fill('Wanjiru')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Lock your family' })).toBeVisible()
  const instead = page.getByRole('button', { name: 'Use a password instead' })
  const password = page.getByLabel('Choose a password')
  await expect(instead.or(password)).toBeVisible()
  await shoot(page, 'app', 'sign-up-lock', 'Sign-up, step two: locking the family', views)
  if (await instead.isVisible()) await instead.click()
  await page.getByLabel('Phone number or email').fill('wanjiru@example.org')
  await password.fill(PASSWORD)
  await shoot(page, 'app', 'sign-up-password', 'Sign-up, step two with a password typed', views)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Your recovery page' })).toBeVisible({
    timeout: 30_000,
  })
  await shoot(page, 'app', 'recovery-page', 'The recovery page with its 24 words', views)
  await page.getByRole('switch', { name: 'I have printed or saved this page' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Add your name' })).toBeVisible()
  await shoot(page, 'app', 'first-person', 'Adding your own name to a new family', views)
  await visitor.close()

  await walkFamily(browser, { theme: 'light' }, looks)
  await walkFamily(browser, { simpleMode: true, textSize: 'biggest' }, [simple])
})

test('the app, as relatives who join see it', async ({ browser }) => {
  test.setTimeout(900_000)
  const views = [...looks, simple]

  // Sharing needs an account the server knows as the family's keeper, so this family is made in the app.
  const keeperContext = await steadyContext(browser, {}, false)
  const keeper = await keeperContext.newPage()
  await startFamily(keeper, 'Otieno', 'Akoth')
  await addPerson(keeper, 'Adhiambo')
  await addPerson(keeper, 'Omondi')

  const invite = async (name: string, only?: string) => {
    await go(keeper, '/family/share')
    await expect(keeper.getByRole('list', { name: 'Members' })).toBeVisible({ timeout: 30_000 })
    await keeper.getByLabel('Their name').fill(name)
    if (only) await keeper.getByRole('radio', { name: only }).click()
    await keeper.getByRole('button', { name: 'Make an invite' }).click()
    return (await keeper.getByTestId('invite-link').textContent({ timeout: 30_000 }))!.trim()
  }

  const join = async (link: string, name: string, seed: number) => {
    const context = await steadyContext(browser, {}, false)
    await seedRandom(context, seed)
    const page = await context.newPage()
    await page.goto(link)
    await page.getByRole('link', { name: 'Create my account' }).click()
    await makeAccount(page, name, `${name.toLowerCase()}.joins@example.org`)
    await heading(page, 'You are invited')
    await page.getByRole('button', { name: 'Ask to join' }).click()
    await expect(page.getByRole('heading', { name: 'Waiting for them to let you in' })).toBeVisible(
      {
        timeout: 30_000,
      },
    )
    return page
  }

  const letIn = async (name: string) => {
    await go(keeper, '/')
    const waiting = keeper.getByRole('region', { name: new RegExp(`^${name} wants to join`) })
    await waiting.getByRole('link', { name: 'Check and let them in' }).click({ timeout: 45_000 })
    await keeper.getByRole('button', { name: 'The numbers match, let them in' }).click()
    await expect(keeper.getByRole('list', { name: 'Members' })).toContainText(name, {
      timeout: 30_000,
    })
  }

  const wanjiru = await join(await invite('Wanjiru'), 'Wanjiru', 2)
  await shoot(wanjiru, 'app', 'join-waiting', 'A relative who asked to join, waiting', views)

  await go(keeper, '/')
  await expect(keeper.getByRole('region', { name: 'Wanjiru wants to join' })).toBeVisible({
    timeout: 45_000,
  })
  await written(keeper)
  await shoot(keeper, 'app', 'home-waiting', 'The keeper’s Home, with a relative waiting', views)

  await letIn('Wanjiru')
  await heading(wanjiru, 'Which one is you?')
  await expect(wanjiru.getByRole('link', { name: /^Otieno/ })).toBeVisible({ timeout: 30_000 })
  await shoot(wanjiru, 'app', 'join-who', 'A relative just let in, asked who they are', views)

  const chege = await join(await invite('Chege', 'Only look'), 'Chege', 3)
  await letIn('Chege')
  await heading(chege, 'Which one is you?')
  await chege.getByRole('button', { name: 'I am not in it yet' }).click()
  await expect(chege.getByText('You can look.')).toBeVisible({ timeout: 30_000 })
  await written(chege)
  await shoot(chege, 'app', 'home-view-only', 'Home for a member who may only look', views)

  await keeperContext.close()
})

test('the site, as a visitor sees it', async ({ browser }) => {
  const dist = new URL('../../apps/site/dist/', import.meta.url).pathname
  const types: Record<string, string> = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
  }
  const server = createServer((request, response) => {
    let file = join(dist, normalize(new URL(request.url!, 'http://x').pathname))
    if (statSync(file, { throwIfNoEntry: false })?.isDirectory()) file = join(file, 'index.html')
    try {
      response.writeHead(200, {
        'content-type': types[extname(file)] ?? 'application/octet-stream',
      })
      response.end(readFileSync(file))
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const site = `http://localhost:${(server.address() as { port: number }).port}`
  const pages = [
    { name: 'landing', path: '/', says: 'The landing page' },
    { name: 'help', path: '/help/', says: 'The Help index' },
    { name: 'guide', path: '/help/create-account/', says: 'One Help guide, “create account”' },
  ]
  for (const look of looks) {
    const context = await browser.newContext({
      viewport: { width: look.width, height: look.height },
      colorScheme: look.theme,
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    for (const { name, path, says } of pages) {
      await page.goto(site + path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await shoot(page, 'site', name, says, [look], false)
    }
    await context.close()
  }
  server.close()
})

test.afterAll(() => {
  // A screen that is no longer drawn leaves no picture behind.
  const kept = new Set(listed.map(({ file }) => file))
  for (const dir of ['app', 'site']) {
    for (const file of readdirSync(`${out}${dir}`)) {
      if (!kept.has(`${dir}/${file}`)) rmSync(`${out}${dir}/${file}`)
    }
  }
  const lines = listed
    .sort((a, b) => a.file.localeCompare(b.file))
    .map(({ file, says }) => `- \`${file}\`: ${says}`)
  writeFileSync(
    `${out}README.md`,
    [
      '# Screens',
      '',
      'Every main screen of the app and the site, drawn with an invented family (the Ochieng family) and invented dates. Redraw them all with:',
      '',
      '```',
      'mise run screens',
      '```',
      '',
      'File names read `<screen>-<width>-<light|dark|simple>.png`. `simple` is 390 wide in Simple mode with Biggest text. The site has no Simple mode, so it has the first four only.',
      '',
      ...lines,
      '',
    ].join('\n'),
  )
})
