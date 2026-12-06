/**
 * The families this phone can read besides the open one, the user's private same-person records,
 * and the merged graph and possible matches built from them. All of it is computed on this phone.
 */
import type { RefKeys } from '@tawi/crypto'
import {
  emptyVault,
  indexTree,
  pairKey,
  type LinkRecord,
  type MergedGraph,
  type PersonalVault,
  type PersonRef,
  type SameAsLink,
  type TreeId,
} from '@tawi/domain'
import type { MatchCandidate } from '@tawi/search'
import { createMemo, createSignal, NotReadyError } from 'solid-js'
import { deviceRecord, family, familyVault, db, updateDevice } from '../state/family'
import { createCrossStorage, type FamilySnapshot } from './storage'

const [vaultDoc, setVaultDoc] = createSignal<PersonalVault>(emptyVault())
const [snapshots, setSnapshots] = createSignal<Record<string, FamilySnapshot>>({})
const [openKeys, setOpenKeys] = createSignal<RefKeys | undefined>()
const [ready, setReady] = createSignal(false)
/** Links other families' inboxes told us about: a decline we read, say. */
const [extraLinks, setExtraLinks] = createSignal<LinkRecord[]>([])
export { ready, snapshots, vaultDoc, extraLinks }

let loading: Promise<void> | undefined

/** The crypto and matching code is large, so it loads only once another family exists. */
type Heavy = typeof import('./heavy')
const [linking, setLinking] = createSignal<Heavy | undefined>()
const heavy = () => import('./heavy')

const storage = () => createCrossStorage(db, familyVault())

/** Loads the vault document and the other families' snapshots, once per unlock. */
export const startCross = (): Promise<void> =>
  (loading ??= (async () => {
    const store = storage()
    setVaultDoc(await store.loadVault())
    const found: Record<string, FamilySnapshot> = {}
    for (const held of deviceRecord()?.others ?? []) {
      const snapshot = await store.loadSnapshot(held.treeId)
      if (snapshot) found[held.treeId] = snapshot
    }
    setSnapshots(found)
    if (found && Object.keys(found).length > 0) await loadHeavy()
    setReady(true)
  })())

const loadHeavy = async (): Promise<void> => {
  setLinking(await heavy())
}

export const changeVault = async (next: (vault: PersonalVault) => PersonalVault): Promise<void> => {
  const updated = next(vaultDoc())
  setVaultDoc(updated)
  await storage().saveVault(updated)
}

export const refKeysOfOpen = openKeys
export const setOpenRefKeys = setOpenKeys

export const saveSnapshot = async (snapshot: FamilySnapshot): Promise<void> => {
  await storage().saveSnapshot(snapshot)
  setSnapshots((all) => ({ ...all, [snapshot.treeId]: snapshot }))
  const others = deviceRecord()?.others ?? []
  if (
    snapshot.treeId !== deviceRecord()?.treeId &&
    !others.some((o) => o.treeId === snapshot.treeId)
  ) {
    updateDevice({
      others: [
        ...others,
        { treeId: snapshot.treeId, title: snapshot.title, shared: snapshot.shared },
      ],
    })
  }
}

export const loadSnapshotOf = (treeId: string) => storage().loadSnapshot(treeId)

export const openTreeId = (): TreeId | undefined => deviceRecord()?.treeId

const refKeysOf = (snapshot: FamilySnapshot): RefKeys => new Map(snapshot.refKeys)

/** Every family whose people can be linked: the open one first, then the others. */
export const readableTrees = createMemo(() => {
  const open = family()
  const treeId = openTreeId()
  if (!open || !treeId) return []
  return [
    { treeId, title: open.state.meta.title, state: open.state },
    ...Object.values(snapshots())
      .filter((s) => s.treeId !== treeId)
      .map((s) => ({ treeId: s.treeId, title: s.title, state: s.state })),
  ]
})

const keysOf = (treeId: string): RefKeys | undefined => {
  if (treeId === openTreeId()) return openKeys()
  const snapshot = snapshots()[treeId]
  return snapshot ? refKeysOf(snapshot) : undefined
}

/** The person a link points to, when this phone can read the other tree. */
const unseal = (link: SameAsLink, treeId: TreeId): PersonRef | undefined => {
  const openRemoteRef = linking()?.openRemoteRef
  if (!openRemoteRef) return undefined
  for (const other of readableTrees()) {
    if (other.treeId === treeId) continue
    const keys = keysOf(other.treeId)
    if (!keys) continue
    const ref = openRemoteRef(keys, link.remote, treeId)
    if (ref && ref.treeId === other.treeId) {
      return { treeId: other.treeId, personId: ref.personId as PersonRef['personId'] }
    }
  }
  return undefined
}

export const allLinks = createMemo(
  (): LinkRecord[] =>
    linking()?.collectLinks({
      vault: vaultDoc(),
      trees: readableTrees(),
      unseal,
      extra: extraLinks(),
    }) ?? [],
)

export const setLinkEvidence = setExtraLinks

export const hasOtherFamilies = (): boolean => readableTrees().length > 1

/** All readable families as one graph, or undefined when the phone holds only one. */
export const merged = createMemo((): MergedGraph | undefined =>
  hasOtherFamilies() ? linking()?.buildMergedGraph(readableTrees(), allLinks()) : undefined,
)

/** The merged graph in the shape the finder expects of a family. */
export const mergedFamily = createMemo(() => {
  const open = family()
  const graph = merged()
  return open && graph ? { ...open, state: graph.state, index: indexTree(graph.state) } : undefined
})

const [matchList, setMatchList] = createSignal<MatchCandidate[]>([])
export { matchList }

let matchTimer: ReturnType<typeof setTimeout> | undefined

/** Looks for possible matches between the open family and the others, away from the click. */
export const searchMatches = (): void => {
  clearTimeout(matchTimer)
  matchTimer = setTimeout(async () => {
    try {
      const trees = readableTrees()
      const open = openTreeId()
      if (trees.length < 2 || !open) return setMatchList([])
      if (!linking()) await loadHeavy()
      const findMatches = linking()!.findMatches
      const vault = vaultDoc()
      const links = allLinks().map((l) => [l.a, l.b] as const)
      const found = findMatches({
        trees,
        notSame: new Set(Object.keys(vault.notSame)),
        links,
        limit: 100,
      })
      setMatchList(found.filter((m) => m.a.treeId === open || m.b.treeId === open))
    } catch (error) {
      // A screen change can still be settling, and a value it holds cannot be read yet. Look again.
      if (error instanceof NotReadyError) return searchMatches()
      throw error
    }
  }, 50)
}

export const isNotSame = (a: PersonRef, b: PersonRef): boolean =>
  pairKey(a, b) in vaultDoc().notSame
