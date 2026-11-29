/**
 * The family this phone holds, as Solid signals. Screens read `family()` and change the tree
 * only through `change()`, which saves it and offers Undo.
 */
import {
  emptyTree,
  indexTree,
  newId,
  tombstone,
  type AccountId,
  type PersonId,
  type Step,
  type TreeId,
  type TreeIndex,
  type TreeState,
} from '@tawi/domain'
import {
  createTreeDocs,
  encodeDoc,
  mergeIntoDoc,
  onLocalUpdate,
  type DocName,
  type TreeDocs,
} from '@tawi/sync'
import { createSignal } from 'solid-js'
import { TawiDb } from '../data/db'
import { createTreeRepo, type DeviceRecord, type DocUpdate, type TreeRepo } from '../data/tree-repo'
import { createTreeSession, type Commit, type TreeSession } from '../data/tree-session'
import type { Vault } from '../data/vault'
import { requestPersistentStorage } from '../pwa/persist'
import { showToast } from '../ui/toast'
import { undoStack } from './app-undo'
import { setWriting } from './save-status'

export type Family = {
  state: TreeState
  index: TreeIndex
  device: DeviceRecord
}

/** `new`: no account on this phone. `locked`: there is one, and nothing is read until unlock. */
export type FamilyStatus = 'loading' | 'new' | 'locked' | 'ready' | 'failed'

const [status, setStatus] = createSignal<FamilyStatus>('loading')
const [family, setFamily] = createSignal<Family | undefined>()
export { family, status }

const RECENT_KEPT = 6

export const db = new TawiDb()

let repo: TreeRepo
let docs: TreeDocs | undefined
const [record, setRecord] = createSignal<DeviceRecord | undefined>()
export { record as deviceRecord }
let device: DeviceRecord
let session: TreeSession | undefined
let saving: Promise<unknown> = Promise.resolve()
let unwritten = 0
let channel: BroadcastChannel | undefined
/** Changes to the open tree that are not stored yet. A failed save leaves them here. */
let unsaved: DocUpdate[] = []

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
  const next = device
  save(() => repo.saveDevice(next))
  setRecord(next)
  publish()
}
export { saveDevice as updateDevice }

const saveTree = (treeId: TreeId): void =>
  save(async () => {
    const updates = unsaved
    unsaved = []
    try {
      await repo.saveUpdates(treeId, updates)
    } catch (error) {
      unsaved = [...updates, ...unsaved]
      throw error
    }
    channel?.postMessage(treeId)
  })

const wholeTree = (docs: TreeDocs): DocUpdate[] =>
  (['main', 'details'] as const).flatMap((name: DocName) => {
    const doc = docs[name]
    return doc ? [{ name, update: encodeDoc(doc) }] : []
  })

const open = (opened: TreeDocs): void => {
  docs = opened
  const treeId = device.treeId!
  onLocalUpdate(opened, (name, update) => unsaved.push({ name, update }))
  session = createTreeSession(
    opened,
    () => {
      publish()
      saveTree(treeId)
    },
    () => tombstone(device.accountId, new Date().toISOString()),
  )
  if (channel) {
    channel.onmessage = async () => {
      await repo.mergeStored(treeId, opened)
      session?.reload()
      publish()
    }
  }
  publish()
}

/** Finds out whether this phone has an account. Reads nothing that needs the key. */
export const initFamily = async (): Promise<void> => {
  try {
    channel = 'BroadcastChannel' in window ? new BroadcastChannel('tawi.tree') : undefined
    setStatus((await db.account.get('local')) ? 'locked' : 'new')
  } catch (error) {
    console.error(error)
    setStatus('failed')
  }
}

/** After unlock, or after an account was made or brought to this phone. */
export const openFamily = async (
  vault: Vault,
  accountId: string,
  initial: Partial<DeviceRecord> = {},
): Promise<void> => {
  repo = createTreeRepo(db, vault)
  const stored = await repo.loadDevice()
  device = stored ?? { accountId: accountId as AccountId, recent: [], hidden: [], ...initial }
  if (!stored) await repo.saveDevice(device)
  const opened = device.treeId && (await repo.loadTree(device.treeId))
  if (opened) open(opened)
  setRecord(device)
  setStatus('ready')
}

/** Reloading is the surest way to forget every key and every name. */
export const lockFamily = async (): Promise<void> => {
  await saving
  window.location.assign('/')
}

/** The whole tree, for a backup. */
export const exportTree = ():
  | { treeId: TreeId; main: Uint8Array; details: Uint8Array }
  | undefined =>
  docs && device.treeId
    ? { treeId: device.treeId, main: encodeDoc(docs.main), details: encodeDoc(docs.details!) }
    : undefined

/** Merges a backed-up tree into what is here, and makes it the open one. */
export const importTree = async (
  tree: { treeId: TreeId; main: Uint8Array; details: Uint8Array },
  record: Pick<DeviceRecord, 'meId' | 'recent' | 'hidden'>,
): Promise<void> => {
  await saving
  await repo.saveUpdates(tree.treeId, [
    { name: 'main', update: tree.main },
    { name: 'details', update: tree.details },
  ])
  device = { ...device, ...record, treeId: tree.treeId }
  await repo.saveDevice(device)
  const opened = (await repo.loadTree(tree.treeId))!
  if (docs) {
    for (const name of ['main', 'details'] as const) mergeIntoDoc(opened[name]!, tree[name])
  }
  open(opened)
  setRecord(device)
}

export const stamp = () => ({ createdBy: device.accountId, createdAt: new Date().toISOString() })

/** A new, empty family on this phone. The first change usually adds the person holding it. */
export const startFamily = (title: string): void => {
  const treeId = newId('tree')
  device = { ...device, treeId }
  const next = device
  const created = createTreeDocs(emptyTree(title))
  unsaved = wholeTree(created)
  saveTree(treeId)
  save(() => repo.saveDevice(next))
  open(created)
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
