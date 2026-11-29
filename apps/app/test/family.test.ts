import { addPerson, createPerson, emptyTree, personName, type TreeState } from '@tawi/domain'
import { FIXTURE_ACCOUNT, FIXTURE_INSTANT, polygamousFamily } from '@tawi/domain/fixtures'
import { createTreeDoc, encodeDoc, openDoc, readTree } from '@tawi/sync'
import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { TawiDb } from '../src/data/db'
import { draftOf, editsOf, newPerson } from '../src/data/person-draft'
import { createTreeRepo } from '../src/data/tree-repo'
import { createTreeSession } from '../src/data/tree-session'
import { plaintextVault } from '../src/data/vault'

const stamp = { createdBy: FIXTURE_ACCOUNT, createdAt: FIXTURE_INSTANT }
const named = (given: string) => createPerson({ names: [personName({ given })], ...stamp })
const names = (state: TreeState) =>
  Object.values(state.persons)
    .filter((p) => !p.removed)
    .map((p) => Object.values(p.names)[0]!.parts[0]!.value)
    .sort()

const open = (state: TreeState) =>
  createTreeSession(
    createTreeDoc(state),
    () => {},
    () => ({ by: FIXTURE_ACCOUNT, at: FIXTURE_INSTANT }),
  )
const session = () => open(emptyTree('Family'))

test('undo takes back its own change and keeps the later ones', () => {
  const tree = session()
  const first = tree.commit((s) => addPerson(s, named('Akoth')))
  tree.commit((s) => addPerson(s, named('Anyango')))
  expect(names(tree.state)).toEqual(['Akoth', 'Anyango'])
  if (first.ok) first.undo()
  expect(names(tree.state)).toEqual(['Anyango'])
  // Marked removed rather than deleted, so a link made elsewhere does not dangle.
  expect(Object.keys(tree.state.persons)).toHaveLength(2)
})

test('a refused change writes nothing', () => {
  const tree = session()
  const person = named('Akoth')
  tree.commit((s) => addPerson(s, person))
  expect(tree.commit((s) => addPerson(s, person))).toMatchObject({ ok: false })
  expect(names(tree.state)).toEqual(['Akoth'])
})

test('the tree is stored through the vault and reopens', async () => {
  const repo = createTreeRepo(new TawiDb('repo'), plaintextVault)
  const doc = createTreeDoc(polygamousFamily().state)
  const treeId = 'tree' as Parameters<typeof repo.saveTree>[0]
  await repo.saveTree(treeId, doc)
  // A second copy of the app saves an older document: nothing added since is lost.
  const stale = openDoc(encodeDoc(doc))
  const before = readTree(doc).state
  const live = createTreeSession(
    doc,
    () => {},
    () => ({ by: FIXTURE_ACCOUNT, at: FIXTURE_INSTANT }),
  )
  live.commit((s) => addPerson(s, named('Zawadi')))
  await repo.saveTree(treeId, doc)
  await repo.saveTree(treeId, stale)
  const reopened = readTree((await repo.loadTree(treeId))!).state
  expect(Object.keys(reopened.persons)).toHaveLength(Object.keys(before.persons).length + 1)
})

test('the edit form writes only what was changed', () => {
  const { state, people } = polygamousFamily()
  const id = people['ochieng']!
  const unchanged = editsOf(state, id, draftOf(state, id))
  expect(unchanged).toEqual({ ok: true, steps: [] })
  const tree = open(state)
  const draft = draftOf(tree.state, id)
  const edit = editsOf(tree.state, id, {
    ...draft,
    birth: { ...draft.birth, year: '1918', about: false },
  })
  if (!edit.ok) throw new Error('refused')
  expect(edit.steps).toHaveLength(1)
  for (const step of edit.steps) tree.commit(step)
  expect(draftOf(tree.state, id)).toMatchObject({ birth: { year: '1918', about: false } })
  expect(draftOf(tree.state, id).clan).toBe('Kakello')
})

test('a new person needs a first name', () => {
  expect(newPerson(draftOf(undefined), stamp)).toMatchObject({
    ok: false,
    errors: { name: 'Type a first name.' },
  })
})
