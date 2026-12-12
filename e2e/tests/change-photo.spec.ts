/** Changing and removing a person's photo, and keeping the server's files in step with it. */
import type { Page, Route } from 'flashwright/test'
import { lock } from './family-data'
import { expect, test } from './fixtures'
import {
  heading,
  lockAndOpen,
  PASSWORD,
  savePhoto,
  sees,
  shareWith,
  startFamily,
} from './shared-family'

const picture = async (page: Page, colour: string): Promise<Buffer> =>
  Buffer.from(
    await page.evaluate((fill) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 700
      const context = canvas.getContext('2d')!
      context.fillStyle = fill
      context.fillRect(0, 0, 700, 700)
      return canvas.toDataURL('image/jpeg').split(',')[1]!
    }, colour),
    'base64',
  )

// `page.route` does not see requests that go through the service worker.
// A browser with none, to the app. (`serviceWorkers: 'block'` makes registering one throw.)
test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    delete (Navigator.prototype as { serviceWorker?: unknown }).serviceWorker
  }),
)

const choose = async (page: Page, colour: string) => {
  const buffer = await picture(page, colour)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose a photo' }).click()
  await (await chooser).setFiles({ name: 'mama.jpg', mimeType: 'image/jpeg', buffer })
  await savePhoto(page)
}

const openMama = async (page: Page) => {
  await sees(page, 'Mama')
  await page.getByRole('link', { name: /Mama/ }).first().click()
  await heading(page, 'Mama')
}

const photo = (page: Page) => page.getByRole('img', { name: 'Photo of Mama' })
const noPhoto = (page: Page) => page.getByRole('button', { name: 'Add a photo' })
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' }).click()

/** Waits until the photo shown is mostly red, green or blue. */
const seesColour = async (page: Page, channel: 0 | 1 | 2) => {
  await expect(photo(page)).toBeVisible({ timeout: 30_000 })
  await expect
    .poll(
      () =>
        photo(page).evaluate((img: HTMLImageElement) => {
          const context = document.createElement('canvas').getContext('2d')!
          context.drawImage(img, 0, 0, 1, 1)
          const pixel = [...context.getImageData(0, 0, 1, 1).data.subarray(0, 3)]
          return pixel.indexOf(Math.max(...pixel))
        }),
      { timeout: 30_000 },
    )
    .toBe(channel)
}

test('a photo changed or removed changes on every phone, and Undo brings it back @multi', async ({
  page,
  browser,
}) => {
  test.slow()
  await startFamily(page, 'Otieno', 'Mama')
  const akoth = await shareWith(page, browser, 'Akoth')
  await heading(akoth, /Otieno/)
  await openMama(page)
  await openMama(akoth)
  await noPhoto(page).click()
  await choose(page, '#c00')
  await seesColour(akoth, 0)

  await page.getByRole('button', { name: 'Remove photo' }).click()
  await expect(noPhoto(page)).toBeVisible()
  await expect(noPhoto(akoth)).toBeVisible({ timeout: 30_000 })
  await expect(photo(akoth)).toHaveCount(0)
  await undo(page)
  await seesColour(page, 0)
  await seesColour(akoth, 0)

  await page.getByRole('button', { name: 'Change photo' }).click()
  await page.getByRole('button', { name: 'Keep the old photo' }).click()
  await seesColour(page, 0)
  await page.getByRole('button', { name: 'Change photo' }).click()
  await choose(page, '#00c')
  await seesColour(page, 2)
  await seesColour(akoth, 2)
  await undo(page)
  await seesColour(page, 0)
  await seesColour(akoth, 0)
})

const problem = (route: Route, status: number, name: string) =>
  route.fulfill({
    status,
    contentType: 'application/problem+json',
    body: JSON.stringify({ type: `urn:tawi:problem:${name}`, status, title: name }),
  })

test('Tawi says so when the family has no room for a photo, or enough were added today', async ({
  page,
  problems,
}) => {
  test.slow()
  await startFamily(page, 'Otieno', 'Mama')
  await openMama(page)
  let refuse: [number, string] = [409, 'photo-space-full']
  let asked = 0
  await page.route('**/api/trees/*/blobs/*', (route) => {
    if (route.request().method() !== 'PUT') return route.continue()
    asked += 1
    return problem(route, ...refuse)
  })

  await noPhoto(page).click()
  await choose(page, '#c00')
  await expect(page.getByText('There is no room for more photos in this family.')).toBeVisible({
    timeout: 30_000,
  })
  refuse = [429, 'too-many-uploads-today']
  await choose(page, '#c00')
  await expect(page.getByText('Add this one tomorrow.')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0)
  expect(asked).toBe(2)

  const refused = /status of (409|429)/
  problems.splice(0, problems.length, ...problems.filter((p) => !refused.test(p)))
})

test('a phone tells the server which photo files are unused, rescues one in use, and sends a lost one again', async ({
  page,
}) => {
  test.slow()
  await startFamily(page, 'Otieno', 'Mama')
  await openMama(page)
  await noPhoto(page).click()
  await choose(page, '#c00')
  await seesColour(page, 0)

  const leftover = '0'.repeat(26)
  const marked: { unused: string[]; inUse: string[] }[] = []
  type File = { id: string; unused: boolean }
  let pretend = (files: File[]): File[] => [
    ...files.map(({ id }) => ({ id, unused: true })),
    { id: leftover, unused: false },
  ]
  const uploads: string[] = []
  let stored: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().includes('/blobs/')) uploads.push(request.url())
  })
  await page.route('**/api/trees/*/blobs', async (route) => {
    const response = await route.fetch()
    const files = (await response.json()) as File[]
    stored = files.map((file) => file.id)
    await route.fulfill({ response, json: pretend(files) })
  })
  await page.route('**/api/trees/*/blobs/marks', (route) => {
    marked.push(route.request().postDataJSON() as (typeof marked)[number])
    return route.continue()
  })

  await lockAndOpen(page)
  // The phone may check once more than that, if a check was under way: each says the same.
  await expect.poll(() => marked.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(2)
  const said = (way: 'unused' | 'inUse') =>
    [...new Set(marked.flatMap((mark) => mark[way]))].toSorted()
  expect(stored).toHaveLength(2)
  expect(said('unused')).toEqual([leftover])
  expect(said('inUse')).toEqual(stored.toSorted())
  expect(uploads).toEqual([])

  // The server has deleted the photo's files, but the family still shows it. The answer changes
  // only once the phone is locked: a check still under way would otherwise hear it and send a file.
  await lock(page)
  await heading(page, 'Open Tawi')
  const lost = new Set(stored)
  pretend = (files) => files.filter((file) => !lost.has(file.id))
  await page.getByLabel('Your password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect.poll(() => uploads.length, { timeout: 30_000 }).toBe(2)
  await openMama(page)
  await seesColour(page, 0)
  // The phone may still be asking for the list as the test ends.
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

test('a photo added while Tawi is checking its files is not sent a second time', async ({
  page,
}) => {
  test.slow()
  await startFamily(page, 'Otieno', 'Mama')
  let lists = 0
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/trees/*/blobs', async (route) => {
    const response = await route.fetch()
    if (++lists === 1) await held
    await route.fulfill({ response })
  })
  const uploads: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().includes('/blobs/')) uploads.push(request.url())
  })

  // The first list is taken before the photo exists, and arrives after it does.
  await lockAndOpen(page)
  await expect.poll(() => lists, { timeout: 30_000 }).toBe(1)
  await openMama(page)
  await noPhoto(page).click()
  await choose(page, '#c00')
  await seesColour(page, 0)
  release()
  await expect.poll(() => lists, { timeout: 30_000 }).toBeGreaterThanOrEqual(3)
  expect(uploads).toHaveLength(2)
  await undo(page)
  await expect(noPhoto(page)).toBeVisible()
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})
