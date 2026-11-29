import { expect, test } from './fixtures'

test('Home shows the family and its actions', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Kamau’s family' })).toBeVisible()
  await expect(page.getByRole('searchbox', { name: 'Find a relative' })).toBeVisible()
  for (const name of [
    'Add someone',
    'How am I related to…',
    'Share this tree',
    'Open the family',
  ]) {
    await expect(page.getByRole('link', { name })).toBeVisible()
  }
  const tabs = page.getByRole('navigation', { name: 'Main' })
  for (const name of ['Family', 'Search', 'Connections', 'Me']) {
    await expect(tabs.getByRole('link', { name })).toBeVisible()
  }
})

test('the finder opens from Home, and Back returns', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'How am I related to…' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'How are we related?' })).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Kamau’s family' })).toBeVisible()
})

test('welcome leads to the first question', async ({ page }) => {
  await page.goto('/welcome')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Know your people.')
  await page.getByRole('link', { name: 'Start my family' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Who is this for?' })).toBeVisible()
})

test('searching from Home opens the search screen', async ({ page }) => {
  await page.goto('/')
  const box = page.getByRole('searchbox', { name: 'Find a relative' })
  await box.fill('Wanjiku')
  await box.press('Enter')
  await expect(page).toHaveURL(/\/search\?q=Wanjiku$/)
  await expect(page.getByText('You searched for “Wanjiku”.')).toBeVisible()
})

// One address for every screen in docs/product/screens.md.
const screens = [
  '/welcome/who',
  '/sign-up',
  '/sign-in',
  '/recovery-kit',
  '/first-person',
  '/family',
  '/family/tree',
  '/family/list',
  '/family/add',
  '/family/person/njoroge',
  '/family/person/njoroge/edit',
  '/family/person/njoroge/add-relative',
  '/family/person/njoroge/relationship',
  '/family/review',
  '/family/share',
  '/family/access',
  '/family/switch',
  '/family/print',
  '/family/print/wall-chart',
  '/invite/sample',
  '/group/sample',
  '/search',
  '/connections',
  '/connections/finder',
  '/connections/matches',
  '/connections/matches/sample',
  '/connections/approvals',
  '/connections/approvals/sample',
  '/connections/groups',
  '/connections/groups/sample',
  '/connections/shared',
  '/me',
  '/me/profile',
  '/me/text-size',
  '/me/security',
  '/me/devices',
  '/me/removed',
  '/me/export',
  '/me/delete',
  '/recover',
]

test('every screen has a title and a way back', async ({ page }) => {
  for (const path of screens) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 }), path).toBeVisible()
    await expect(page.getByRole('heading', { name: 'We cannot find that page' }), path).toBeHidden()
    await expect(page.getByRole('button', { name: 'Back' }), path).toBeVisible()
  }
})

test('an unknown address says so and offers the way home', async ({ page }) => {
  await page.goto('/nowhere')
  await expect(page.getByRole('heading', { name: 'We cannot find that page' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Go to your family' })).toBeVisible()
})
