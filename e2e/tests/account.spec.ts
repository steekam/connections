/** Accounts: sign up, recovery page, lock and unlock, backup and restore, adding a phone. */
import { randomBytes } from 'node:crypto'
import type { Browser, Page } from 'flashwright/test'
import { go } from './family-data'
import { expect, test } from './fixtures'

const PASSWORD = 'mango tree by the river'

// A new address each time: sign-in attempts are limited per address.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'cf-connecting-ip': randomBytes(8).toString('hex') })
})

const heading = (page: Page, name: string) =>
  expect(page.getByRole('heading', { level: 1, name })).toBeVisible()

/** Welcome to the first person on the tree. Returns the login and the recovery words. */
const signUp = async (page: Page, lock: 'password' | 'passkey' = 'password') => {
  const login = `${randomBytes(6).toString('hex')}@example.org`
  await page.goto('/welcome')
  await page.getByRole('link', { name: 'Start my family' }).click()
  await page.getByRole('link', { name: 'It is for me' }).click()
  await page.getByLabel('Your first name').fill('Amina')
  await page.getByRole('button', { name: 'Continue' }).click()
  await heading(page, 'Lock your family')
  if (lock === 'passkey') {
    await page.getByRole('button', { name: 'Use my fingerprint or face' }).click()
  } else {
    const instead = page.getByRole('button', { name: 'Use a password instead' })
    // Phones without a fingerprint or face are asked for a password straight away.
    await expect(instead.or(page.getByLabel('Choose a password'))).toBeVisible()
    if (await instead.isVisible()) await instead.click()
    await page.getByLabel('Phone number or email').fill(login)
    await page.getByLabel('Choose a password').fill(PASSWORD)
    await page.getByRole('button', { name: 'Continue' }).click()
  }

  await heading(page, 'Your recovery page')
  const done = page.getByRole('button', { name: 'Done' })
  await expect(done).toBeDisabled()
  const words = (await page.locator('.recovery-words li').allTextContents()).join(' ')
  expect(words.split(' ')).toHaveLength(24)
  await page.getByRole('switch', { name: 'I have printed or saved this page' }).click()
  await done.click()

  await heading(page, 'Let’s start with you')
  await expect(page.getByLabel('First name')).toHaveValue('Amina')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Amina/ })).toBeVisible()
  return { login, words }
}

const lockAndUnlock = async (page: Page, unlock: () => Promise<void>) => {
  await go(page, '/me')
  // By keyboard: the "Added" message may still be over the bottom of the screen.
  await page.getByRole('button', { name: 'Lock Tawi' }).press('Enter')
  await heading(page, 'Open Tawi')
  await expect(page.getByText('Amina')).toBeHidden()
  await unlock()
  await heading(page, 'Amina’s family')
  await expect(page.getByText('Your recovery page is not saved')).toBeHidden()
}

const typePassword = async (page: Page, password: string) => {
  await page.getByLabel('Your password').fill(password)
  await page.getByRole('button', { name: 'Open', exact: true }).click()
}

/** No stored row may hold a name in the clear. */
const readable = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('tawi')
      request.onsuccess = () => resolve(request.result)
    })
    let all = ''
    for (const name of db.objectStoreNames) {
      const rows = await new Promise<unknown[]>((resolve) => {
        const request = db.transaction(name).objectStore(name).getAll()
        request.onsuccess = () => resolve(request.result)
      })
      all += JSON.stringify(rows, (_key, value: unknown) =>
        value instanceof Uint8Array ? new TextDecoder().decode(value) : value,
      )
    }
    return all.includes('Amina')
  })

test('sign up with a password, save the recovery page, lock and unlock', async ({ page }) => {
  await signUp(page)
  expect(await readable(page)).toBe(false)
  await lockAndUnlock(page, async () => {
    await typePassword(page, 'not the password at all')
    await expect(page.locator('.problem')).toContainText('does not match')
    await typePassword(page, PASSWORD)
  })
})

test('sign up and unlock with a passkey', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium has a virtual authenticator')
  const session = await context.newCDPSession(page)
  await session.send('WebAuthn.enable')
  await session.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      hasPrf: true,
    },
  })
  await signUp(page, 'passkey')
  await lockAndUnlock(page, () =>
    page.getByRole('button', { name: 'Use my fingerprint or face' }).click(),
  )
})

const freshPhone = async (browser: Browser) => {
  const { baseURL, ignoreHTTPSErrors, viewport } = test.info().project.use
  const context = await browser.newContext({
    baseURL: baseURL!,
    ignoreHTTPSErrors: ignoreHTTPSErrors ?? false,
    viewport: viewport ?? null,
    extraHTTPHeaders: { 'cf-connecting-ip': randomBytes(8).toString('hex') },
  })
  context.setDefaultTimeout(30_000)
  const page = await context.newPage()
  return page
}

test('back up, then restore on a fresh phone signed in with the password', async ({
  page,
  browser,
}) => {
  // A headless browser has no share sheet to choose from, so take the download.
  await page.addInitScript(() => Object.assign(navigator, { canShare: undefined }))
  const { login, words } = await signUp(page)
  await go(page, '/me/export')
  await expect(page.getByText('Your recovery page opens it.')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save a backup' }).click()
  const file = await (await download).path()

  const other = await freshPhone(browser)
  await other.goto('/sign-in')
  await other.getByLabel('Phone number or email').fill(login)
  await other.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await other.getByRole('button', { name: 'Sign in with password' }).click()
  await heading(other, 'Bring your family back')
  await other.getByLabel('Backup file').setInputFiles(file)
  await other.getByRole('button', { name: 'Restore' }).click()
  await other.getByLabel('The 24 words on your recovery page').fill(words)
  await other.getByRole('button', { name: 'Restore' }).click()
  await heading(other, 'Amina’s family')
  await other.context().close()
})

test('the recovery page brings the account to a fresh phone', async ({ page, browser }) => {
  const { words } = await signUp(page)
  const other = await freshPhone(browser)
  await other.goto('/recover/page')
  await other.getByLabel('Or type the 24 words').fill(words)
  await other.getByRole('button', { name: 'Continue' }).click()
  await heading(other, 'Lock this phone')
  const instead = other.getByRole('button', { name: 'Use a password instead' })
  await expect(instead.or(other.getByLabel('Choose a password'))).toBeVisible()
  if (await instead.isVisible()) await instead.click()
  await other.getByLabel('Choose a password').fill('a different phone password')
  await other.getByRole('button', { name: 'Continue' }).click()
  await heading(other, 'Bring your family back')
  await other.context().close()
})

/** Stands in for the camera: a video of whatever picture the test shows it. */
const fakeCamera = () => {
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

test('add a phone: the old phone scans the new one', async ({ page, browser }) => {
  await page.addInitScript(fakeCamera)
  await signUp(page)

  const other = await freshPhone(browser)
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
  await expect(other.getByText('Amina')).toBeVisible()
  const code = await page.locator('.safety-code').textContent()
  await expect(other.locator('.safety-code')).toHaveText(code!)
  await other.getByRole('button', { name: 'Yes, it is me' }).click()
  const instead = other.getByRole('button', { name: 'Use a password instead' })
  await expect(instead.or(other.getByLabel('Choose a password'))).toBeVisible()
  if (await instead.isVisible()) await instead.click()
  await other.getByLabel('Choose a password').fill('the second phone password')
  await other.getByRole('button', { name: 'Continue' }).click()
  await heading(other, 'Bring your family back')

  await go(page, '/me/devices')
  await expect(page.getByText('Another phone')).toBeVisible()
  await other.context().close()
})
