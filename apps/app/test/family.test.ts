import {
  addPerson,
  createPerson,
  emptyTree,
  personName,
  removeRecord,
  type TreeState,
} from '@tawi/domain'
import { FIXTURE_ACCOUNT, FIXTURE_INSTANT, polygamousFamily } from '@tawi/domain/fixtures'
import {
  createTreeDocs,
  encodeDoc,
  onLocalUpdate,
  openTreeDocs,
  readTree,
  type TreeDocs,
} from '@tawi/sync'
import { Result } from 'effect'
import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { TawiDb } from '../src/data/db'
import { draftOf, editsOf, newPerson } from '../src/data/person-draft'
import { createTreeRepo, type DocUpdate } from '../src/data/tree-repo'
import { createTreeSession } from '../src/data/tree-session'
import type { Vault } from '../src/data/vault'
import { recentlyRemoved } from '../src/data/recently-removed'

const plain = async (_store: string, _id: string, bytes: Uint8Array) => bytes
const plaintextVault: Vault = { seal: plain, open: plain }

const stamp = { createdBy: FIXTURE_ACCOUNT, createdAt: FIXTURE_INSTANT }
const named = (given: string) => createPerson({ names: [personName({ given })], ...stamp })
const names = (state: TreeState) =>
  Object.values(state.persons)
    .filter((p) => !p.removed)
    .map((p) => Object.values(p.names)[0]!.parts[0]!.value)
    .sort()

const open = (state: TreeState) =>
  createTreeSession(
    createTreeDocs(state),
    () => {},
    () => ({ by: FIXTURE_ACCOUNT, at: FIXTURE_INSTANT }),
  )
const session = () => open(emptyTree('Family'))

test('undo takes back its own change and keeps the later ones', () => {
  const tree = session()
  const first = tree.commit((s) => addPerson(s, named('Akoth')))
  tree.commit((s) => addPerson(s, named('Anyango')))
  expect(names(tree.state)).toEqual(['Akoth', 'Anyango'])
  if (Result.isSuccess(first)) first.success.undo()
  expect(names(tree.state)).toEqual(['Anyango'])
  // Marked removed rather than deleted, so a link made elsewhere does not dangle.
  expect(Object.keys(tree.state.persons)).toHaveLength(2)
})

test('an undone add is not listed in Recently removed, a removal is', () => {
  const tree = session()
  const kept = named('Akoth')
  tree.commit((s) => addPerson(s, kept))
  const added = tree.commit((s) => addPerson(s, named('Anyango')))
  if (Result.isSuccess(added)) added.success.undo()
  expect(recentlyRemoved(tree.state, new Date(FIXTURE_INSTANT))).toEqual([])
  tree.commit((s) =>
    removeRecord(s, 'person', kept.id, { by: FIXTURE_ACCOUNT, at: FIXTURE_INSTANT }),
  )
  expect(recentlyRemoved(tree.state, new Date(FIXTURE_INSTANT)).map((g) => g.title)).toEqual([
    'Akoth',
  ])
})

test('a refused change writes nothing', () => {
  const tree = session()
  const person = named('Akoth')
  tree.commit((s) => addPerson(s, person))
  expect(tree.commit((s) => addPerson(s, person))).toMatchObject({ _tag: 'Failure' })
  expect(names(tree.state)).toEqual(['Akoth'])
})

test('reading the tree again says whether anything changed', () => {
  const docs = createTreeDocs(emptyTree('Family'))
  const tree = createTreeSession(
    docs,
    () => {},
    () => ({ by: FIXTURE_ACCOUNT, at: FIXTURE_INSTANT }),
  )
  const state = tree.state
  expect(tree.reload()).toBe(false)
  expect(tree.state).toBe(state)
  // Another device's change arrives in the documents, not through this session.
  const elsewhere = createTreeSession(
    docs,
    () => {},
    () => ({ by: FIXTURE_ACCOUNT, at: FIXTURE_INSTANT }),
  )
  elsewhere.commit((s) => addPerson(s, named('Akoth')))
  expect(tree.reload()).toBe(true)
  expect(names(tree.state)).toEqual(['Akoth'])
})

const whole = (docs: TreeDocs): DocUpdate[] => [
  { name: 'main', update: encodeDoc(docs.main) },
  { name: 'details', update: encodeDoc(docs.details!) },
]

/** A tab: commits to its own copy and keeps the updates each commit made. */
const tab = (docs: TreeDocs) => {
  const updates: DocUpdate[] = []
  onLocalUpdate(docs, (name, update) => updates.push({ name, update }))
  const tree = createTreeSession(
    docs,
    () => {},
    () => ({ by: FIXTURE_ACCOUNT, at: FIXTURE_INSTANT }),
  )
  return { tree, updates }
}

test('each change is stored as a small update, and the tree reopens', async () => {
  const db = new TawiDb('repo')
  const repo = createTreeRepo(db, plaintextVault)
  const docs = createTreeDocs(polygamousFamily().state)
  const treeId = 'tree' as Parameters<typeof repo.loadTree>[0]
  await repo.saveUpdates(treeId, whole(docs))
  const before = readTree(docs).state
  // A second copy of the app, opened before either changes anything.
  const first = tab(docs)
  const second = tab(openTreeDocs({ main: [encodeDoc(docs.main)], details: [] }))
  first.tree.commit((s) => addPerson(s, named('Zawadi')))
  second.tree.commit((s) => addPerson(s, named('Baraka')))
  expect(Math.max(...first.updates.map((u) => u.update.length))).toBeLessThan(500)
  await repo.saveUpdates(treeId, first.updates)
  await repo.saveUpdates(treeId, second.updates)
  const reopened = readTree((await repo.loadTree(treeId))!).state
  expect(Object.keys(reopened.persons)).toHaveLength(Object.keys(before.persons).length + 2)
})

test('many updates are folded into one stored state', async () => {
  const db = new TawiDb('compact')
  const repo = createTreeRepo(db, plaintextVault)
  const docs = createTreeDocs(emptyTree('Family'))
  const treeId = 'tree' as Parameters<typeof repo.loadTree>[0]
  const { tree, updates } = tab(docs)
  await repo.saveUpdates(treeId, whole(docs))
  for (let i = 0; i < 120; i++) tree.commit((s) => addPerson(s, named(`Akoth ${i}`)))
  await repo.saveUpdates(treeId, updates)
  await repo.loadTree(treeId)
  expect(await db.updates.where('docId').equals(treeId).count()).toBe(0)
  expect(names(readTree((await repo.loadTree(treeId))!).state)).toHaveLength(120)
})

test('the edit form writes only what was changed', () => {
  const { state, people } = polygamousFamily()
  const id = people['ochieng']!
  const unchanged = editsOf(state, id, draftOf(state, id))
  expect(unchanged).toEqual(Result.succeed({ steps: [] }))
  const tree = open(state)
  const draft = draftOf(tree.state, id)
  const edit = editsOf(tree.state, id, {
    ...draft,
    birth: { ...draft.birth, year: '1918', about: false },
  })
  if (Result.isFailure(edit)) throw new Error('refused')
  expect(edit.success.steps).toHaveLength(1)
  for (const step of edit.success.steps) tree.commit(step)
  expect(draftOf(tree.state, id)).toMatchObject({ birth: { year: '1918', about: false } })
  expect(draftOf(tree.state, id).clan).toBe('Kakello')
})

test('a new person needs a first name', () => {
  expect(newPerson(draftOf(undefined), stamp)).toMatchObject({
    _tag: 'Failure',
    failure: { name: 'Type a first name.' },
  })
})
