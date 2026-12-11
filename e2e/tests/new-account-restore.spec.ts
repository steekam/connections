/** A backup restored under a new account, by someone who lost the old one. */
import type { Page } from 'flashwright/test'
import { go, written } from './family-data'
import { expect, offline, test } from './fixtures'
import {
  fakeCamera,
  heading,
  linkSecondPhone,
  makeAccount,
  noShareSheet,
  phone,
  restoreFrom,
  saveBackup,
  savePhoto,
  sees,
  startFamily,
} from './shared-family'

const blobs = /\/blobs\/[^/]+$/

const openMama = async (page: Page) => {
  await sees(page, 'Mama')
  await page.getByRole('link', { name: /Mama/ }).first().click()
  await heading(page, 'Mama')
}

const addRedPhoto = async (page: Page) => {
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 700
    const context = canvas.getContext('2d')!
    context.fillStyle = '#c00'
    context.fillRect(0, 0, 700, 700)
    return canvas.toDataURL('image/jpeg').split(',')[1]!
  })
  await page.getByRole('button', { name: 'Add a photo' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose a photo' }).click()
  await (
    await chooser
  ).setFiles({ name: 'mama.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') })
  await savePhoto(page)
}

const seesRedPhoto = async (page: Page) => {
  const photo = page.getByRole('img', { name: 'Photo of Mama' })
  await expect(photo).toBeVisible({ timeout: 30_000 })
  // Tried again if need be: the small photo gives way to the full one, even while it is being read.
  await expect(async () => {
    const [red, green] = await photo.evaluate(async (img: HTMLImageElement) => {
      await img.decode()
      const context = document.createElement('canvas').getContext('2d')!
      context.drawImage(img, 0, 0, 1, 1)
      return [...context.getImageData(0, 0, 1, 1).data]
    })
    expect(red).toBeGreaterThan(150)
    expect(green).toBeLessThan(60)
  }).toPass({ timeout: 30_000 })
}

/** As on a phone that has never opened the photos. */
const forgetPhotos = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('tawi')
        open.onsuccess = () => {
          const write = open.result.transaction('blobs', 'readwrite')
          write.objectStore('blobs').clear()
          write.oncomplete = () => {
            open.result.close()
            resolve()
          }
          write.onerror = () => reject(write.error)
        }
      }),
  )

test('after losing the account, a backup brings back the family and its faces @multi', async ({
  page,
  browser,
  problems,
}) => {
  test.slow()
  await page.addInitScript(noShareSheet)
  const words = await startFamily(page, 'Kamau', 'Mama')
  await openMama(page)
  await addRedPhoto(page)
  await seesRedPhoto(page)

  // A backup says so when a photo could not be fetched for it. One is saved first, so that
  // everything saving needs is loaded before the internet goes.
  await saveBackup(page)
  await written(page)
  await forgetPhotos(page)
  await offline(page.context(), true)
  await saveBackup(page)
  await expect(page.getByText('1 photo is not in this backup')).toBeVisible({ timeout: 30_000 })
  await offline(page.context(), false)
  await go(page, '/me')
  const file = await saveBackup(page)
  await expect(page.getByText('Your backup is in your downloads')).toBeVisible()
  await expect(page.getByText('not in this backup')).toHaveCount(0)
  // Going offline on purpose makes the browser report the requests that could not be sent.
  const disconnected =
    /ERR_INTERNET_DISCONNECTED|WebKit encountered an internal error|^Failed to load resource|access control checks|Transport ?[Ee]rror/
  problems.splice(0, problems.length, ...problems.filter((p) => !disconnected.test(p)))

  const fresh = await phone(browser)
  await fresh.addInitScript(fakeCamera)
  await fresh.goto('/sign-up')
  await makeAccount(fresh, 'Kamau')
  await heading(fresh, 'Add your name')
  const uploads: number[] = []
  fresh.on('response', (response) => {
    if (response.request().method() === 'PUT' && blobs.test(response.url())) {
      uploads.push(response.status())
    }
  })
  await restoreFrom(fresh, file, words)
  await heading(fresh, /Kamau/)
  await openMama(fresh)
  await seesRedPhoto(fresh)
  // The photo and its thumbnail go up again, for the new family.
  await expect.poll(() => uploads, { timeout: 60_000 }).toEqual([201, 201])

  // A second phone of the new account can only have them from the server.
  const second = await linkSecondPhone(fresh, browser, 'Kamau')
  await openMama(second)
  await seesRedPhoto(second)
})
