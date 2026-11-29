/** "Something's wrong?": sending feedback from the header menu. */
import { randomBytes } from 'node:crypto'
import { expect, test } from './fixtures'

test('a message is sent with the details shown to the person', async ({ page, context }) => {
  // Feedback is limited per address.
  await context.setExtraHTTPHeaders({ 'cf-connecting-ip': randomBytes(8).toString('hex') })
  await page.goto('/me')
  await page.getByRole('button', { name: 'Menu' }).click()
  await page.getByRole('menuitem', { name: 'Something’s wrong?' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Something’s wrong?' })).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'This will be sent with your message' }),
  ).toBeVisible()
  await expect(page.locator('.sent-details')).toContainText('Screen you were on/me')

  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('Write a few words first.')).toBeVisible()

  await page.getByLabel('Tell us in your own words').fill('The writing is too small for me.')
  const posted = page.waitForRequest('**/api/feedback')
  await page.getByRole('button', { name: 'Send' }).click()
  expect((await posted).postDataJSON()).toMatchObject({
    kind: 'problem',
    message: 'The writing is too small for me.',
    context: { screen: '/me', display: 'browser' },
  })
  await expect(page.getByText('Thank you. Your message was sent.')).toBeVisible()
})
