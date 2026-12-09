/** Accounts: sign up, recovery page, lock and unlock, backup and restore, adding a phone. */
import { randomBytes } from 'node:crypto'
import type { Browser, Page } from 'flashwright/test'
import { go, lock } from './family-data'
import { expect, test } from './fixtures'
import { fakeCamera } from './shared-family'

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

  await heading(page, 'Add your name')
  await expect(page.getByLabel('First name')).toHaveValue('Amina')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Amina/ })).toBeVisible()
  return { login, words }
}

/** The family's locked copy is on the server, so another phone can bring it back. */
const keptOnServer = (page: Page) =>
  expect(page.getByRole('button', { name: 'Saved everywhere' })).toBeVisible({ timeout: 30_000 })

const lockAndUnlock = async (page: Page, unlock: () => Promise<void>) => {
  // By keyboard: the "Added" message may still be over the bottom of the screen.
  await lock(page)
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
  await keptOnServer(page)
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
  // The family comes from the server: no backup file is needed.
  await heading(other, 'Amina’s family')
  // The backup is an extra copy. Restoring it over the same family adds nothing.
  await go(other, '/me/restore')
  await other.getByLabel('Backup file').setInputFiles(file)
  await other.getByRole('button', { name: 'Restore' }).click()
  await other.getByLabel('The 24 words on your recovery page').fill(words)
  await other.getByRole('button', { name: 'Restore' }).click()
  await expect(other.getByText('Everything in this backup is already in your family.')).toBeVisible(
    { timeout: 30_000 },
  )
  await other.context().close()
})

test('the recovery page brings the account to a fresh phone', async ({ page, browser }) => {
  const { words } = await signUp(page)
  await keptOnServer(page)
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
  await heading(other, 'Amina’s family')
  await other.context().close()
})

test('add a phone: the old phone scans the new one', async ({ page, browser }) => {
  await page.addInitScript(fakeCamera)
  await signUp(page)
  await keptOnServer(page)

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
  await heading(other, 'Amina’s family')

  await go(page, '/me/devices')
  await expect(page.getByText('Another phone')).toBeVisible()
  await other.context().close()
})

test('Ways back in names the way this account signs in', async ({ page }) => {
  await signUp(page)
  await keptOnServer(page)
  await go(page, '/me/ways')
  await expect(page.getByTestId('way-everywhere')).toContainText('sign in with your password and')
})

test('the recovery page keeps its words until it is saved', async ({ page }) => {
  await page.goto('/sign-up')
  await page.getByLabel('Your first name').fill('Amina')
  await page.getByRole('button', { name: 'Continue' }).click()
  await heading(page, 'Lock your family')
  const instead = page.getByRole('button', { name: 'Use a password instead' })
  await expect(instead.or(page.getByLabel('Choose a password'))).toBeVisible()
  if (await instead.isVisible()) await instead.click()
  await page.getByLabel('Phone number or email').fill(`${randomBytes(6).toString('hex')}@a.org`)
  await page.getByLabel('Choose a password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Continue' }).click()
  await heading(page, 'Your recovery page')
  const words = page.locator('.recovery-words li')
  await expect(words).toHaveCount(24)
  const first = await words.allTextContents()
  await page.getByRole('button', { name: 'Remind me later' }).click()
  await heading(page, 'Add your name')
  await go(page, '/recovery-kit')
  await expect(words).toHaveText(first)
})

test('a locked phone gets back in with the recovery page, keeping its copy', async ({ page }) => {
  const { words } = await signUp(page)
  await keptOnServer(page)
  await lock(page)
  await page.getByRole('link', { name: 'I cannot get in' }).click()
  await heading(page, 'Get back in')
  // Deleting is the last choice, and asks again.
  await page.getByRole('button', { name: 'Delete this phone’s copy and sign in again' }).click()
  await page.getByRole('button', { name: 'Keep everything' }).click()
  await page.getByRole('link', { name: 'Use my recovery page' }).click()
  await page.getByLabel('Or type the 24 words').fill(words)
  await page.getByRole('button', { name: 'Continue' }).click()
  await heading(page, 'Lock this phone')
  const instead = page.getByRole('button', { name: 'Use a password instead' })
  await expect(instead.or(page.getByLabel('Choose a password'))).toBeVisible()
  if (await instead.isVisible()) await instead.click()
  await page.getByLabel('Choose a password').fill('a new password for this phone')
  await page.getByRole('button', { name: 'Continue' }).click()
  await heading(page, 'Amina’s family')
  expect(await readable(page)).toBe(false)
  await lock(page)
  await typePassword(page, 'a new password for this phone')
  await heading(page, 'Amina’s family')
})

test('a locked phone with changes nowhere else does not offer to delete them', async ({ page }) => {
  await page.routeWebSocket(/./, (socket) => void socket.close())
  await signUp(page)
  await lock(page)
  await page.getByRole('link', { name: 'I cannot get in' }).click()
  await expect(page.getByText('Tawi does not offer to delete them')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Delete/ })).toHaveCount(0)
})
