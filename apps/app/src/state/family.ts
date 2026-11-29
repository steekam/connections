/**
 * The family this phone holds, as Solid signals. Screens read `family()` and change the tree
 * only through `change()`, which saves it and offers Undo.
 */
import {
  emptyTree,
  indexTree,
  newId,
  tombstone,
  type PersonId,
  type Step,
  type TreeIndex,
  type TreeState,
} from '@tawi/domain'
import { createTreeDoc, encodeDoc, mergeIntoDoc, type TreeDoc } from '@tawi/sync'
import { createSignal } from 'solid-js'
import { TawiDb } from '../data/db'
import { createTreeRepo, type DeviceRecord, type TreeRepo } from '../data/tree-repo'
import { createTreeSession, type Commit, type TreeSession } from '../data/tree-session'
import { deviceVault } from '../data/vault'
import { requestPersistentStorage } from '../pwa/persist'
import { showToast } from '../ui/toast'
import { undoStack } from './app-undo'
import { setWriting } from './save-status'

export type Family = {
  state: TreeState
  index: TreeIndex
  device: DeviceRecord
}

export type FamilyStatus = 'loading' | 'ready' | 'failed'

const [status, setStatus] = createSignal<FamilyStatus>('loading')
const [family, setFamily] = createSignal<Family | undefined>()
export { family, status }

const RECENT_KEPT = 6

let repo: TreeRepo
let device: DeviceRecord
let session: TreeSession | undefined
let saving: Promise<unknown> = Promise.resolve()
let unwritten = 0
let channel: BroadcastChannel | undefined

const publish = (): void => {
  setFamily(session ? { state: session.state, index: indexTree(session.state), device } : undefined)
}

/** Writes in order, and says so plainly if the phone refuses. */
const save = (write: () => Promise<void>): void => {
  unwritten += 1
  setWriting(true)
  saving = saving
    .then(write)
    .catch((error: unknown) => {
      console.error(error)
      showToast('This phone could not save the last change. Check that it has free space.')
    })
    .finally(() => {
      unwritten -= 1
      setWriting(unwritten > 0)
    })
}

const saveDevice = (patch: Partial<DeviceRecord>): void => {
  device = { ...device, ...patch }
  const record = device
  save(() => repo.saveDevice(record))
  publish()
}

const open = (doc: TreeDoc): void => {
  const treeId = device.treeId!
  session = createTreeSession(
    doc,
    () => {
      publish()
      save(async () => {
        await repo.saveTree(treeId, doc)
        channel?.postMessage(treeId)
      })
    },
    () => tombstone(device.accountId, new Date().toISOString()),
  )
  if (channel) {
    channel.onmessage = async () => {
      const stored = await repo.loadTree(treeId)
      if (!stored) return
      mergeIntoDoc(doc, encodeDoc(stored))
      session?.reload()
      publish()
    }
  }
  publish()
}

/** Development only: fills an empty phone with the polygamous sample family. */
const seed = async (): Promise<void> => {
  const { polygamousFamily } = await import('@tawi/domain/fixtures')
  const { state, people } = polygamousFamily()
  const treeId = newId('tree')
  device = { ...device, treeId, meId: people['otieno'] }
  await repo.saveTree(treeId, createTreeDoc(state))
  await repo.saveDevice(device)
}

export const initFamily = async (): Promise<void> => {
  try {
    repo = createTreeRepo(new TawiDb(), deviceVault)
    channel = 'BroadcastChannel' in window ? new BroadcastChannel('tawi.tree') : undefined
    const stored = await repo.loadDevice()
    device = stored ?? { accountId: newId('account'), recent: [], hidden: [] }
    if (!stored && import.meta.env.DEV) await seed()
    const doc = device.treeId && (await repo.loadTree(device.treeId))
    if (doc) open(doc)
    setStatus('ready')
  } catch (error) {
    console.error(error)
    setStatus('failed')
  }
}

export const stamp = () => ({ createdBy: device.accountId, createdAt: new Date().toISOString() })

/** A new, empty family on this phone. The first change usually adds the person holding it. */
export const startFamily = (title: string): void => {
  const treeId = newId('tree')
  device = { ...device, treeId }
  const record = device
  const doc = createTreeDoc(emptyTree(title))
  save(async () => {
    await repo.saveTree(treeId, doc)
    await repo.saveDevice(record)
  })
  open(doc)
  void requestPersistentStorage()
}

/**
 * Runs a command on the open family. When it works, `message` appears with an Undo button;
 * when it is refused, nothing changes and the reasons come back.
 */
export const change = (message: string, step: Step): Commit => {
  const result = session!.commit(step)
  if (result.ok) undoStack.push({ message, undo: result.undo })
  return result
}

export const currentState = (): TreeState => session!.state

export const setMe = (meId: PersonId): void => saveDevice({ meId })

export const visit = (personId: PersonId): void => {
  if (device.recent[0] === personId) return
  const recent = [personId, ...device.recent.filter((id) => id !== personId)]
  saveDevice({ recent: recent.slice(0, RECENT_KEPT) })
}

export const hideIssue = (id: string, message: string): void => {
  saveDevice({ hidden: [...device.hidden, id] })
  undoStack.push({
    message,
    undo: () => saveDevice({ hidden: device.hidden.filter((other) => other !== id) }),
  })
}
