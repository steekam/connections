import {
  addParentLink,
  addPerson,
  editPerson,
  editUnion,
  emptyTree,
  exactDate,
  parentLink,
  personName,
  removeRecord,
  SCHEMA_VERSION,
  seededIds,
  validateTree,
  type TreeState,
} from '@tawi/domain'
import {
  FIXTURE_AS_OF,
  handBuiltFamilies,
  syntheticTree,
  type Fixture,
} from '@tawi/domain/fixtures'
import { arbPerson, arbTreeState } from '@tawi/domain/testing'
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import * as Y from 'yjs'
import { createTreeDoc, noteBody, readTree, schemaVersionOf, writeTreeChange } from '../src/index'

const ids = seededIds(4242)

/** A second device: same history, its own client id. */
const replica = (doc: Y.Doc): Y.Doc => {
  const copy = new Y.Doc()
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc))
  return copy
}

const exchange = (a: Y.Doc, b: Y.Doc): void => {
  const fromA = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b))
  const fromB = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a))
  Y.applyUpdate(b, fromA)
  Y.applyUpdate(a, fromB)
}

const stateOf = (doc: Y.Doc): TreeState => {
  const { state, problems } = readTree(doc)
  expect(problems).toEqual([])
  return state
}

const unwrap = <T, E>(result: { ok: true; value: T } | { ok: false; error: E }): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.value
}

const must = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('missing')
  return value
}

const person = (f: Fixture, label: string) => must(f.state.persons[must(f.people[label])])

/** Replaces some people with new content under the same ids, and drops others. */
const mutated = (state: TreeState) =>
  fc
    .array(fc.tuple(fc.nat(), fc.option(arbPerson, { nil: undefined })), { maxLength: 6 })
    .map((steps): TreeState => {
      const persons = { ...state.persons }
      for (const [nth, replacement] of steps) {
        const keys = Object.values(persons).map((p) => p.id)
        const id = keys[nth % Math.max(keys.length, 1)]
        if (!id) continue
        if (replacement) persons[id] = { ...replacement, id }
        else delete persons[id]
      }
      return { ...state, persons }
    })

describe('round trips', () => {
  test.each(Object.entries(handBuiltFamilies))('%s survives the document', (_, make) => {
    const { state } = make()
    expect(stateOf(replica(createTreeDoc(state)))).toEqual(state)
  })

  test('property: any tree survives an update to another device', () => {
    fc.assert(
      fc.property(arbTreeState, (state) => {
        expect(stateOf(replica(createTreeDoc(state)))).toEqual(state)
      }),
      { numRuns: 200 },
    )
  })

  test('property: writing a change between unrelated trees gives the new tree', () => {
    fc.assert(
      fc.property(arbTreeState, arbTreeState, (before, next) => {
        const doc = createTreeDoc(before)
        unwrap(writeTreeChange(doc, before, next))
        expect(stateOf(replica(doc))).toEqual(next)
      }),
      { numRuns: 100 },
    )
  })

  test('property: editing and removing the same records gives the new tree', () => {
    fc.assert(
      fc.property(
        arbTreeState.chain((s) => fc.tuple(fc.constant(s), mutated(s))),
        ([before, next]) => {
          const doc = createTreeDoc(before)
          unwrap(writeTreeChange(doc, before, next))
          expect(stateOf(replica(doc))).toEqual(next)
        },
      ),
      { numRuns: 200 },
    )
  })

  test('writing an unchanged tree sends nothing', () => {
    const { state } = handBuiltFamilies.polygamous()
    const doc = createTreeDoc(state)
    let updates = 0
    doc.on('update', () => updates++)
    const persons = Object.fromEntries(
      Object.entries(state.persons).map(([id, p]) => [id, { ...p, facts: { ...p.facts } }]),
    )
    unwrap(writeTreeChange(doc, state, { ...state, persons }))
    expect(updates).toBe(0)
  })

  test('the 5,000-person tree survives', () => {
    const { state } = syntheticTree()
    const doc = createTreeDoc(state)
    expect(stateOf(doc)).toEqual(state)
  })

  test('note bodies are XML fragments, one paragraph per line', () => {
    const { state } = handBuiltFamilies.polygamous()
    const id = ids.next('note')
    const note = {
      id,
      about: { kind: 'tree' as const, id: ids.next('tree') },
      author: ids.next('account'),
      createdAt: '2026-11-28T00:00:00Z',
      body: 'Born in the year of the locusts.\\n\\nTold by Njeri.',
    }
    const doc = createTreeDoc({ ...state, notes: { [id]: note } })
    expect(noteBody(doc, id)?.length).toBe(3)
    expect(stateOf(doc).notes[id]).toEqual(note)
  })
})

describe('two devices', () => {
  const family = handBuiltFamilies.polygamous()
  const base = family.state
  const akoth = person(family, 'akoth')

  const concurrently = (
    left: (s: TreeState) => TreeState,
    right: (s: TreeState) => TreeState,
  ): TreeState => {
    const a = createTreeDoc(base)
    const b = replica(a)
    unwrap(writeTreeChange(a, base, left(base)))
    unwrap(writeTreeChange(b, base, right(base)))
    exchange(a, b)
    expect(stateOf(a)).toEqual(stateOf(b))
    return stateOf(a)
  }

  test('edits to different fields and facts of one person both win', () => {
    const merged = concurrently(
      (s) => unwrap(editPerson(s, akoth.id, { gender: 'woman', facts: { totem: 'hare' } })),
      (s) =>
        unwrap(
          editPerson(s, akoth.id, {
            facts: { religion: 'Quaker' },
            names: { [ids.next('name')]: personName({ nickname: 'Nyar' }, 'nickname') },
          }),
        ),
    )
    const result = must(merged.persons[akoth.id])
    expect(result.gender).toBe('woman')
    expect(result.facts).toMatchObject({ totem: 'hare', religion: 'Quaker' })
    expect(Object.keys(result.names)).toHaveLength(Object.keys(akoth.names).length + 1)
  })

  test('citations added on both devices are both kept', () => {
    const cite = (detail: string) => (s: TreeState) =>
      unwrap(
        editPerson(s, akoth.id, {
          citations: [{ sourceId: ids.next('source'), detail, quality: 'hearsay' }],
        }),
      )
    const merged = concurrently(cite('Njeri'), cite('Otieno'))
    expect(merged.persons[akoth.id]?.citations.map((c) => c.detail).sort()).toEqual([
      'Njeri',
      'Otieno',
    ])
  })

  test('two birth parents added offline end up as three, and are reported, not dropped', () => {
    const brian = person(family, 'adhiambo').id
    const child = person(family, 'otieno').id
    const link = (parentId: typeof brian) => (s: TreeState) => {
      const without = unwrap(
        removeRecord(
          s,
          'parentLink',
          must(Object.values(s.parentLinks).find((l) => l.childId === child)).id,
          { by: akoth.createdBy, at: akoth.createdAt },
        ),
      )
      return unwrap(
        addParentLink(without, parentLink(child, parentId, { id: ids.next('parentLink') })),
      )
    }
    const merged = concurrently(link(brian), link(person(family, 'anyango').id))
    expect(validateTree(merged, { asOf: FIXTURE_AS_OF }).map((i) => i.kind)).toContain(
      'too-many-biological-parents',
    )
  })

  test('a change computed from a stale state does not revert what arrived meanwhile', () => {
    const union = must(base.unions[must(family.unions['wife2'])])
    const doc = createTreeDoc(base)
    unwrap(writeTreeChange(doc, base, unwrap(editUnion(base, union.id, { status: 'separated' }))))
    unwrap(writeTreeChange(doc, base, unwrap(editUnion(base, union.id, { end: exactDate(1990) }))))
    expect(stateOf(doc).unions[union.id]).toMatchObject({
      status: 'separated',
      end: exactDate(1990),
    })
  })

  test('people added on two devices both arrive', () => {
    const add = (given: string) => (s: TreeState) => {
      const id = ids.next('person')
      const nameId = ids.next('name')
      return unwrap(
        addPerson(s, {
          ...akoth,
          id,
          primaryNameId: nameId,
          names: { [nameId]: personName({ given }) },
        }),
      )
    }
    const merged = concurrently(add('Left'), add('Right'))
    expect(Object.keys(merged.persons)).toHaveLength(Object.keys(base.persons).length + 2)
  })
})

describe('forward compatibility', () => {
  test('fields from a newer app survive an edit by this one', () => {
    const family = handBuiltFamilies.polygamous()
    const union = must(family.state.unions[must(family.unions['wife1'])])
    const doc = createTreeDoc(family.state)
    doc.getMap('unions').set(union.id, { ...union, bridewealth: 'six cattle' })
    const before = stateOf(doc)
    unwrap(writeTreeChange(doc, before, unwrap(editUnion(before, union.id, { kind: 'unknown' }))))
    expect(doc.getMap('unions').get(union.id)).toMatchObject({
      bridewealth: 'six cattle',
      kind: 'unknown',
    })
  })

  test('a bad record is reported and stays in the document', () => {
    const doc = createTreeDoc(emptyTree('T'))
    doc.getMap('unions').set('nonsense', { partnerA: 1 })
    expect(readTree(doc).problems.map((p) => p.collection)).toEqual(['unions'])
    expect(doc.getMap('unions').has('nonsense')).toBe(true)
  })

  test('a newer schema version makes the document read-only', () => {
    const { state } = handBuiltFamilies.adoption()
    const doc = createTreeDoc(state)
    expect(schemaVersionOf(doc)).toBe(SCHEMA_VERSION)
    doc.getMap('meta').set('schemaVersion', SCHEMA_VERSION + 1)
    expect(writeTreeChange(doc, state, { ...state, persons: {} })).toEqual({
      ok: false,
      error: { code: 'newer-schema', version: SCHEMA_VERSION + 1 },
    })
    expect(Object.keys(readTree(doc).state.persons).length).toBeGreaterThan(0)
  })
})
