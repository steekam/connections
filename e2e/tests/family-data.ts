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
import { polygamousFamily } from '@tawi/domain/fixtures'
import { createTreeDocs, encodeDoc } from '@tawi/sync'
import type { Page } from 'flashwright/test'
import { expect } from './fixtures'

const TREE_ID = '00000000000000000000000TRE'

export const sample = polygamousFamily()

/** The address of a person in the sample family, e.g. personPath('akoth'). */
export const personPath = (label: string): string => `/family/person/${sample.people[label]}`

export const PASSWORD = 'amani garden river stone'

/** An account whose phone opens with `PASSWORD`, made once and shared by every test. */
const sealedAccount = (async () => {
  await init()
  const accountId = '00000000000000000000000ACC'
  const deviceId = '00000000000000000000000DEV'
  const umk = generateUserMasterKey()
  const identity = generateIdentity()
  const deviceKey = generateDeviceKey()
  const localKey = generateLocalKey()
  const { unlockKey, params } = await createPasswordUnlock(PASSWORD)
  const docs = createTreeDocs(sample.state)
  const device = JSON.stringify({
    accountId,
    treeId: TREE_ID,
    meId: sample.people['otieno'],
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
  return {
    account: { accountId, deviceId, ...list(row) },
    password: {
      opslimit: password.opslimit,
      memlimit: password.memlimit,
      ...list({ salt: password.salt, wrappedUmk: password.wrappedUmk }),
    },
    docs: [
      seal('docs', TREE_ID, encodeDoc(docs.main)),
      seal('docs', `${TREE_ID}/details`, encodeDoc(docs.details!)),
    ],
    device: seal('device', 'local', new TextEncoder().encode(device)),
    emptyDevice: seal(
      'device',
      'local',
      new TextEncoder().encode(JSON.stringify({ accountId, recent: [], hidden: [] })),
    ),
  }
})()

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
  await page.goto(path)
  await unlockIfLocked(page)
}

export const reloadApp = async (page: Page): Promise<void> => {
  await page.reload()
  await unlockIfLocked(page)
}

/** Moves inside the running app, which stays unlocked. */
export const go = async (page: Page, path: string): Promise<void> => {
  await page.evaluate((to) => {
    history.pushState(null, '', to)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
  await expect(page).toHaveURL((url) => url.pathname === path)
}

const write = async (page: Page, family: boolean): Promise<void> => {
  const { docs, device, emptyDevice, ...account } = await sealedAccount
  await page.goto('/')
  // The first screen shows only once the database is open.
  await expect(page.getByRole('heading', { level: 1, name: 'Your family' })).toBeVisible()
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
export const seedFamily = (page: Page): Promise<void> => write(page, true)

const put = async (page: Page, data: Omit<Awaited<typeof sealedAccount>, 'emptyDevice'>) => {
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
