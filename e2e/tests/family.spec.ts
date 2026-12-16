import type { Locator, Page } from 'flashwright/test'
import {
  addRelative,
  chooseFromMenu,
  personPath,
  seedAccount,
  seedFamily,
  openApp,
  reloadApp,
  written,
} from './family-data'
import { expect, test } from './fixtures'

// Exact, so that a name does not match "Add Ochieng’s wife" on the form still showing.
const heading = (page: Page, name: string) =>
  page.getByRole('heading', { level: 1, name, exact: true })

const section = (page: Page, name: string): Locator => page.getByRole('region', { name })

const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).click()

const typeFirstName = (page: Page, name: string) =>
  page.getByRole('textbox', { name: 'First name' }).fill(name)

/** The first name opens the tree with that person selected. */
const openOwnPage = (page: Page) => page.getByRole('link', { name: 'Open page' }).click()

const addFirstPerson = async (page: Page, name: string, sex: string) => {
  await seedAccount(page)
  await page.getByRole('link', { name: 'Add my name' }).click()
  await typeFirstName(page, name)
  await page.getByRole('radio', { name: sex, exact: true }).click()
  await save(page)
  await openOwnPage(page)
  await expect(heading(page, name)).toBeVisible()
  await written(page)
}

test('a person is added, and is still there after closing the app', async ({ page }) => {
  await addFirstPerson(page, 'Wanjiru', 'Female')
  await openApp(page, '/family/add')
  await page.getByRole('link', { name: 'Someone not linked to anyone yet' }).click()
  await typeFirstName(page, 'Kamau')
  await save(page)
  await expect(page.locator('.toast').getByText('Added Kamau to the family.')).toBeVisible()
  await written(page)
  await openApp(page, '/')
  await expect(page.getByText('2 people · only you can open it')).toBeVisible()
})

test('a second wife and her children, grouped under their mother', async ({ page }) => {
  await addFirstPerson(page, 'Ochieng', 'Male')

  await addRelative(page, 'A husband, wife or partner')
  await expect(heading(page, 'Add Ochieng’s wife')).toBeVisible()
  await typeFirstName(page, 'Akoth')
  await save(page)
  await expect(page.locator('.toast').getByText('Added Akoth as Ochieng’s wife.')).toBeVisible()

  await addRelative(page, 'A husband, wife or partner')
  await expect(heading(page, 'Add Ochieng’s second wife')).toBeVisible()
  await typeFirstName(page, 'Anyango')
  await save(page)
  await expect(section(page, 'Wives').getByRole('link')).toContainText(['Akoth', 'Anyango'])

  for (const [child, mother, which] of [
    ['Otieno', 'Akoth', 'first'],
    ['Omondi', 'Anyango', 'second'],
    ['Achieng', 'Anyango', 'second'],
  ] as const) {
    await addRelative(page, 'A child')
    await typeFirstName(page, child)
    await page.getByRole('radio', { name: `${mother} Ochieng’s ${which} wife` }).click()
    await save(page)
    await expect(heading(page, 'Ochieng')).toBeVisible()
  }

  const first = section(page, 'Children with Akoth, first wife')
  const second = section(page, 'Children with Anyango, second wife')
  await expect(first.getByRole('link')).toContainText(['Otieno'])
  await expect(second.getByRole('link')).toContainText(['Omondi', 'Achieng'])

  await written(page)
  await reloadApp(page)
  await expect(second.getByRole('link')).toContainText(['Omondi', 'Achieng'])
})

test('Save pressed twice in a row adds one person, not two', async ({ page }) => {
  await seedFamily(page)
  await openApp(page, personPath('akoth'))
  await addRelative(page, 'A brother or sister')
  await typeFirstName(page, 'Adhiambo')
  // Both submits happen before the form has been left, as a quick double tap would.
  await page.locator('form#task-form').evaluate((form: HTMLFormElement) => {
    form.requestSubmit()
    form.requestSubmit()
  })
  await expect(heading(page, 'Akoth')).toBeVisible()
  await expect(section(page, 'Brothers and sisters').getByRole('link')).toHaveCount(1)
})

test('saying whose child it is cannot be skipped when there are several wives', async ({
  page,
}) => {
  await seedFamily(page)
  await openApp(page, `${personPath('ochieng')}/add/child`)
  await typeFirstName(page, 'Zawadi')
  await save(page)
  await expect(page.getByText('Choose the other parent, or “Not known”.')).toBeVisible()
  await expect(heading(page, 'Add a child of Ochieng')).toBeVisible()
})

test('a parent added to someone with two birth parents starts as a step-parent and saves', async ({
  page,
}) => {
  await seedFamily(page)
  await openApp(page, `${personPath('otieno')}/add/parent`)
  await expect(
    page.getByText('Otieno already has two birth parents, so this person is added'),
  ).toBeVisible()
  await expect(page.getByRole('radio', { name: /^Step-parent/ })).toBeChecked()
  await typeFirstName(page, 'Zawadi')
  await page.getByRole('radio', { name: 'No, or not sure' }).click()
  await save(page)
  await expect(page.getByText('already has two birth parents. Choose')).toHaveCount(0)
  await expect(heading(page, 'Otieno Ochieng')).toBeVisible()
})

test('a parent added to someone with no parents starts as born to them, with no extra line', async ({
  page,
}) => {
  await seedFamily(page)
  await openApp(page, `${personPath('ochieng')}/add/parent`)
  const how = page.getByRole('button', { name: 'Adopted, step or foster parent?' })
  await expect(how).toHaveAttribute('aria-expanded', 'false')
  await how.click()
  await expect(page.getByRole('radio', { name: /^Born to them/ })).toBeChecked()
  await expect(page.getByText('already has two birth parents')).toHaveCount(0)
})

/** Just after a load the page is drawn again, and slow WebKit can lose the first tap. */
const changeDetails = (page: Page) =>
  expect(async () => {
    await page.getByRole('link', { name: 'Change details' }).click({ timeout: 2000 })
    await expect(page.getByRole('textbox', { name: 'Year born' })).toBeVisible({ timeout: 3000 })
  }).toPass()

test('a date is changed to "about 1940", and the change can be undone', async ({ page }) => {
  await seedFamily(page)
  await openApp(page, personPath('awino'))
  await expect(page.getByText('Born April 1938', { exact: true })).toBeVisible()
  await changeDetails(page)
  await page.getByRole('textbox', { name: 'Year born' }).fill('1940')
  await page.getByRole('checkbox', { name: 'Approximate' }).check()
  // The month and day are already open, because April is recorded.
  await page.getByRole('textbox', { name: 'Month' }).fill('')
  await save(page)
  await expect(page.getByText('Born about 1940', { exact: true })).toBeVisible()
  await written(page)
  await reloadApp(page)
  await expect(page.getByText('Born about 1940', { exact: true })).toBeVisible()

  await changeDetails(page)
  await page.getByRole('textbox', { name: 'Year born' }).fill('1941')
  await save(page)
  await expect(page.getByText('Born about 1941', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Born about 1940', { exact: true })).toBeVisible()
})

test('remove and undo, then remove and bring back later', async ({ page }) => {
  await seedFamily(page)
  const remove = async () => {
    await openApp(page, personPath('anyango'))
    await chooseFromMenu(page, 'Remove from this family')
    await expect(
      page.locator('.toast').getByText('Removed Anyango from this family.'),
    ).toBeVisible()
    await written(page)
  }
  const wives = async () => {
    await page.getByRole('link', { name: /^Ochieng Odhiambo/ }).click()
    return section(page, 'Wives').getByRole('link')
  }

  await remove()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(await wives()).toContainText(['Akoth', 'Anyango', 'Awino'])
  await written(page)

  await remove()
  await openApp(page, '/me/removed')
  await page.getByRole('button', { name: 'Bring back Anyango' }).click()
  await expect(page.locator('.toast').getByText('Brought back: Anyango.')).toBeVisible()
  await written(page)
  await openApp(page, personPath('anyango'))
  await expect(section(page, 'Husband').getByRole('link')).toContainText(['Ochieng Odhiambo'])
  await expect(section(page, 'Children').getByRole('link')).toHaveCount(4)
})

test('a search that finds nobody offers to bring back a removed person', async ({ page }) => {
  await seedFamily(page)
  await openApp(page, personPath('anyango'))
  await chooseFromMenu(page, 'Remove from this family')
  await expect(page.locator('.toast').getByText('Removed Anyango from this family.')).toBeVisible()
  await written(page)

  await openApp(page, '/search?q=Anyango')
  await expect(page.getByText(/Anyango was removed on /)).toBeVisible()
  await page.getByRole('button', { name: 'Bring back Anyango' }).click()
  await expect(page.locator('.toast').getByText('Brought back: Anyango.')).toBeVisible()
  await expect(page.getByRole('list', { name: 'People found' })).toContainText('Anyango')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText(/Anyango was removed on /)).toBeVisible()

  await openApp(page, '/search?q=Zzyzx')
  await expect(page.getByText('No one called “Zzyzx” in this family')).toBeVisible()
  await expect(page.getByText(/was removed on/)).toHaveCount(0)
})

test('the last changes can be undone one after another from the menu', async ({ page }) => {
  await addFirstPerson(page, 'Ochieng', 'Male')
  for (const name of ['Akoth', 'Anyango']) {
    await addRelative(page, 'A husband, wife or partner')
    await typeFirstName(page, name)
    await save(page)
    await expect(heading(page, 'Ochieng')).toBeVisible()
  }
  for (const left of [1, 0]) {
    await chooseFromMenu(page, 'Undo the last change')
    await expect(page.getByRole('region', { name: /^Wi(fe|ves)$/ }).getByRole('link')).toHaveCount(
      left,
    )
  }
})

test('the simple list shows the family around one person', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('tawi.settings', JSON.stringify({ simpleMode: true })),
  )
  await seedFamily(page)
  await openApp(page, '/')
  await expect(heading(page, 'Otieno Ochieng')).toBeVisible()
  await expect(section(page, 'Parents').getByRole('link')).toContainText([
    'your father',
    'your mother',
  ])

  await section(page, 'Parents')
    .getByRole('link', { name: /^Ochieng Odhiambo/ })
    .click()
  await expect(heading(page, 'Ochieng Odhiambo')).toBeVisible()
  await expect(section(page, 'Wives').getByRole('link')).toContainText([
    'first wife · your mother',
    'second wife · your step-mother',
    'third wife · your step-mother',
  ])
  await expect(section(page, 'Children with Anyango, second wife').getByRole('link')).toHaveCount(4)

  await page.getByRole('button', { name: 'Back' }).click()
  await expect(heading(page, 'Otieno Ochieng')).toBeVisible()
})

test('a "please check" card appears for a date that cannot be right', async ({ page }) => {
  await seedFamily(page)
  await openApp(page, `${personPath('anyango')}/edit`)
  await page.getByRole('textbox', { name: 'Year born' }).fill('1952')
  await save(page)
  await expect(page.getByTestId('age-check')).toContainText(/Anyango was under 12 when Omondi/)
  await page.getByRole('button', { name: 'Save anyway' }).click()
  await expect(heading(page, 'Anyango')).toBeVisible()
  await written(page)
  await openApp(page, '/')
  await page.getByRole('link', { name: /^Please check/ }).click()
  await page.getByRole('button', { name: 'This is right' }).first().click()
  await expect(page.locator('.toast').getByText('Marked as right.')).toBeVisible()
})

test('a child who would be older than their mother is checked before saving, never blocked', async ({
  page,
}) => {
  await seedFamily(page)
  await openApp(page, personPath('anyango'))
  await addRelative(page, 'A child')
  await typeFirstName(page, 'Kamau')
  await page.getByRole('button', { name: 'Add a year, if you know it' }).click()
  await page.getByRole('textbox', { name: 'Year born' }).fill('1920')
  await save(page)
  const card = page.getByTestId('age-check')
  await expect(card).toContainText('Kamau would be older than their mother, Anyango')
  await expect(heading(page, 'Add a child of Anyango')).toBeVisible()
  // Fixing the year clears the card and saves with no question.
  await page.getByRole('textbox', { name: 'Year born' }).fill('1960')
  await save(page)
  await expect(heading(page, 'Anyango')).toBeVisible()
  await expect(page.getByTestId('age-check')).toHaveCount(0)

  // The warning can be ignored: Save anyway keeps the person.
  await addRelative(page, 'A child')
  await typeFirstName(page, 'Wambui')
  await page.getByRole('button', { name: 'Add a year, if you know it' }).click()
  await page.getByRole('textbox', { name: 'Year born' }).fill('1920')
  await save(page)
  await page.getByRole('button', { name: 'Save anyway' }).click()
  await expect(heading(page, 'Anyango')).toBeVisible()
  await expect(page.getByRole('link', { name: /^Wambui/ })).toBeVisible()
})

test('a person who looks like someone already there is asked about before saving', async ({
  page,
}) => {
  await seedFamily(page)
  await openApp(page, personPath('anyango'))
  await addRelative(page, 'A child')
  await typeFirstName(page, 'Omondi')
  await save(page)
  const card = page.getByTestId('same-person')
  await expect(card).toContainText('Is this the same person as Omondi Ochieng?')
  await expect(heading(page, 'Add a child of Anyango')).toBeVisible()

  // Same person: the form is left and Omondi opens. Nobody was added.
  await card.getByRole('link', { name: /Same person, open Omondi/ }).click()
  await expect(heading(page, 'Omondi Ochieng')).toBeVisible()
  await openApp(page, personPath('anyango'))
  await expect(page.getByRole('link', { name: /^Omondi/ })).toHaveCount(1)

  // A different person with the same name: saved, and not asked about again.
  await addRelative(page, 'A child')
  await typeFirstName(page, 'Omondi')
  await save(page)
  await page.getByRole('button', { name: 'No, different person' }).click()
  await expect(heading(page, 'Anyango')).toBeVisible()
  await expect(page.getByRole('link', { name: /^Omondi/ })).toHaveCount(2)

  // A name nobody has goes straight through.
  await addRelative(page, 'A child')
  await typeFirstName(page, 'Zawadi')
  await save(page)
  await expect(heading(page, 'Anyango')).toBeVisible()
  await expect(page.getByTestId('same-person')).toHaveCount(0)
})

test('a family can be built with the keyboard alone', async ({ page, browserName }) => {
  // Safari reaches links with Option+Tab.
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  const tabTo = async (target: Locator) => {
    await expect(target).toBeVisible()
    for (let i = 0; i < 60; i += 1) {
      if (await target.evaluate((element) => element === document.activeElement)) return
      await page.keyboard.press(tab)
    }
    await expect(target).toBeFocused()
  }

  await seedAccount(page)
  await tabTo(page.getByRole('link', { name: 'Add my name' }))
  await page.keyboard.press('Enter')
  await expect(heading(page, 'Add your name')).toBeVisible()
  await tabTo(page.getByRole('textbox', { name: 'First name' }))
  await page.keyboard.type('Nyokabi')
  await page.keyboard.press('Enter')
  await tabTo(page.getByRole('link', { name: 'Open page' }))
  await page.keyboard.press('Enter')
  await expect(heading(page, 'Nyokabi')).toBeVisible()

  await tabTo(page.getByRole('button', { name: 'Add a relative' }))
  await page.keyboard.press('Enter')
  await tabTo(page.getByRole('link', { name: 'A child' }))
  await page.keyboard.press('Enter')
  await tabTo(page.getByRole('textbox', { name: 'First name' }))
  await page.keyboard.type('Njeri')
  // The arrows choose within a group of choices.
  await tabTo(page.getByRole('button', { name: 'Adopted, step or foster child?' }))
  await page.keyboard.press('Enter')
  await tabTo(page.getByRole('radio', { name: 'Born to them' }))
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('radio', { name: 'Adopted' })).toBeChecked()
  await tabTo(page.getByRole('button', { name: 'Save', exact: true }))
  await page.keyboard.press('Enter')
  await expect(heading(page, 'Nyokabi')).toBeVisible()
  await expect(section(page, 'Children').getByRole('link')).toContainText([
    'your child (by adoption)',
  ])
})
