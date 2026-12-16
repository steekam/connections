/** Helpers for tests with two phones on one shared family. */
import { randomBytes } from 'node:crypto'
import type { Browser, Page } from 'flashwright/test'
import { go, lock } from './family-data'
import { expect, test, track } from './fixtures'

export const PASSWORD = 'mango tree by the river'

export const phone = async (browser: Browser) => {
  const { baseURL, ignoreHTTPSErrors, viewport } = test.info().project.use
  const context = await browser.newContext({
    baseURL: baseURL!,
    ignoreHTTPSErrors: ignoreHTTPSErrors ?? false,
    viewport: viewport ?? null,
    // A new address each time: sign-in attempts are limited per address.
    extraHTTPHeaders: { 'cf-connecting-ip': randomBytes(8).toString('hex') },
  })
  context.setDefaultTimeout(30_000)
  const page = await context.newPage()
  track(page)
  return page
}

export const heading = (page: Page, name: string | RegExp) =>
  expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 30_000 })

/** From "Create your account" to the saved recovery page. Returns the 24 recovery words. */
export const makeAccount = async (
  page: Page,
  name: string,
  login = `${randomBytes(6).toString('hex')}@example.org`,
  options: { sex?: 'Female' | 'Male'; simple?: boolean; start?: boolean } = {},
): Promise<string> => {
  await page.getByLabel('Your first name').fill(name)
  if (options.sex) await page.getByRole('radio', { name: options.sex, exact: true }).click()
  if (options.simple) await page.getByRole('switch', { name: 'Simple mode' }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await heading(page, 'Lock your family')
  const instead = page.getByRole('button', { name: 'Use a password instead' })
  await expect(instead.or(page.getByLabel('Choose a password'))).toBeVisible()
  if (await instead.isVisible()) await instead.click()
  await page.getByLabel('Phone number or email').fill(login)
  await page.getByLabel('Choose a password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Continue' }).click()
  await heading(page, 'Your recovery page')
  const words = (await page.locator('.recovery-words li').allTextContents()).join(' ')
  await page.getByRole('switch', { name: 'I have printed or saved this page' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  // Joining, helping and restoring carry on elsewhere; everyone else starts their family here.
  if (options.start !== false) {
    await page.getByRole('button', { name: 'Add my name' }).click()
    await expect(page).not.toHaveURL((url) => url.pathname === '/')
  } else await expect(page).not.toHaveURL(/recovery-kit/)
  return words
}

export const addPerson = async (page: Page, name: string) => {
  await go(page, '/family/add/new')
  await page.getByLabel('First name').fill(name)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.toast').getByText(`Added ${name} to the family.`)).toBeVisible()
  // Saving leaves the form a moment later, and would undo a move made before then.
  await expect(page).toHaveURL((url) => url.pathname !== '/family/add/new')
}

export const sees = async (page: Page, name: string) => {
  await go(page, '/family/list')
  await go(page, '/search')
  await page.getByRole('searchbox').fill(name)
  await expect(page.getByRole('link', { name: new RegExp(name) }).first()).toBeVisible({
    timeout: 30_000,
  })
}

/** A new account with a family and a first person, ready to be shared. */
export const startFamily = async (page: Page, name: string, relative: string, login?: string) => {
  await page.goto('/sign-up')
  const words = await makeAccount(page, name, login)
  await heading(page, new RegExp(name))
  await addPerson(page, relative)
  return words
}

/** The phone has no share sheet to choose from, so the backup is taken as a download. */
export const noShareSheet = () => Object.assign(navigator, { canShare: undefined })

/** Saves a backup with the recovery page and returns the path of the file. */
export const saveBackup = async (page: Page): Promise<string> => {
  await go(page, '/me/export')
  await expect(page.getByText('Your recovery page opens it.')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save a backup' }).click()
  return (await (await download).path())!
}

/** Chooses a backup file on the restore screen and gives the recovery words when asked. */
export const restoreFrom = async (page: Page, file: string, words: string) => {
  await go(page, '/me/restore')
  await page.getByLabel('Backup file').setInputFiles(file)
  await expect(page.getByText(/^Saved on \d{1,2} [A-Z][a-z]+ \d{4}\.$/)).toBeVisible()
  await page.getByRole('button', { name: 'Restore' }).click()
  await page.getByLabel('The 24 words on your recovery page').fill(words)
  await page.getByRole('button', { name: 'Restore' }).click()
}

/** Passes by "Which one is you?", which a relative is asked once they are let in. */
export const notInIt = (page: Page) =>
  page.getByRole('button', { name: 'I am not in it yet' }).click()

/** The owner invites a second keeper, who joins and is let in. Returns the new keeper's phone. */
export const shareWith = async (page: Page, browser: Browser, keeper: string) => {
  await go(page, '/family/share')
  await expect(page.getByRole('heading', { name: 'First, choose a second keeper' })).toBeVisible()
  // The member list arrives a moment later and moves the button.
  await expect(page.getByRole('list', { name: 'Members' })).toBeVisible({ timeout: 30_000 })
  await page.getByLabel('Their name').fill(keeper)
  await page.getByRole('button', { name: 'Make an invite' }).click()
  const link = (await page.getByTestId('invite-link').textContent({ timeout: 30_000 }))!.trim()

  const other = await phone(browser)
  await other.goto(link)
  await expect(other.getByText('has asked you to join')).toBeVisible({ timeout: 30_000 })
  await other.getByRole('link', { name: 'Create my account' }).click()
  await makeAccount(other, keeper, undefined, { start: false })
  await heading(other, 'You are invited')
  await other.getByRole('button', { name: 'Ask to join' }).click()
  const code = (await other.getByTestId('safety-code').textContent({ timeout: 30_000 }))!.trim()
  await expect(page.getByTestId('safety-code')).toHaveText(code, { timeout: 30_000 })
  await page.getByRole('button', { name: 'The numbers match, let them in' }).click()
  await expect(page.getByRole('list', { name: 'Members' })).toContainText(keeper, {
    timeout: 30_000,
  })
  await notInIt(other)
  return other
}

export const lockAndOpen = async (page: Page) => {
  await lock(page)
  await page.getByLabel('Your password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Open', exact: true }).click()
}

/** Stands in for the camera: a video of whatever picture the test shows it. */
export const fakeCamera = () => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 600
  const context = canvas.getContext('2d')!
  let picture: HTMLImageElement | undefined
  setInterval(() => {
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 600, 600)
    if (picture) context.drawImage(picture, 20, 20, 560, 560)
  }, 100)
  Object.assign(window, {
    showToCamera: async (source: string) => {
      const image = new Image()
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`
      await image.decode()
      picture = image
    },
  })
  // On the prototype: WebKit does not keep a replacement set on the object itself.
  MediaDevices.prototype.getUserMedia = async () => canvas.captureStream(10)
}

/**
 * The old phone (whose page has `fakeCamera` as an init script) scans a new phone's code and
 * sends the account over. Returns the new phone, locked with `PASSWORD`, at its first screen.
 */
export const linkSecondPhone = async (page: Page, browser: Browser, owner: string) => {
  const other = await phone(browser)
  await other.goto('/link-phone')
  const square = other.getByRole('img', { name: 'Code for your old phone to scan' })
  await expect(square).toBeVisible()
  const source = await square.evaluate((svg) => {
    const copy = svg.cloneNode(true) as SVGElement
    copy.setAttribute('width', '560')
    copy.setAttribute('height', '560')
    return new XMLSerializer().serializeToString(copy)
  })
  await go(page, '/me/add-phone')
  await page.getByRole('button', { name: 'Open the camera' }).click()
  await page.evaluate(
    (svg) =>
      (window as unknown as { showToCamera: (s: string) => Promise<void> }).showToCamera(svg),
    source,
  )
  await expect(page.getByText('This gives that phone your whole account')).toBeVisible()
  await page.getByRole('button', { name: 'I am holding it' }).click()
  await page.getByLabel('Your password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Send to the new phone' }).click()
  await expect(page.getByText('The new phone asks')).toBeVisible()

  await heading(other, 'Is this you?')
  await expect(other.getByText(owner)).toBeVisible()
  const code = await page.locator('.safety-code').textContent()
  await expect(other.locator('.safety-code')).toHaveText(code!)
  await other.getByRole('button', { name: 'Yes, it is me' }).click()
  const instead = other.getByRole('button', { name: 'Use a password instead' })
  await expect(instead.or(other.getByLabel('Choose a password'))).toBeVisible()
  if (await instead.isVisible()) await instead.click()
  await other.getByLabel('Choose a password').fill(PASSWORD)
  await other.getByRole('button', { name: 'Continue' }).click()
  // The phone stores the account and opens the family before it leaves; moving on sooner races it.
  await expect(other).toHaveURL((url) => url.pathname !== '/link-phone', { timeout: 30_000 })
  return other
}

/** A chosen picture waits to be framed; as it is, in the middle, one press saves it. */
export const savePhoto = (page: Page) => page.getByRole('button', { name: 'Save photo' }).click()
