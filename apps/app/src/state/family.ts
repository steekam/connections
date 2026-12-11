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
  carryOver,
  mergeIntoDoc,
  onLocalUpdate,
  openTreeDocs,
  readTree,
  type DocName,
  type TreeDocs,
} from '@tawi/sync'
import { Result } from 'effect'
import { createSignal } from 'solid-js'
import { TawiDb } from '../data/db'
import { addMissing, missingPeople } from '../data/restore-merge'
import { createTreeRepo, type DeviceRecord, type DocUpdate, type TreeRepo } from '../data/tree-repo'
import { createTreeSession, type Commit, type TreeSession } from '../data/tree-session'
import type { Vault } from '../data/vault'
import { requestPersistentStorage } from '../pwa/persist'
import { showToast } from '../ui/toast'
import { undoStack } from './app-undo'
import { saveStatus, setWriting } from './save-status'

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
let vault: Vault
let docs: TreeDocs | undefined
const [record, setRecord] = createSignal<DeviceRecord | undefined>()
export { record as deviceRecord }
/**
 * The record as last written, whatever the screens have been shown. `deviceRecord` is a signal, so
 * while a route change is still in a transition (a lazy screen loading) it reads the older record.
 */
export const currentDevice = (): DeviceRecord | undefined => device
let device: DeviceRecord
let session: TreeSession | undefined
let saving: Promise<unknown> = Promise.resolve()
let unwritten = 0
let channel: BroadcastChannel | undefined
/** Changes to the open tree that are not stored yet. A failed save leaves them here. */
let unsaved: DocUpdate[] = []

/** Set while the tree is shared: the sync engine stores changes, and says who may make them. */
let shared: { mayEdit: () => boolean } | undefined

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
  if (!shared) onLocalUpdate(opened, (name, update) => unsaved.push({ name, update }))
  session = createTreeSession(
    opened,
    () => {
      publish()
      if (!shared) saveTree(device.treeId!)
    },
    () => tombstone(device.accountId, new Date().toISOString()),
  )
  if (channel) {
    channel.onmessage = async () => {
      if (shared) return
      await repo.mergeStored(device.treeId!, opened)
      if (session?.reload()) publish()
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
  opening: Vault,
  accountId: string,
  initial: Partial<DeviceRecord> = {},
): Promise<void> => {
  vault = opening
  repo = createTreeRepo(db, vault)
  const stored = await repo.loadDevice()
  device = stored ?? { accountId: accountId as AccountId, recent: [], hidden: [], ...initial }
  if (!stored) await repo.saveDevice(device)
  if (device.shared) {
    setRecord(device)
    // Local work only, so it is quick and needs no internet. The tree is not shown before it,
    // so that no change can be made that the engine would not hear of.
    await new Promise((resolve) => setTimeout(resolve, 0))
    await (await import('../sharing/live')).openShared()
  }
  if (!session) {
    // A shared tree the engine could not take (another tab holds it) can only be looked at.
    if (device.shared) shared = { mayEdit: () => false }
    const opened = device.treeId && (await repo.loadTree(device.treeId))
    if (opened) open(opened)
  }
  setRecord(device)
  // A family made before it was kept on the server goes up once, before the screens open.
  if (!device.shared && device.treeId) await uploadFirst()
  setStatus('ready')
  void import('../cross/boot')
    .then((m) => m.bootCross())
    .catch((error: unknown) => console.warn(error))
}

const keepOnServer = async (): Promise<void> => {
  await (await import('../sharing/auto')).keepOnServer()
}

/** Up to a few seconds: a phone with no internet opens at once and tries again next time. */
const uploadFirst = async (): Promise<void> => {
  if (!navigator.onLine) return
  await Promise.race([keepOnServer(), new Promise((resolve) => setTimeout(resolve, 8000))])
}

/** The open vault, for the sync engine's own rows. */
export const familyVault = (): Vault => vault

/** Resolves once every change made so far is stored. */
export const saved = async (): Promise<void> => {
  await saving
}

/** Makes the sync engine's documents the open tree. */
export const attachShared = (engine: TreeDocs, rights: { mayEdit: () => boolean }): void => {
  const local = shared ? undefined : docs
  shared = rights
  // The family went from this phone only to the server. What was typed since the first upload
  // moves over in this same step (the engine sends it), and Undo carries on in the new documents.
  if (local && session) {
    carryOver(local, engine)
    docs = engine
    session.moveTo(engine)
    publish()
    return
  }
  open(engine)
}

/** Reads the tree again after another device's changes arrived. */
export const reloadShared = (): void => {
  if (session?.reload()) publish()
}

/** Reloading is the surest way to forget every key and every name. */
export const lockFamily = async (): Promise<void> => {
  await saving
  // The engine stores what it is still holding before the page goes.
  if (shared) await (await import('../sharing/live')).flushSync()
  window.location.assign('/')
}

/** The whole tree, for a backup. */
export const exportTree = ():
  | { treeId: TreeId; main: Uint8Array; details: Uint8Array }
  | undefined =>
  docs && device.treeId
    ? {
        treeId: device.treeId,
        main: encodeDoc(docs.main),
        // Without details access there is no details document to save.
        details: encodeDoc(docs.details ?? openTreeDocs({ main: [] }).main),
      }
    : undefined

/**
 * A backup of the family this phone shares: what the tree lacks is added as ordinary changes by
 * this phone, signed and sent like any other. The membership log and the keys are never touched,
 * and nothing the tree already holds is replaced. Returns how many people were added.
 */
const restoreIntoShared = async (
  tree: { treeId: TreeId; main: Uint8Array; details: Uint8Array },
  record: Pick<DeviceRecord, 'meId'>,
): Promise<number> => {
  // Another family would mix two families into one record the other members never agreed to.
  if (tree.treeId !== device.treeId) throw new Error('other-family')
  const backup = readTree(openTreeDocs({ main: [tree.main], details: [tree.details] })).state
  const added = missingPeople(currentState(), backup)
  const result = change(
    added === 0 ? 'Restored the backup' : `Added ${added} people from the backup`,
    (state) => Result.succeed(addMissing(state, backup)),
  )
  if (Result.isFailure(result)) throw new Error('view-only')
  if (!device.meId && record.meId) saveDevice({ meId: record.meId })
  return added
}

/**
 * Merges a backed-up tree into what is here, and makes it the open one. For a shared family it
 * adds what is missing instead, and returns how many people that was.
 */
export const importTree = async (
  tree: { treeId: TreeId; main: Uint8Array; details: Uint8Array },
  record: Pick<DeviceRecord, 'meId' | 'recent' | 'hidden'>,
): Promise<number | undefined> => {
  await saving
  if (device.shared) return restoreIntoShared(tree, record)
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
  void keepOnServer()
}

/**
 * Files this phone's family, not yet on the server, under a new id. A backup restored under a new
 * account carries an id the server already holds for the old one.
 */
export const moveToNewTreeId = async (): Promise<void> => {
  await saving
  const treeId = newId('tree')
  unsaved = wholeTree(docs!)
  saveTree(treeId)
  saveDevice({ treeId })
  await saving
}

export const stamp = () => ({ createdBy: device.accountId, createdAt: new Date().toISOString() })

/** A new, empty family on this phone. The first change usually adds the person holding it. */
export const startFamily = (title: string): void => {
  const treeId = newId('tree')
  device = { ...device, treeId }
  const next = device
  setRecord(next)
  const created = createTreeDocs(emptyTree(title))
  unsaved = wholeTree(created)
  saveTree(treeId)
  save(() => repo.saveDevice(next))
  open(created)
  void requestPersistentStorage()
  // The family is kept on the server from now on, locked, so a lost phone does not lose it.
  void keepOnServer()
}

/** False for a member who may only look: screens offer them nothing that changes the family. */
export const mayChange = (): boolean => {
  // The rights are not a signal: screens ask again when the family or sync moves.
  family()
  saveStatus()
  return !shared || shared.mayEdit()
}

/**
 * Runs a command on the open family. When it works, `message` appears with an Undo button;
 * when it is refused, nothing changes and the reasons come back.
 */
export const change = (message: string, step: Step): Commit => {
  if (!mayChange()) {
    showToast('You can look at this family, but not change it.')
    return Result.fail([{ code: 'view-only' }])
  }
  const result = session!.commit(step)
  if (Result.isSuccess(result)) undoStack.push({ message, undo: result.success.undo })
  return result
}

/** A change Tawi makes by itself, which the person has nothing to say about: no message, no Undo. */
export const amend = (step: Step): void => {
  if (mayChange()) session!.commit(step)
}

export const currentState = (): TreeState => session!.state

export const setMe = (meId: PersonId): void => {
  saveDevice({ meId })
  // Kept in the account's vault, so a phone that brings the family back knows who is who.
  if (device.shared && device.treeId) {
    const treeId = device.treeId
    void import('../sharing/server-vault')
      .then((vault) => vault.recordHead(treeId, undefined, meId))
      .catch((error: unknown) => console.warn(error))
  }
}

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
