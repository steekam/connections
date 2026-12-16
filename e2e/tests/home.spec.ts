import { chooseFromMenu, personPath, seedFamily, openApp } from './family-data'
import { expect, test } from './fixtures'

test.beforeEach(async ({ page }) => {
  await seedFamily(page)
})

test('Home shows the family and its actions', async ({ page }) => {
  await openApp(page, '/')
  await expect(page.getByRole('heading', { level: 1, name: 'Ochieng family' })).toBeVisible()
  await expect(page.getByRole('searchbox', { name: 'Find a relative' })).toBeVisible()
  for (const name of [
    'Add someone',
    'How are we related?',
    'Share with a relative',
    'See the family',
  ]) {
    await expect(page.getByRole('link', { name })).toBeVisible()
  }
  const tabs = page.getByRole('navigation', { name: 'Main' })
  for (const name of ['Family', 'Search', 'Connections', 'Me']) {
    await expect(tabs.getByRole('link', { name })).toBeVisible()
  }
})

test('the finder opens from Home, and Back returns', async ({ page }) => {
  await openApp(page, '/')
  await page.getByRole('link', { name: 'How are we related?' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'How are we related?' })).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Ochieng family' })).toBeVisible()
})

test('welcome sends a phone that already has an account to that account', async ({ page }) => {
  await openApp(page, '/welcome')
  await expect(page.getByRole('heading', { level: 1, name: 'Know your people.' })).toBeVisible()
  await expect(
    page.getByText(
      'A private family tree that shows how you are related. Only the people you choose can open it, not even us.',
    ),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Start my family' }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'This phone has an account' }),
  ).toBeVisible()
})

test('searching from Home opens the search screen', async ({ page }) => {
  await openApp(page, '/')
  const box = page.getByRole('searchbox', { name: 'Find a relative' })
  await box.fill('Wanjiku')
  await box.press('Enter')
  await expect(page).toHaveURL(/\/search\?q=Wanjiku$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Find a relative' })).toBeVisible()
})

// One address for every screen the app has.
const akoth = personPath('akoth')
const screens = [
  '/sign-up',
  '/sign-in',
  '/recovery-kit',
  '/first-person',
  '/family',
  '/family/tree',
  '/family/list',
  '/family/add',
  '/family/add/new',
  '/family/check',
  akoth,
  `${akoth}/edit`,
  `${akoth}/add-relative`,
  `${akoth}/add/parent`,
  `${akoth}/add/partner`,
  `${akoth}/add/child`,
  `${akoth}/add/sibling`,
  `${akoth}/relationship`,
  `${akoth}/links`,
  `${akoth}/note`,
  '/family/share',
  '/family/access',
  '/j',
  '/search',
  '/connections',
  '/connections/finder',
  '/connections/couple',
  '/me',
  '/me/text-size',
  '/me/security',
  '/me/devices',
  '/me/removed',
  '/me/export',
  '/recover',
]

const tabRoots = [
  '/family',
  '/family/tree',
  '/family/list',
  '/search',
  '/connections',
  '/me',
  '/me/security',
]

test('every screen has a title and a way back', async ({ page, problems }) => {
  // One unlock for each screen.
  test.slow()
  for (const path of screens) {
    await openApp(page, path)
    await expect(page.getByRole('heading', { level: 1 }), path).toBeVisible()
    await expect(page.getByRole('heading', { name: 'We cannot find that page' }), path).toBeHidden()
    // The first screen of a tab shows the wordmark; every other screen has Back.
    const back = page.getByRole('button', { name: 'Back', exact: true })
    if (tabRoots.includes(path)) await expect(back, path).toHaveCount(0)
    else await expect(back, path).toBeVisible()
  }
  // The server does not know the sealed test account, and "My phones" asks it.
  problems.splice(0, problems.length, ...problems.filter((text) => !text.includes('401')))
})

test('an unknown address says so and offers the way home', async ({ page }) => {
  await openApp(page, '/nowhere')
  await expect(page.getByRole('heading', { name: 'We cannot find that page' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Go to your family' })).toBeVisible()
})

// The test fixtures fail on any Content Security Policy message, so this covers the real policy.
test('the pictures draw under the Content Security Policy', async ({ page }) => {
  await openApp(page, '/welcome')
  await expect(page.locator('.illustration svg.welcome-thread')).toBeVisible()
  for (const [path, name] of [
    ['/search', 'no-results'],
    ['/nowhere', 'error'],
  ]) {
    await openApp(page, path!)
    const picture = page.locator('.illustration svg.tw-il')
    await expect(picture, name).toBeVisible()
    await expect(picture).toHaveCSS('overflow', 'visible')
  }
})

test.describe('in Simple mode', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('tawi.settings', JSON.stringify({ simpleMode: true })),
    )
  })

  test('Home finds a relative by name', async ({ page }) => {
    await openApp(page, '/')
    const box = page.getByRole('searchbox', { name: 'Find a relative' })
    await box.fill('Omondi')
    await box.press('Enter')
    await expect(page).toHaveURL(/\/search\?q=Omondi$/)
    await expect(page.getByRole('link', { name: /Omondi Ochieng/ }).first()).toBeVisible()
  })

  test('Back from the finder returns to the Home list', async ({ page }) => {
    await openApp(page, '/')
    await page.getByRole('link', { name: 'How are we related?' }).click()
    await expect(page).not.toHaveURL(/\/$/)
    await page.getByRole('button', { name: 'Back' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Otieno Ochieng' })).toBeVisible()
  })

  test('all four tabs show, and Connections opens the couple check and other families', async ({
    page,
  }) => {
    await openApp(page, '/')
    const tabs = page.getByRole('navigation', { name: 'Main' })
    for (const name of ['Family', 'Search', 'Connections', 'Me']) {
      await expect(tabs.getByRole('link', { name })).toBeVisible()
    }
    await tabs.getByRole('link', { name: 'Connections' }).click()
    await page.getByRole('link', { name: /^Couple check/ }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Couple check' })).toBeVisible()
    await page.getByRole('button', { name: 'Back' }).click()
    await page.getByRole('link', { name: /^Other families/ }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Other families' })).toBeVisible()
  })

  test('the family list offers the tree, and it opens', async ({ page }) => {
    await openApp(page, '/family')
    await expect(page.getByRole('link', { name: 'Tree' })).toBeVisible()
    await chooseFromMenu(page, 'Show the tree')
    await expect(page).toHaveURL(/\/family\/tree/)
  })

  test('Home shows the recovery page notice and a Share with a relative row', async ({ page }) => {
    await openApp(page, '/')
    await expect(page.getByRole('heading', { name: 'Save your recovery page' })).toBeVisible()
    await page.getByRole('link', { name: 'Share with a relative' }).click()
    await expect(page).toHaveURL(/\/family\/share$/)
  })

  test('Home asks how two people are related', async ({ page }) => {
    await openApp(page, '/')
    await page.getByRole('link', { name: 'How are we related?' }).click()
    const second = page.getByRole('region', { name: 'Second person' })
    await second.getByRole('searchbox', { name: 'Find by name' }).fill('omondi')
    await second.getByRole('link', { name: /^.*Omondi Ochieng/ }).click()
    await expect(page.locator('.verdict[role="status"]')).toHaveText('Omondi is your half-brother.')
  })

  test('the new entries are 56px tall with 12px between them', async ({ page }) => {
    await openApp(page, '/')
    const field = await page.locator('.search-field-group').boundingBox()
    const row = await page.getByRole('link', { name: 'How are we related?' }).boundingBox()
    expect(field!.height).toBeGreaterThanOrEqual(56)
    expect(row!.height).toBeGreaterThanOrEqual(56)
    expect(row!.y - (field!.y + field!.height)).toBeGreaterThanOrEqual(12)
  })
})
