/**
 * Draws every main screen of the app and the site into docs/design/screens, with an invented family.
 * Also draws the pictures of the Help guides into apps/site/public/help, one for each `Image:` line.
 */
import { randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import type { Fixture } from '@tawi/domain/fixtures'
import type { Browser, BrowserContext, Page } from 'flashwright/test'
import { go, lock, PASSWORD, personPath, sample, seedFamily, written } from '../tests/family-data'
import { expect, quiet, test } from '../tests/fixtures'
import {
  addPerson,
  heading,
  makeAccount,
  noShareSheet,
  saveBackup,
  savePhoto,
  startFamily,
} from '../tests/shared-family'
import { guideFamily } from './guide-family'

const out = new URL('../../docs/design/screens/', import.meta.url).pathname
const helpDir = new URL('../../apps/site/public/help/', import.meta.url).pathname
const guidesDir = new URL('../../apps/site/src/guides/', import.meta.url).pathname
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
  // The tree scrolls to its first house after it draws; wait until nothing scrolls any more.
  const offsets = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('*')]
        .filter((el) => el.scrollTop || el.scrollLeft)
        .map((el) => `${el.scrollTop},${el.scrollLeft}`)
        .join(' '),
    )
  let before = await offsets()
  for (;;) {
    await pause(250)
    const now = await offsets()
    if (now === before) break
    before = now
  }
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
    await expect(page).toHaveScreenshot(['docs', 'design', 'screens', dir, file], {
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

/** The pictures the Help guides name, one for each `Image:` line. */
const pictures = readdirSync(guidesDir).flatMap((guide) =>
  [
    ...readFileSync(join(guidesDir, guide), 'utf8').matchAll(/^\s*[-*]\s+Image:\s*(\S+)\s*\|/gm),
  ].map((line) => line[1]!),
)
const drawn = new Set<string>()

/** Draws what the phone shows into the Help folder: 390 wide, light, normal writing size. */
const draw = async (page: Page, file: string, hideSquare = false) => {
  expect(pictures, file).toContain(file)
  await dress(page, looks[0]!, false)
  // A square code opens an account, so the picture shows a grey square in its place.
  if (hideSquare) {
    await page.evaluate(() => {
      for (const path of document.querySelectorAll('svg.qr path')) path.remove()
      for (const back of document.querySelectorAll('svg.qr rect'))
        back.setAttribute('fill', '#cfc7bd')
    })
  }
  await still(page)
  await expect(page).toHaveScreenshot(['apps', 'site', 'public', 'help', file], {
    animations: 'disabled',
    caret: 'hide',
  })
  drawn.add(file)
}

/** A plain drawing of a face, as the phone's camera would hand it over. */
const face = async (page: Page, backdrop: string, skin: string, shirt: string) => {
  const address = await page.evaluate(
    ([back, head, clothes]) => {
      const canvas = document.createElement('canvas')
      canvas.width = 1200
      canvas.height = 1600
      const context = canvas.getContext('2d')!
      const spot = (color: string, x: number, y: number, size: number) => {
        context.fillStyle = color
        context.beginPath()
        context.arc(x, y, size, 0, 7)
        context.fill()
      }
      context.fillStyle = back!
      context.fillRect(0, 0, 1200, 1600)
      spot(clothes!, 600, 1500, 420)
      spot(head!, 600, 800, 330)
      spot('#1b1b1b', 480, 740, 36)
      spot('#1b1b1b', 720, 740, 36)
      return canvas.toDataURL('image/jpeg', 0.92)
    },
    [backdrop, skin, shirt],
  )
  return {
    name: 'face.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(address.split(',')[1]!, 'base64'),
  }
}

const faces: Record<'amina' | 'kipchumba' | 'grace' | 'peter', [string, string, string]> = {
  amina: ['#9cc5a1', '#7b4a2d', '#2b4c7e'],
  kipchumba: ['#d8b26a', '#5e3a22', '#2b4c7e'],
  grace: ['#e3a6a0', '#8a5a3a', '#7a2f4f'],
  peter: ['#a7bfd8', '#6b4228', '#444444'],
}

const choosePhoto = async (page: Page, who: keyof typeof faces, frame = false) => {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose a photo' }).click()
  await (await chooser).setFiles(await face(page, ...faces[who]))
  await expect(page.getByRole('button', { name: 'Save photo' })).toBeEnabled({
    timeout: 30_000,
  })
  if (frame) return
  await savePhoto(page)
}

/** A message that has done its job would sit over the buttons at the foot of the screen. */
const dismissMessages = async (page: Page) => {
  const close = page.getByRole('button', { name: 'Close this message' })
  while (await close.count()) await close.first().click()
  await expect(page.locator('.toast')).toHaveCount(0)
}

/** The tree draws again when a photo arrives, and moves a little; a picture waits until it stops. */
const treeSettled = async (page: Page) => {
  const cards = page.locator('.chart-card')
  let before = ''
  for (let steady = 0; steady < 5;) {
    await pause(200)
    const now = await cards.evaluateAll((all) =>
      JSON.stringify(all.map((card) => card.getBoundingClientRect())),
    )
    steady = now === before ? steady + 1 : 0
    before = now
  }
}

const guideId = (family: Fixture, label: string) => family.people[label]!

const guideCard = (page: Page, family: Fixture, label: string) =>
  page.locator(`.chart-card[data-person="${guideId(family, label)}"]`)

test('the guides, as a new account', async ({ browser }) => {
  test.setTimeout(300_000)
  const context = await steadyContext(browser, { theme: 'light' })
  await seedRandom(context, 13)
  const page = await context.newPage()
  await page.goto('/welcome')
  await page.getByRole('link', { name: 'Start my family' }).click()
  await expect(page.getByLabel('Your first name')).toBeVisible()
  await draw(page, '01-sign-up.png')
  await page.getByLabel('Your first name').fill('Amina')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Lock your family' })).toBeVisible()
  const instead = page.getByRole('button', { name: 'Use a password instead' })
  const password = page.getByLabel('Choose a password')
  await expect(instead.or(password)).toBeVisible()
  if (await instead.isVisible()) await instead.click()
  await page.getByLabel('Phone number or email').fill('amina@example.org')
  await password.fill(PASSWORD)
  await draw(page, '02-lock.png')
  await page.getByRole('button', { name: 'Continue' }).click()
  await heading(page, 'Your recovery page')
  await draw(page, '03-recovery-page.png', true)
  await page.getByRole('switch', { name: 'I have printed or saved this page' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await heading(page, 'Add your name')
  await page.getByLabel('First name').fill('Amina')
  await page.getByLabel('Family name').fill('Kiptoo')
  await page.getByText('More about you', { exact: true }).click()
  await page.getByRole('radio', { name: 'Female', exact: true }).click()
  await page.getByLabel('Year born').fill('1968')
  const clan = page.getByLabel('Clan', { exact: true })
  await clan.fill('Kakello')
  await clan.scrollIntoViewIfNeeded()
  await draw(page, '04-first-person.png')
  await context.close()
})

const guideContext = async (browser: Browser, fixture: Fixture, fixedClock = true) => {
  const context = await steadyContext(browser, { theme: 'light' }, fixedClock)
  await context.addInitScript(noShareSheet)
  const page = await context.newPage()
  await seedFamily(page, fixture, 'amina')
  await go(page, '/')
  return { context, page }
}

/** The recovery page is saved first, as a keeper does before sharing or taking a backup. */
const saveRecoveryPage = async (page: Page) => {
  await visit(page, '/recovery-kit')
  await page.getByRole('switch', { name: 'I have printed or saved this page' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page).toHaveURL((url) => url.pathname !== '/recovery-kit')
}

test('the guides, with the family on the phone', async ({ browser }) => {
  test.setTimeout(600_000)
  const family = guideFamily()
  const who = (label: string) => guideId(family, label)
  const { context, page } = await guideContext(browser, family)

  await visit(page, '/search?q=mercy')
  await expect(page.getByRole('link', { name: /^Mercy Chebet/ })).toBeVisible()
  await draw(page, '09-search.png')

  await visit(page, `/connections/finder?a=${who('amina')}&b=${who('mercy')}`)
  await expect(page.locator('.verdict[role="status"]')).toBeVisible()
  await draw(page, '10-related.png')

  await visit(page, `/connections/couple?a=${who('amina')}&b=${who('mercy')}`)
  await page.getByRole('button', { name: 'We are both here. Show us' }).click()
  await expect(page.getByRole('button', { name: 'We are both here. Show us' })).toBeHidden()
  await draw(page, '11-couple-check.png')

  await visit(page, '/feedback')
  await page.getByText('How is Tawi for you?').scrollIntoViewIfNeeded()
  // The build's version changes with every commit, and a picture should not.
  await page.evaluate(() => {
    for (const value of document.querySelectorAll('.sent-details dd')) {
      if (/^\d+\.\d+\.\d+ \(/.test(value.textContent ?? '')) value.textContent = '1.0.0 (3f9c2a1e)'
    }
  })
  await draw(page, '12-feedback.png')
  await page
    .getByLabel('Tell us in your own words')
    .fill('The writing on the tree is small for me.')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('Thank you. Your message was sent.')).toBeVisible()
  await draw(page, '13-feedback-sent.png')

  await saveRecoveryPage(page)
  await visit(page, '/me/export')
  await draw(page, '19-backup.png')
  await visit(page, '/me/add-phone')
  await draw(page, '24-add-phone-old.png')

  const backup = await saveBackup(page)
  const fresh = await steadyContext(browser, { theme: 'light' })
  await seedRandom(fresh, 7)
  const newPhone = await fresh.newPage()
  await newPhone.goto('/sign-up')
  await makeAccount(newPhone, 'Amina', 'amina.again@example.org')
  await heading(newPhone, 'Add your name')
  await go(newPhone, '/me/restore')
  await newPhone.getByLabel('Backup file').setInputFiles({
    name: 'tawi-backup-2026-06-15.tawi',
    mimeType: 'application/octet-stream',
    buffer: readFileSync(backup),
  })
  await expect(newPhone.getByText(/^Saved on \d{1,2} [A-Z][a-z]+ \d{4}\.$/)).toBeVisible()
  await draw(newPhone, '20-restore.png')
  await newPhone.getByRole('button', { name: 'Restore' }).click()
  await expect(newPhone.getByLabel('The 24 words on your recovery page')).toBeVisible()
  await draw(newPhone, '21-restore-words.png')
  await fresh.close()

  const faceOf = (label: string) => page.getByRole('img', { name: `Photo of ${label}` })
  for (const [label, who] of [
    ['Kipchumba', 'kipchumba'],
    ['Amina', 'amina'],
  ] as const) {
    await visit(page, `/family/person/${guideId(family, who)}`)
    await page.getByRole('button', { name: 'Add a photo' }).click()
    await choosePhoto(page, who)
    await expect(faceOf(label)).toBeVisible({ timeout: 30_000 })
    await written(page)
  }
  await dismissMessages(page)
  await visit(page, `/family/person/${who('grace')}`)
  await page.getByRole('button', { name: 'Add a photo' }).click()
  await expect(page.getByRole('button', { name: 'Take a photo' })).toBeVisible()
  await draw(page, '25-photo-add.png')
  await choosePhoto(page, 'grace', true)
  await draw(page, '26-photo-frame.png')
  await savePhoto(page)
  await expect(faceOf('Grace')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible()
  await page.evaluate(() => document.scrollingElement?.scrollTo(0, 0))
  await draw(page, '27-photo-saved.png')
  await written(page)
  await dismissMessages(page)
  await visit(page, '/family/tree')
  await page.getByRole('button', { name: 'Whole family' }).click()
  await expect(page.locator('.chart-card image')).toHaveCount(3, { timeout: 30_000 })
  await treeSettled(page)
  await draw(page, '31-photos-on-tree.png')

  await context.close()

  const lost = await steadyContext(browser, { theme: 'light' })
  await seedRandom(lost, 11)
  const away = await lost.newPage()
  await away.goto('/link-phone')
  await expect(away.getByRole('img', { name: 'Code for your old phone to scan' })).toBeVisible()
  await draw(away, '22-new-phone.png', true)
  await away.goto('/recover')
  await away.getByRole('link', { name: 'Use my recovery page' }).click()
  await heading(away, 'Use your recovery page')
  await draw(away, '23-recovery-page-entry.png')
  await lost.close()
})

test('the guides, before Grace is added', async ({ browser }) => {
  test.setTimeout(300_000)
  const family = guideFamily(false)
  const { context, page } = await guideContext(browser, family)

  await visit(page, `/family/tree/${guideId(family, 'amina')}`)
  await guideCard(page, family, 'amina').click()
  await expect(guideCard(page, family, 'amina')).toHaveAttribute('aria-pressed', 'true')
  await draw(page, '08-family-tree-zoomed.png')

  await visit(page, `/family/person/${guideId(family, 'kipchumba')}/add/partner`)
  await page.getByLabel('First name').fill('Grace')
  await page.getByLabel('Family name').fill('Chebet')
  await page.getByRole('radio', { name: 'Second wife' }).scrollIntoViewIfNeeded()
  await draw(page, '05-second-wife.png')
  await context.close()
})

test('the guides, as a relative who joins sees them', async ({ browser }) => {
  test.setTimeout(600_000)
  const family = guideFamily()
  const { context, page: keeper } = await guideContext(browser, family, false)
  await saveRecoveryPage(keeper)
  await go(keeper, '/family/share')
  await expect(keeper.getByRole('list', { name: 'Members' })).toBeVisible({
    timeout: 30_000,
  })
  await keeper.getByLabel('Their name').fill('Faith')
  await keeper.getByRole('button', { name: 'Make an invite' }).click()
  const link = (await keeper.getByTestId('invite-link').textContent({ timeout: 30_000 }))!.trim()

  const joining = await steadyContext(browser, {}, false)
  await seedRandom(joining, 5)
  const faith = await joining.newPage()
  await faith.goto(link)
  await faith.getByRole('link', { name: 'Create my account' }).click()
  await makeAccount(faith, 'Faith', 'faith.joins@example.org')
  await heading(faith, 'You are invited')
  await faith.getByRole('button', { name: 'Ask to join' }).click()
  await expect(faith.getByRole('heading', { name: 'Waiting for them to let you in' })).toBeVisible({
    timeout: 30_000,
  })
  await expect(faith.getByTestId('safety-code')).toBeVisible()
  await draw(faith, '15-join-waiting.png')

  await go(keeper, '/')
  const waiting = keeper.getByRole('region', { name: /^Faith wants to join/ })
  await waiting.getByRole('link', { name: 'Check and let them in' }).click({ timeout: 45_000 })
  await keeper.getByRole('button', { name: 'The numbers match, let them in' }).click()
  await expect(keeper.getByRole('list', { name: 'Members' })).toContainText('Faith', {
    timeout: 30_000,
  })
  await heading(faith, 'Which one is you?')
  await faith.getByRole('link', { name: /^Faith/ }).click({ timeout: 30_000 })
  await visit(faith, '/family/tree')
  await faith.getByRole('button', { name: 'Whole family' }).click()
  await written(faith)
  await treeSettled(faith)
  await draw(faith, '17-shared-tree.png')
  await joining.close()
  await context.close()
})

test('the guides, as a relative answers a link', async ({ browser }) => {
  test.setTimeout(600_000)
  const family = guideFamily()
  const { context, page: keeper } = await guideContext(browser, family, false)
  await visit(keeper, `/family/person/${guideId(family, 'grace')}`)
  await keeper.getByRole('button', { name: 'Ask for their side', exact: true }).click()
  const link = (await keeper.getByTestId('form-link').textContent({ timeout: 30_000 }))!.trim()

  const visiting = await steadyContext(browser, {}, false)
  const mary = await visiting.newPage()
  await mary.goto(link)
  await heading(mary, 'Tell us about your family')
  await mary.getByRole('textbox', { name: 'Your name', exact: true }).fill('Mary')
  await mary.getByRole('radio', { name: 'Yes, one or both' }).click()
  await mary.getByRole('textbox', { name: 'Grace’s father', exact: true }).fill('Peter Chebet')
  await mary.getByRole('button', { name: 'Add a photo of Peter Chebet', exact: true }).click()
  const chooser = mary.waitForEvent('filechooser')
  await mary.getByRole('button', { name: 'Choose a photo', exact: true }).click()
  await (await chooser).setFiles(await face(mary, ...faces.peter))
  const father = mary.getByRole('img', { name: 'Photo of Peter Chebet' })
  await expect(father).toHaveJSProperty('naturalWidth', 640)
  await mary
    .getByRole('textbox', { name: 'Grace’s father', exact: true })
    .evaluate((box) => box.parentElement!.scrollIntoView({ block: 'start' }))
  await draw(mary, '28-relative-photo.png')
  await mary.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(mary.getByRole('heading', { name: 'Is this right?' })).toBeVisible()
  await expect(mary.getByRole('region', { name: 'Your photos' }).getByRole('img')).toBeVisible()
  await draw(mary, '29-is-this-right.png')
  await mary.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(mary.getByRole('status').filter({ hasText: /^Sent\./ })).toBeVisible({
    timeout: 30_000,
  })
  await visiting.close()

  await go(keeper, '/')
  await expect(keeper.getByRole('heading', { name: '1 answer waiting from Mary' })).toBeVisible({
    timeout: 30_000,
  })
  await keeper.getByRole('link', { name: 'Review suggestions' }).click()
  await heading(keeper, 'Review suggestions')
  await expect(keeper.getByRole('img', { name: 'Photo of Peter Chebet' })).toBeVisible({
    timeout: 30_000,
  })
  await draw(keeper, '30-review.png')
  await context.close()
})

// Only a full run that passed may prune pictures or rewrite the list: a failed or filtered run
// has not drawn every screen. `mise run screens` sets SCREENS_FULL.
let failed = false
test.afterEach(() => {
  const info = test.info()
  if (info.status !== info.expectedStatus) failed = true
})

test.afterAll(() => {
  if (failed || process.env.SCREENS_FULL !== '1') return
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
  // Every picture a guide names is drawn, and the Help folder holds no other.
  expect([...drawn].sort()).toEqual([...new Set(pictures)].sort())
  for (const file of readdirSync(helpDir)) {
    if (!drawn.has(file)) rmSync(`${helpDir}${file}`)
  }
})
