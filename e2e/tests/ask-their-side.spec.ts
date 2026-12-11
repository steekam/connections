/**
 * "Ask for their side", end to end: a keeper sends a link, a relative with no account answers it,
 * and the keeper adds the answer to the family.
 */
import type { Browser, Page } from 'flashwright/test'
import { go, written } from './family-data'
import { expect, test } from './fixtures'
import {
  addPerson,
  heading,
  makeAccount,
  notInIt,
  phone,
  sees,
  shareWith,
  startFamily,
} from './shared-family'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
/** A search result whose own name starts so; other rows may mention it among their relatives. */
const found = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(`^${name}`) })

/** Slow WebKit drops what is typed right after a form appears, so the value is checked. */
const type = async (page: Page, name: string, value: string, within = page.locator('body')) => {
  const field = within.getByRole('textbox', { name, exact: true })
  await expect(async () => {
    await field.fill(value)
    await expect(field).toHaveValue(value, { timeout: 1_000 })
  }).toPass()
}

/** The keeper adds Wanjiru and her husband. Returns the address of Wanjiru's page. */
const wanjiruAndJoseph = async (page: Page) => {
  await addPerson(page, 'Wanjiru')
  await sees(page, 'Wanjiru')
  await found(page, 'Wanjiru').click()
  await expect(page).toHaveURL(/\/family\/person\//)
  const path = new URL(page.url()).pathname

  await go(page, `${path}/add/partner`)
  await heading(page, /^Add Wanjiru’s /)
  await type(page, 'First name', 'Joseph')
  await type(page, 'Family name', 'Kamau')
  await page.getByRole('radio', { name: 'Male', exact: true }).click()
  await expect(page.getByRole('radio', { name: 'Male', exact: true })).toBeChecked()
  await page.getByText('More about them', { exact: true }).click()
  await type(page, 'Year born', '1940')
  await button(page, 'Save').click()
  await expect(page).toHaveURL((url) => url.pathname === path)
  await expect(found(page, 'Joseph Kamau')).toBeVisible()
  await written(page)
  return path
}

/** A browser that has never seen Tawi opens the link, answers and sends. */
const answer = async (browser: Browser, link: string, other: string) => {
  const relative = await phone(browser)
  const errors: string[] = []
  relative.on('pageerror', (error) => errors.push(String(error)))
  relative.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await relative.addInitScript(() => {
    const register = ServiceWorkerContainer.prototype.register
    ServiceWorkerContainer.prototype.register = function (...args) {
      sessionStorage.setItem('registered', 'yes')
      return register.apply(this, args)
    }
  })
  await relative.goto(link)
  await heading(relative, 'Tell us about your family')
  await expect(relative.getByText('A relative is asking about Wanjiru’s side')).toBeVisible()

  // Next with no name says so beside the name box, which is far above the button.
  await button(relative, 'Next').click()
  const yours = relative.getByRole('textbox', { name: 'Your name' })
  await expect(yours).toBeFocused()
  await expect(yours).toBeInViewport({ ratio: 1 })
  // By its class: the same words are also announced to screen readers.
  const missing = relative.locator('.field-error')
  await expect(missing).toHaveText('Type your name first.')
  await expect(missing).toBeInViewport()
  await type(relative, 'Your name', 'Mary')
  await expect(missing).toHaveCount(0)
  const husband = relative.getByRole('radio', { name: 'A husband' })
  await husband.click()
  await expect(husband).toBeChecked()
  await type(relative, 'Husband’s name', 'Joseph Kamau')
  await type(
    relative,
    'Born',
    '1940',
    relative.getByRole('group', { name: 'Husband’s name', exact: true }),
  )
  const children = relative.getByRole('region', { name: 'Children of Joseph Kamau' })
  await children.getByRole('button', { name: 'Add a child' }).click()
  await type(relative, 'Child 1', 'Grace')
  await type(relative, 'Born', 'about 1972', children.getByRole('group', { name: 'Child 1' }))
  await type(relative, 'Anything else? (optional)', 'Grace lives in Nakuru now.')

  // A reload, as when the phone drops the tab, keeps what was typed.
  await relative.reload()
  await expect(relative.getByRole('textbox', { name: 'Your name' })).toHaveValue('Mary')
  await expect(husband).toBeChecked()
  await expect(relative.getByRole('textbox', { name: 'Child 1' })).toHaveValue('Grace')
  await expect(relative.getByRole('textbox', { name: 'Anything else? (optional)' })).toHaveValue(
    'Grace lives in Nakuru now.',
  )

  // Another link opened in this tab gets its own form, and the first keeps its typing.
  const name = relative.getByRole('textbox', { name: 'Your name' })
  await relative.goto(other)
  await expect(name).toHaveValue('')
  await type(relative, 'Your name', 'Peter')
  await relative.goto(link)
  await expect(name).toHaveValue('Mary')
  await expect(relative.getByRole('textbox', { name: 'Child 1' })).toHaveValue('Grace')
  await relative.goto(other)
  await expect(name).toHaveValue('Peter')
  await relative.goto(link)
  await expect(name).toHaveValue('Mary')
  await button(relative, 'Next').click()

  await expect(relative.getByRole('heading', { name: 'Is this right?' })).toBeFocused()
  const answers = relative.getByRole('list', { name: 'Your answers' })
  await expect(answers).toContainText('Wanjiru')
  await expect(answers).toContainText('Joseph Kamau')
  await expect(answers).toContainText('Born 1940')
  await expect(answers).toContainText('Grace')
  await expect(answers).toContainText('Wanjiru’s husband')
  await expect(answers).toContainText('Wanjiru’s child')
  await expect(answers).toContainText('Born about 1972')
  await expect(relative.getByRole('region', { name: 'Your note' })).toContainText(
    'Grace lives in Nakuru now.',
  )
  await button(relative, 'Send').click()
  await expect(relative.getByRole('status').filter({ hasText: /^Sent\./ })).toBeVisible({
    timeout: 30_000,
  })

  // Once sent, opening the link again in the same tab starts empty.
  await relative.goto(link)
  await relative.reload()
  await expect(relative.getByRole('textbox', { name: 'Your name' })).toHaveValue('')
  await expect(relative.getByRole('radio', { name: 'Skip this' }).first()).toBeChecked()

  // The relative was only visiting: nothing was installed in their browser.
  expect(
    await relative.evaluate(async () => ({
      asked: sessionStorage.getItem('registered'),
      workers: (await navigator.serviceWorker.getRegistrations()).length,
    })),
  ).toEqual({ asked: null, workers: 0 })
  expect(errors).toEqual([])
  await relative.context().close()
}

/** A second keeper joins, then someone who may only look. Returns the onlooker's phone. */
const onlooker = async (page: Page, browser: Browser) => {
  await shareWith(page, browser, 'Njeri')
  await go(page, '/family')
  await go(page, '/family/share')
  await page.getByLabel('Their name').fill('Chege')
  await page.getByRole('radio', { name: 'Only look' }).click()
  await button(page, 'Make an invite').click()
  const link = (await page.getByTestId('invite-link').textContent({ timeout: 30_000 }))!.trim()
  const viewer = await phone(browser)
  await viewer.goto(link)
  await viewer.getByRole('link', { name: 'Create my account' }).click()
  await makeAccount(viewer, 'Chege')
  await heading(viewer, 'You are invited')
  await viewer.getByRole('button', { name: 'Ask to join' }).click()
  const code = (await viewer.getByTestId('safety-code').textContent({ timeout: 30_000 }))!.trim()
  await expect(page.getByTestId('safety-code')).toHaveText(code, { timeout: 30_000 })
  await page.getByRole('button', { name: 'The numbers match, let them in' }).click()
  await notInIt(viewer)
  await expect(viewer.getByText(/^You can look\./)).toBeVisible({ timeout: 30_000 })
  return viewer
}

test('a relative answers a link with no account, and the keeper adds them @multi', async ({
  page,
  browser,
}) => {
  test.slow()
  // The share sheet belongs to the phone; the link is also written on the page.
  await page.addInitScript(() => {
    // One phone doing all this in under a minute passes the server's limit on usage reports.
    localStorage.setItem('tawi.reports', 'off')
    Object.defineProperty(Navigator.prototype, 'share', {
      configurable: true,
      value: async () => {},
    })
  })
  await startFamily(page, 'Amina', 'Baraka')
  const wanjiru = await wanjiruAndJoseph(page)

  const newLink = async () => {
    await button(page, 'Ask for their side').click()
    return (await page.getByTestId('form-link').textContent({ timeout: 30_000 }))!.trim()
  }
  const link = await newLink()
  await go(page, '/family')
  await go(page, wanjiru)
  await answer(browser, link, await newLink())

  await go(page, '/')
  await expect(page.getByRole('heading', { name: '1 answer waiting from Mary' })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByRole('link', { name: 'Review suggestions' }).click()
  await heading(page, 'Review suggestions')
  await expect(page.getByText('Mary wrote: “Grace lives in Nakuru now.”')).toBeVisible({
    timeout: 30_000,
  })
  await expect(page.getByRole('checkbox')).toHaveCount(2)
  await expect(page.getByRole('checkbox', { name: /^Grace/ })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: /^Joseph Kamau/ })).toBeChecked()
  const same = page.getByTestId('same-person')
  await expect(same).toHaveCount(1)
  await expect(same).toContainText('Is this the same person as Joseph Kamau?')
  await expect(button(page, 'Add to the family')).toBeDisabled()
  await button(page, 'Same person').click()
  await expect(same).toContainText('will not be added twice')
  await button(page, 'Add to the family').click()

  const toast = page.locator('.toast')
  await expect(toast.getByText('Added Grace to your family.')).toBeVisible()
  await go(page, '/search')
  // Undo is offered for ten seconds, and the message stays while the pointer is on it.
  await toast.hover()
  const search = page.getByRole('searchbox')
  await search.fill('Joseph')
  await expect(found(page, 'Joseph Kamau')).toHaveCount(1)
  await search.fill('Grace')
  await expect(found(page, 'Grace')).toHaveCount(1)
  await toast.getByRole('button', { name: 'Undo' }).click()
  await expect(found(page, 'Grace')).toHaveCount(0)
  await search.fill('Joseph')
  await expect(found(page, 'Joseph Kamau')).toHaveCount(1)

  const viewer = await onlooker(page, browser)
  await go(viewer, wanjiru)
  await heading(viewer, 'Wanjiru')
  await expect(found(viewer, 'Joseph Kamau')).toBeVisible({ timeout: 30_000 })
  await expect(viewer.getByRole('button', { name: 'Ask for their side' })).toHaveCount(0)
})
