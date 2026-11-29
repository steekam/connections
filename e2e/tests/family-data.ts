/** Puts the polygamous sample family on the phone before a test, without any hook in the app. */
import { polygamousFamily } from '@tawi/domain/fixtures'
import { createTreeDocs, encodeDoc } from '@tawi/sync'
import type { Page } from 'flashwright/test'
import { expect } from './fixtures'

const TREE_ID = '00000000000000000000000TRE'

export const sample = polygamousFamily()

/** The address of a person in the sample family, e.g. personPath('akoth'). */
export const personPath = (label: string): string => `/family/person/${sample.people[label]}`

/**
 * Writes the family into the app's own database, with Otieno (first son of the first wife) as
 * the person holding the phone. WP-11: seal these records once the vault encrypts.
 */
export const seedFamily = async (page: Page): Promise<void> => {
  const docs = createTreeDocs(sample.state)
  const main = [...encodeDoc(docs.main)]
  const details = [...encodeDoc(docs.details!)]
  const device = JSON.stringify({
    accountId: '00000000000000000000000ACC',
    treeId: TREE_ID,
    meId: sample.people['otieno'],
    recent: [],
    hidden: [],
  })
  await page.goto('/')
  // The first screen shows only once the database is open.
  await expect(page.getByRole('heading', { level: 1, name: 'Your family' })).toBeVisible()
  await page.evaluate(
    async ({ treeId, main, details, device }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('tawi')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const write = db.transaction(['docs', 'device'], 'readwrite')
      const updatedAt = Date.now()
      write.objectStore('docs').put({ id: treeId, updatedAt, sealed: new Uint8Array(main) })
      write
        .objectStore('docs')
        .put({ id: `${treeId}/details`, updatedAt, sealed: new Uint8Array(details) })
      write
        .objectStore('device')
        .put({ id: 'local', updatedAt, sealed: new TextEncoder().encode(device) })
      await new Promise((resolve, reject) => {
        write.oncomplete = resolve
        write.onerror = () => reject(write.error)
      })
      db.close()
    },
    { treeId: TREE_ID, main, details, device },
  )
}
