/** A photo of a person, added on one phone and seen on another, with and without internet. */
import type { Page } from 'flashwright/test'
import { FULL, photoType } from '../../apps/app/src/photos/variants'
import { go, written } from './family-data'
import { expect, offline, test } from './fixtures'
import { heading, PASSWORD, savePhoto, sees, shareWith, startFamily } from './shared-family'

// Going offline on purpose makes the browser report the requests that could not be sent.
const disconnected =
  /ERR_INTERNET_DISCONNECTED|WebKit encountered an internal error|^Failed to load resource|access control checks|TransportError|Transport error/

const NOTE = 'taken-at-our-house'

/** A 12-megapixel JPEG from "the camera", with an EXIF block that says more than it should. */
const cameraPicture = async (page: Page): Promise<Buffer> => {
  const jpeg = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 4032
      canvas.height = 3024
      const context = canvas.getContext('2d')!
      const pixels = context.createImageData(4032, 3024)
      // Grain, which is what makes a camera's file large and hard to shrink.
      let seed = 1
      for (let at = 0; at < pixels.data.length; at += 4) {
        seed = (seed * 48271) % 2147483647
        const grain = seed % 64
        pixels.data.set([40 + grain, 150 + grain, 90 + grain, 255], at)
      }
      context.putImageData(pixels, 0, 0)
      return canvas.toDataURL('image/jpeg', 0.92).split(',')[1]!
    }),
    'base64',
  )
  const body = Buffer.from(`Exif\0\0${NOTE}`)
  const exif = Buffer.concat([Buffer.from([0xff, 0xe1, 0, body.length + 2]), body])
  return Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)])
}

/**
 * A wide group photo, red on the left, held sideways: the file's pixels lie on their side and its
 * EXIF block says to turn them. There is black along the bottom, to tell which way is up.
 */
const sidewaysPicture = async (page: Page): Promise<Buffer> => {
  const jpeg = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 600
      canvas.height = 1200
      const context = canvas.getContext('2d')!
      context.translate(0, 1200)
      context.rotate(-Math.PI / 2)
      for (const [at, colour] of ['#c00', '#0c0', '#00c'].entries()) {
        context.fillStyle = colour
        context.fillRect(at * 400, 0, 400, 600)
      }
      context.fillStyle = '#000'
      context.fillRect(0, 450, 1200, 150)
      return canvas.toDataURL('image/jpeg', 0.92).split(',')[1]!
    }),
    'base64',
  )
  // One entry: orientation (0x0112) 6, a quarter turn clockwise.
  const body = Buffer.from(
    '4578696600004d4d002a00000008000101120003000000010006000000000000',
    'hex',
  )
  const exif = Buffer.concat([Buffer.from([0xff, 0xe1, 0, body.length + 2]), body])
  return Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)])
}

const openMama = async (page: Page) => {
  await sees(page, 'Mama')
  await page.getByRole('link', { name: /Mama/ }).first().click()
  await heading(page, 'Mama')
  return new URL(page.url()).pathname
}

const seesPhoto = async (page: Page) => {
  const photo = page.getByRole('img', { name: 'Photo of Mama' })
  await expect(photo).toBeVisible({ timeout: 30_000 })
  await expect(photo).toHaveJSProperty('naturalWidth', 640)
  await expect(photo).toHaveJSProperty('naturalHeight', 640)
}

/** Mama's small photo beside her name in search and on her card in the tree. */
const seesThumbnails = async (page: Page, mama: string) => {
  await go(page, '/search')
  await page.getByRole('searchbox').fill('Mama')
  const row = page.getByRole('link', { name: /Mama/ })
  await expect(row.locator('img')).toHaveJSProperty('naturalWidth', 160, { timeout: 30_000 })
  await go(page, mama.replace('person', 'tree'))
  const card = page.getByRole('button', { name: /^Mama/ })
  await expect(card.locator('image')).toBeVisible({ timeout: 30_000 })
}

test('a photo added on one phone is seen on another, even offline @multi', async ({
  page,
  browser,
  problems,
}) => {
  test.slow()
  await startFamily(page, 'Wanjiru', 'Mama')
  let kamau = await shareWith(page, browser, 'Kamau')
  const kamauProblems: string[] = []
  const watch = (phone: Page) => {
    phone.on('pageerror', (error) => kamauProblems.push(String(error)))
    phone.on('console', (message) => {
      if (message.type() === 'error') kamauProblems.push(message.text())
    })
  }
  watch(kamau)
  await heading(kamau, /Wanjiru/)

  const mama = await openMama(page)
  const picture = await cameraPicture(page)
  expect(picture.length).toBeGreaterThan(3_000_000)
  const stored: number[] = []
  page.on('response', async (response) => {
    if (response.request().method() !== 'PUT' || !response.url().includes('/blobs/')) return
    if (response.ok()) stored.push(((await response.json()) as { paddedBytes: number }).paddedBytes)
  })
  await page.getByRole('button', { name: 'Add a photo' }).click()
  await expect(page.getByRole('button', { name: 'Take a photo' })).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose a photo' }).click()
  await (await chooser).setFiles({ name: 'mama.jpg', mimeType: 'image/jpeg', buffer: picture })
  await expect(page.getByRole('button', { name: 'Save photo' })).toBeEnabled({ timeout: 30_000 })
  // With no internet at first, the photo stays on screen to be sent again.
  await offline(page.context(), true)
  await savePhoto(page)
  await expect(page.getByRole('img', { name: 'The photo you chose' })).toBeVisible()
  await expect(page.getByText('Everyone in this family will see this photo.')).toBeVisible()
  const again = page.getByRole('button', { name: 'Try again' })
  await expect(again).toBeVisible({ timeout: 30_000 })
  await offline(page.context(), false)
  // WebKit can take a moment to let requests through again.
  const reaches = () =>
    fetch('/api/health').then(
      (r) => r.ok,
      () => false,
    )
  await expect.poll(() => page.evaluate(reaches)).toBe(true)
  await again.click()
  await seesPhoto(page)
  await expect.poll(() => stored.length).toBe(2)
  expect(stored[0]! + stored[1]!).toBeLessThan(130_000)

  // A list of people on the brother's phone downloads the small file only.
  const downloads: number[] = []
  kamau.on('response', (response) => {
    if (response.request().method() !== 'GET' || !/\/blobs\/[^/]+$/.test(response.url())) return
    if (response.ok()) downloads.push(Number(response.headers()['content-length']))
  })
  await sees(kamau, 'Mama')
  const row = kamau.getByRole('link', { name: /Mama/ }).first()
  await expect(row.locator('img')).toHaveJSProperty('naturalWidth', 160, { timeout: 30_000 })
  expect(downloads).toEqual([Math.min(...stored)])

  // Keeps every picture the brother's phone shows, to look inside the file that was uploaded.
  await kamau.evaluate(() => {
    const shown: Blob[] = []
    const create = URL.createObjectURL.bind(URL)
    URL.createObjectURL = (blob) => {
      shown.push(blob as Blob)
      return create(blob)
    }
    Object.assign(window, { shown })
  })
  // While the full photo is on its way, the person page shows the small one.
  let arrive!: () => void
  const onItsWay = new Promise<void>((done) => (arrive = done))
  await kamau.route('**/api/trees/*/blobs/*', async (route) => {
    await onItsWay
    await route.continue()
  })
  expect(await openMama(kamau)).toBe(mama)
  await expect(kamau.getByRole('img', { name: 'Photo of Mama' })).toHaveJSProperty(
    'naturalWidth',
    160,
  )
  arrive()
  await seesPhoto(kamau)
  await kamau.unroute('**/api/trees/*/blobs/*')
  const received = Buffer.from(
    await kamau.evaluate(async () => {
      const { shown } = window as unknown as { shown: Blob[] }
      return Array.from(new Uint8Array(await shown.at(-1)!.arrayBuffer()))
    }),
  )
  expect(photoType(received)).toBeDefined()
  expect(received.includes('Exif')).toBe(false)
  expect(received.includes(NOTE)).toBe(false)
  expect(received.length).toBeLessThanOrEqual(FULL.maxBytes)

  await seesThumbnails(kamau, mama)
  // Someone with no photo gets nothing extra in their row.
  await go(kamau, '/search')
  await kamau.getByRole('searchbox').fill('Wanjiru')
  const bare = kamau.getByRole('link', { name: /Wanjiru/ })
  await expect(bare).toBeVisible()
  await expect(bare.locator('img, .row-photo')).toHaveCount(0)

  await kamau.waitForFunction(
    async () => {
      await navigator.serviceWorker.ready
      return navigator.serviceWorker.controller
    },
    null,
    { timeout: 30_000 },
  )
  await written(kamau)
  const context = kamau.context()
  await offline(context, true)
  await kamau.close()
  kamau = await context.newPage()
  watch(kamau)
  // WebKit sometimes drops the first load from the offline copy (see pwa.spec.ts).
  await expect(() => kamau.goto('/')).toPass({ timeout: 30_000 })
  await kamau.getByLabel('Your password').fill(PASSWORD)
  await kamau.getByRole('button', { name: 'Open', exact: true }).click()
  await heading(kamau, /Wanjiru/)
  await go(kamau, mama)
  await seesPhoto(kamau)
  await seesThumbnails(kamau, mama)

  problems.splice(0, problems.length, ...problems.filter((p) => !disconnected.test(p)))
  expect(kamauProblems.filter((p) => !disconnected.test(p))).toEqual([])
})

test('a face at the side of a sideways group photo is framed and saved upright', async ({
  page,
}) => {
  test.slow()
  await startFamily(page, 'Achieng', 'Mama')
  await openMama(page)
  const buffer = await sidewaysPicture(page)
  await page.getByRole('button', { name: 'Add a photo' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose a photo' }).click()
  await (await chooser).setFiles({ name: 'group.jpg', mimeType: 'image/jpeg', buffer })
  await expect(page.getByRole('button', { name: 'Save photo' })).toBeEnabled()

  const frame = page.getByRole('img', { name: /The part of the photo to keep/ })
  await frame.scrollIntoViewIfNeeded()
  const box = (await frame.boundingBox())!
  const middle = box.y + box.height / 2
  await page.mouse.move(box.x + 10, middle)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 10, middle, { steps: 5 })
  await page.mouse.up()
  await page.getByRole('slider', { name: 'Closer' }).fill('1.2')
  await savePhoto(page)
  await seesPhoto(page)

  const [top, bottom] = await page
    .getByRole('img', { name: 'Photo of Mama' })
    .evaluate(async (img: HTMLImageElement) => {
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 640
      const context = canvas.getContext('2d')!
      context.drawImage(img, 0, 0)
      return [100, 620].map((y) => [...context.getImageData(100, y, 1, 1).data.subarray(0, 3)])
    })
  expect(top![0]).toBeGreaterThan(150)
  expect(top![1]).toBeLessThan(60)
  expect(Math.max(...bottom!)).toBeLessThan(60)
})
