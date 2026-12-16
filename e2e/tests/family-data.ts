/** Puts the polygamous sample family on the phone before a test, without any hook in the app. */
import {
  createPasswordUnlock,
  encryptLocal,
  generateDeviceKey,
  generateIdentity,
  generateLocalKey,
  generateUserMasterKey,
  init,
  issueDeviceCertificate,
  sealKeyBundle,
  wrapDeviceKey,
  wrapLocalKey,
  wrapUserMasterKey,
} from '@tawi/crypto'
import { polygamousFamily, type Fixture } from '@tawi/domain/fixtures'
import { createTreeDocs, encodeDoc } from '@tawi/sync'
import type { Page } from 'flashwright/test'
import { expect, navigate, reload } from './fixtures'

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const newId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(26)), (b, i) =>
    i === 0 ? ALPHABET[b % 8] : ALPHABET[b % 32],
  ).join('')

export const sample = polygamousFamily()

/** The address of a person in the sample family, e.g. personPath('akoth'). */
export const personPath = (label: string): string => `/family/person/${sample.people[label]}`

export const PASSWORD = 'amani garden river stone'

/** Stretching the password is slow on purpose, so every test's account shares one stretch. */
const stretched = (async () => {
  await init()
  return createPasswordUnlock(PASSWORD)
})()

const base64url = (data: Uint8Array): string => Buffer.from(data).toString('base64url')

/**
 * A new account whose phone opens with `PASSWORD`, one per test: the server keeps every family
 * (and the account that owns it), so each test needs an account of its own.
 */
const sealedAccount = async (fixture: Fixture, me: string) => {
  const { unlockKey, authKey, params } = await stretched
  const accountId = newId()
  const deviceId = newId()
  const treeId = newId()
  const login = `${newId().toLowerCase()}@example.org`
  const umk = generateUserMasterKey()
  const identity = generateIdentity()
  const deviceKey = generateDeviceKey()
  const localKey = generateLocalKey()
  const docs = createTreeDocs(fixture.state)
  const device = JSON.stringify({
    accountId,
    treeId,
    meId: fixture.people[me],
    recent: [],
    hidden: [],
  })
  const seal = (store: string, id: string, plain: Uint8Array) => ({
    id,
    updatedAt: Date.now(),
    sealed: [...encryptLocal(localKey, `${store}/${id}`, plain)],
  })
  const row = {
    certificate: issueDeviceCertificate(identity, {
      accountId,
      deviceId,
      devicePublicKey: deviceKey.publicKey,
      createdAt: Date.now(),
    }),
    wrappedDeviceKey: wrapDeviceKey(localKey, deviceKey, deviceId),
    wrappedLocalKey: wrapLocalKey(umk, localKey, deviceId),
    keyBundle: sealKeyBundle(umk, identity, accountId, 1),
  }
  const password = { ...params, wrappedUmk: wrapUserMasterKey(unlockKey, umk, accountId) }
  const list = <K extends string>(record: Record<K, Uint8Array>) =>
    Object.fromEntries(
      Object.entries<Uint8Array>(record).map(([name, value]) => [name, [...value]]),
    ) as Record<K, number[]>
  const wrappedUmk = wrapUserMasterKey(unlockKey, umk, accountId)
  return {
    // What the server is told when the account is made, as `POST /api/accounts` takes it.
    registration: {
      id: accountId,
      signPk: base64url(identity.signPublicKey),
      boxPk: base64url(identity.boxPublicKey),
      keyBundle: base64url(row.keyBundle),
      device: {
        id: deviceId,
        signPk: base64url(deviceKey.publicKey),
        certificate: base64url(row.certificate),
      },
      password: {
        login,
        kdfSalt: base64url(params.salt),
        kdfOpslimit: params.opslimit,
        kdfMemlimit: params.memlimit,
        authKey: base64url(authKey),
        wrappedUmk: base64url(wrappedUmk),
      },
      email: login,
    },
    account: { accountId, deviceId, ...list(row) },
    password: {
      opslimit: password.opslimit,
      memlimit: password.memlimit,
      ...list({ salt: password.salt, wrappedUmk: password.wrappedUmk }),
    },
    docs: [
      seal('docs', treeId, encodeDoc(docs.main)),
      seal('docs', `${treeId}/details`, encodeDoc(docs.details!)),
    ],
    device: seal('device', 'local', new TextEncoder().encode(device)),
    emptyDevice: seal(
      'device',
      'local',
      new TextEncoder().encode(JSON.stringify({ accountId, recent: [], hidden: [] })),
    ),
  }
}

/** Unlocks if the page that just loaded is locked. */
const unlockIfLocked = async (page: Page): Promise<void> => {
  const heading = page.getByRole('heading', { level: 1 })
  await expect(heading).toBeVisible()
  if ((await heading.textContent()) !== 'Open Tawi') return
  await page.getByLabel('Your password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  // Stretching the password is slow on a busy machine.
  await expect(page.getByRole('heading', { name: 'Open Tawi' })).toBeHidden({ timeout: 30_000 })
}

/** Loads an address from scratch, as opening the app does, and unlocks it. */
export const openApp = async (page: Page, path: string): Promise<void> => {
  await navigate(page, path)
  await unlockIfLocked(page)
}

/**
 * Opens the header menu by keyboard, and picks one item. On phones the menu is a sheet that slides
 * up, and a scripted tap that lands while it still moves is ignored or drags it closed.
 */
export const chooseFromMenu = async (page: Page, name: string): Promise<void> => {
  await page.getByRole('button', { name: 'Menu' }).press('Enter')
  const items = page.getByRole('menuitem')
  await expect(items.first()).toBeFocused()
  const item = page.getByRole('menuitem', { name })
  for (let i = (await items.count()) - 1; i > 0; i -= 1) {
    if (await item.evaluate((element) => element === document.activeElement)) break
    await page.keyboard.press('ArrowDown')
  }
  await expect(item).toBeFocused()
  await page.keyboard.press('Enter')
  // Wait for the sheet to leave, so that the next opening is not lost in it.
  await expect(page.getByRole('menu')).toBeHidden()
}

/**
 * From a person's page: opens the "Add a relative" sheet by keyboard and picks a kind. The sheet
 * slides up, and a scripted click that lands while it still moves can miss the link.
 */
export const addRelative = async (page: Page, kind: string): Promise<void> => {
  await page.getByRole('button', { name: 'Add a relative' }).press('Enter')
  const link = page.getByRole('link', { name: kind })
  await expect(link).toBeVisible()
  await link.focus()
  await page.keyboard.press('Enter')
}

/** Locks Tawi from the menu on Me. */
export const lock = async (page: Page): Promise<void> => {
  await go(page, '/me')
  await chooseFromMenu(page, 'Lock Tawi')
}

export const reloadApp = async (page: Page): Promise<void> => {
  await reload(page)
  await unlockIfLocked(page)
}

/** Moves inside the running app, which stays unlocked. */
export const go = async (page: Page, path: string): Promise<void> => {
  await page.evaluate((to) => {
    history.pushState(null, '', to)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
  await expect(page).toHaveURL((url) => url.pathname === path)
  // A toast under the pointer stays open, and would cover the buttons at the foot of the screen.
  await page.mouse.move(0, 0)
}

const write = async (
  page: Page,
  family: boolean,
  fixture: Fixture = sample,
  me = 'otieno',
): Promise<void> => {
  const { docs, device, emptyDevice, registration, ...account } = await sealedAccount(fixture, me)
  await page.goto('/')
  // The first screen shows only once the database is open.
  await expect(page).toHaveURL(/\/welcome$/)
  // A new address each time: making accounts is limited per address.
  const made = await page.request.post('/api/accounts', {
    headers: { 'x-tawi-request': '1', 'cf-connecting-ip': newId() },
    data: registration,
  })
  expect(made.status()).toBe(201)
  await put(page, {
    ...account,
    docs: family ? docs : [],
    device: family ? device : emptyDevice,
  })
  await openApp(page, '/')
}

/** An account with no family yet, as after signing up. */
export const seedAccount = (page: Page): Promise<void> => write(page, false)

/**
 * Writes the family into the app's own database, sealed as the app seals it, with Otieno
 * (first son of the first wife) as the person holding the phone.
 */
export const seedFamily = (page: Page, fixture: Fixture = sample, me = 'otieno'): Promise<void> =>
  write(page, true, fixture, me)

const put = async (
  page: Page,
  data: Omit<Awaited<ReturnType<typeof sealedAccount>>, 'emptyDevice' | 'registration'>,
) => {
  await page.evaluate(async ({ account, password, docs, device }) => {
    const bytes = (value: unknown) => new Uint8Array(value as number[])
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('tawi')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const write = db.transaction(['account', 'docs', 'device'], 'readwrite')
    write.objectStore('account').put({
      id: 'local',
      accountId: account.accountId,
      deviceId: account.deviceId,
      certificate: bytes(account['certificate']),
      wrappedDeviceKey: bytes(account['wrappedDeviceKey']),
      wrappedLocalKey: bytes(account['wrappedLocalKey']),
      keyBundle: bytes(account['keyBundle']),
      password: {
        salt: bytes(password['salt']),
        opslimit: password.opslimit,
        memlimit: password.memlimit,
        wrappedUmk: bytes(password['wrappedUmk']),
        onServer: false,
      },
    })
    for (const row of docs) {
      write.objectStore('docs').put({ ...row, sealed: bytes(row.sealed) })
    }
    write.objectStore('device').put({ ...device, sealed: bytes(device.sealed) })
    await new Promise((resolve, reject) => {
      write.oncomplete = resolve
      write.onerror = () => reject(write.error)
    })
    db.close()
  }, data)
}

/**
 * Waits until every change is stored: the save button has settled, and is not busy. "Sending your
 * changes" does not count, because reloading then can lose what was just done.
 */
export const written = async (page: Page) => {
  const button = page.getByRole('button', {
    name: /^(Saved on this phone|Saved everywhere|Waiting for internet)$/,
  })
  await expect(button).toBeVisible()
  await expect(button).not.toHaveAttribute('data-busy')
}
