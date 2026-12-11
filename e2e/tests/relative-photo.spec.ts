/** A relative with no account sends a photo through "Ask for their side"; the keeper adds it. */
import type { Page } from 'flashwright/test'
import { go } from './family-data'
import { expect, reload, test } from './fixtures'
import { heading, phone, sees, startFamily } from './shared-family'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** Slow WebKit drops what is typed right after a form appears, so the value is checked. */
const type = async (page: Page, name: string, value: string) => {
  const field = page.getByRole('textbox', { name, exact: true })
  await expect(async () => {
    await field.fill(value)
    await expect(field).toHaveValue(value, { timeout: 1_000 })
  }).toPass()
}

/** A plain drawing of a face, as the phone's camera would hand it over. */
const picture = async (page: Page) => {
  const address = await page.evaluate(() => {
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
    context.fillStyle = '#9cc5a1'
    context.fillRect(0, 0, 1200, 1600)
    spot('#2b4c7e', 600, 1500, 420)
    spot('#7b4a2d', 600, 800, 330)
    spot('#1b1b1b', 480, 740, 36)
    spot('#1b1b1b', 720, 740, 36)
    return canvas.toDataURL('image/jpeg', 0.92)
  })
  return {
    name: 'father.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(address.split(',')[1]!, 'base64'),
  }
}

const choosePhoto = async (page: Page, of: string) => {
  await button(page, `Add a photo of ${of}`).click()
  await expect(page.getByText('Photos go to the relative who sent you this link.')).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await button(page, 'Choose a photo').click()
  await (await chooser).setFiles(await picture(page))
  const photo = page.getByRole('img', { name: `Photo of ${of}` })
  await expect(photo).toHaveJSProperty('naturalWidth', 640)
}

const shot = async (page: Page, name: string) => {
  // Chromium only: in WebKit, taking one breaks the page's Content Security Policy.
  if (process.env.SHOTS && test.info().project.name === 'chromium') {
    await page.screenshot({
      path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`,
      fullPage: true,
    })
  }
}

test('a relative sends photos with no account, and the keeper chooses which to add @multi', async ({
  page,
  browser,
}) => {
  test.slow()
  await page.addInitScript(() => {
    localStorage.setItem('tawi.reports', 'off')
    Object.defineProperty(Navigator.prototype, 'share', {
      configurable: true,
      value: async () => {},
    })
  })
  await startFamily(page, 'Amina', 'Wanjiru')
  await sees(page, 'Wanjiru')
  await page
    .getByRole('link', { name: /^Wanjiru/ })
    .first()
    .click()
  await heading(page, 'Wanjiru')
  const wanjiru = new URL(page.url()).pathname
  await button(page, 'Ask for their side').click()
  const link = (await page.getByTestId('form-link').textContent({ timeout: 30_000 }))!.trim()

  const relative = await phone(browser)
  const errors: string[] = []
  relative.on('pageerror', (error) => errors.push(String(error)))
  relative.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await relative.goto(link)
  await heading(relative, 'Tell us about your family')
  await type(relative, 'Your name', 'Mary')
  await relative.getByRole('radio', { name: 'Yes, one or both' }).click()
  await type(relative, 'Wanjiru’s father', 'Peter Kamau')
  await choosePhoto(relative, 'Peter Kamau')
  await choosePhoto(relative, 'Wanjiru')

  // A reload, as when the camera pushes the page out of memory, keeps the photos.
  await reload(relative)
  const father = relative.getByRole('img', { name: 'Photo of Peter Kamau' })
  await expect(father).toHaveJSProperty('naturalWidth', 640)
  await expect(relative.getByRole('img', { name: 'Photo of Wanjiru' })).toBeVisible()
  await father.scrollIntoViewIfNeeded()
  await shot(relative, 'relative-form')
  await button(relative, 'Next').click()
  const check = relative.getByRole('region', { name: 'Your photos' })
  await expect(check.getByRole('img')).toHaveCount(2)
  await expect(check).toContainText('everyone in their family will see it')
  await shot(relative, 'relative-check')
  await button(relative, 'Send').click()
  await expect(relative.getByRole('status').filter({ hasText: /^Sent\./ })).toBeVisible({
    timeout: 30_000,
  })
  expect(errors).toEqual([])
  await relative.context().close()

  await go(page, '/')
  await expect(page.getByRole('heading', { name: '1 answer waiting from Mary' })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('link', { name: 'Review suggestions' }).click()
  await heading(page, 'Review suggestions')
  const photos = page.getByRole('list', { name: 'Photos' })
  await expect(photos.getByRole('img', { name: 'Photo of Peter Kamau' })).toBeVisible({
    timeout: 30_000,
  })
  await expect(photos.getByRole('img')).toHaveCount(2)
  await expect(photos.getByRole('checkbox').first()).toBeChecked()
  await photos.getByRole('checkbox', { name: /Wanjiru/ }).uncheck()
  const old = page.locator('.toast').getByRole('button').last()
  if (process.env.SHOTS && (await old.isVisible())) await old.click()
  await shot(page, 'keeper-review')
  await button(page, 'Add to the family').click()
  await expect(page.locator('.toast').getByText('Added Peter Kamau to your family.')).toBeVisible({
    timeout: 30_000,
  })

  await sees(page, 'Peter Kamau')
  await page
    .getByRole('link', { name: /^Peter Kamau/ })
    .first()
    .click()
  await heading(page, 'Peter Kamau')
  await expect(page.getByRole('img', { name: 'Photo of Peter Kamau' })).toHaveJSProperty(
    'naturalWidth',
    640,
    { timeout: 30_000 },
  )
  // The photo that was not ticked was not added.
  await go(page, wanjiru)
  await heading(page, 'Wanjiru')
  await expect(page.getByRole('img', { name: 'Photo of Wanjiru' })).toHaveCount(0)
})
