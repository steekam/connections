import {
  addPerson,
  createPerson,
  emptyTree,
  newId,
  personName,
  removePortrait,
  setPortrait,
  type PersonId,
  type TreeState,
} from '@tawi/domain'
import { FIXTURE_ACCOUNT, FIXTURE_INSTANT } from '@tawi/domain/fixtures'
import {
  createTreeDocs,
  encodeDoc,
  mergeIntoDoc,
  openTreeDocs,
  readTree,
  type TreeDocs,
} from '@tawi/sync'
import { Result } from 'effect'
import { expect, test } from 'vitest'
import { addMissing } from '../src/data/restore-merge'
import { createTreeSession } from '../src/data/tree-session'
import { filesInUse, marksFor, seesWholeTree } from '../src/photos/unused'

const ok = <T>(result: Result.Result<T, unknown>): T => {
  if (Result.isFailure(result)) throw new Error('refused')
  return result.success
}

const photo = (files: string) => ({
  id: newId('media'),
  blobId: files,
  blobKey: new Uint8Array([1]),
  blobHash: new Uint8Array([2]),
  mime: 'image/jpeg',
  byteLength: 1,
  people: {},
  thumbnail: {
    blobId: `${files}-small`,
    blobKey: new Uint8Array([1]),
    blobHash: new Uint8Array([2]),
    width: 160,
    height: 160,
  },
})

const familyWithPhoto = (): { state: TreeState; mama: PersonId } => {
  const person = createPerson({
    names: [personName({ given: 'Mama' })],
    createdBy: FIXTURE_ACCOUNT,
    createdAt: FIXTURE_INSTANT,
  })
  const state = ok(addPerson(emptyTree('Family'), person))
  return { state: ok(setPortrait(state, person.id, photo('old'))), mama: person.id }
}

const copy = (docs: TreeDocs): TreeDocs =>
  openTreeDocs({ main: [encodeDoc(docs.main)], details: [encodeDoc(docs.details!)] })

const phone = (docs: TreeDocs) =>
  createTreeSession(
    docs,
    () => {},
    () => ({ by: FIXTURE_ACCOUNT, at: FIXTURE_INSTANT }),
  )

const replica = (docs: TreeDocs, warnings = 0) => ({
  docs,
  warnings: () => Array.from({ length: warnings }, () => ({}) as never),
  quarantine: () => [],
})

const files = (unused: boolean) => [
  { id: 'old', unused },
  { id: 'old-small', unused },
]

const marks = (docs: TreeDocs, unused: boolean) =>
  marksFor(files(unused), filesInUse(readTree(docs).state), seesWholeTree(replica(docs)))

test('both files of a replaced photo are unused, and those of a failed upload', () => {
  const { state, mama } = familyWithPhoto()
  const docs = createTreeDocs(ok(setPortrait(state, mama, photo('new'))))
  const inUse = filesInUse(readTree(docs).state)
  const onServer = ['old', 'old-small', 'new', 'new-small', 'failed']
  expect(
    marksFor(
      onServer.map((id) => ({ id, unused: false })),
      inUse,
      seesWholeTree(replica(docs)),
    ),
  ).toEqual({ unused: ['old', 'old-small', 'failed'], inUse: [] })
})

test('a photo an offline phone puts back with Undo is kept, once its change arrives', () => {
  const { state, mama } = familyWithPhoto()
  const docs = createTreeDocs(state)
  const offline = phone(docs)
  const { undo } = ok(offline.commit((s) => removePortrait(s, mama)))
  const relative = copy(docs)
  expect(marks(relative, false)).toEqual({ unused: ['old', 'old-small'], inUse: [] })

  undo()
  for (const name of ['main', 'details'] as const) {
    mergeIntoDoc(relative[name]!, encodeDoc(docs[name]!))
  }
  expect(marks(relative, true)).toEqual({ unused: [], inUse: ['old', 'old-small'] })
})

test('a backup that brings a person back keeps their photo, but a photo taken off stays off', () => {
  const { state: backup, mama } = familyWithPhoto()
  const lost = addMissing(emptyTree('Family'), backup)
  expect(marks(createTreeDocs(lost), true).inUse).toEqual(['old', 'old-small'])

  const restored = addMissing(ok(removePortrait(backup, mama)), backup)
  expect(restored.persons[mama]!.mediaRefs).toEqual({})
  expect(marks(createTreeDocs(restored), false).unused).toEqual(['old', 'old-small'])
})

test('the photo of someone removed is kept: they can be brought back', () => {
  const { state, mama } = familyWithPhoto()
  const removed = { by: FIXTURE_ACCOUNT, at: FIXTURE_INSTANT }
  const docs = createTreeDocs({
    ...state,
    persons: { [mama]: { ...state.persons[mama]!, removed } },
  })
  expect(marks(docs, false).unused).toEqual([])
})

test('a phone that cannot read everything calls nothing unused, but still rescues', () => {
  const { state } = familyWithPhoto()
  const docs = createTreeDocs(state)
  expect(seesWholeTree(replica(docs))).toBe(true)
  expect(seesWholeTree(replica({ main: docs.main }))).toBe(false)
  expect(seesWholeTree(replica(docs, 1))).toBe(false)

  const unreadable = copy(docs)
  unreadable.main.getMap('a').set('from-a-newer-app', { b: 5 })
  expect(seesWholeTree(replica(unreadable))).toBe(false)

  const newer = copy(docs)
  newer.main.getMap('m').set('v', 99)
  expect(seesWholeTree(replica(newer))).toBe(false)

  const stillRead = filesInUse(readTree(newer).state)
  const listed = [{ id: 'stranger', unused: false }, ...files(true)]
  expect(marksFor(listed, stillRead, seesWholeTree(replica(newer)))).toEqual({
    unused: [],
    inUse: ['old', 'old-small'],
  })
})
