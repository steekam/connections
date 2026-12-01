import {
  addParentLink,
  addPerson,
  addUnion,
  createPerson,
  createUnion,
  editPerson,
  emptyTree,
  exactDate,
  parentLink,
  personName,
  removeRecord,
  seededIds,
  type CommandResult,
  type PersonId,
  type TreeState,
} from '@tawi/domain'
import { FIXTURE_ACCOUNT, FIXTURE_INSTANT } from '@tawi/domain/fixtures'
import { arbTreeState } from '@tawi/domain/testing'
import { Result } from 'effect'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { createSearchIndex, loadSearchIndex, type SearchIndex } from '../src'
import { bornIn, OTHER_TREE, TREE, treeOf } from './helpers'

const NAMES = ['Wanjirũ', 'Kamau', 'Ọmọlará', "Ng'ang'a", 'Otieno', 'Mary', 'wa Njoroge', 'Li']
const QUERIES = [...NAMES, 'Wanj', 'Kamao', 'Mariam', 'Otieno Kamau', '1950', 'Nyeri', 'Talai']

type Step =
  | { op: 'add'; name: number; year: number }
  | { op: 'rename'; who: number; name: number }
  | { op: 'clan'; who: number }
  | { op: 'place'; who: number; name: number }
  | { op: 'remove'; who: number }
  | { op: 'parent'; child: number; parent: number }
  | { op: 'union'; a: number; b: number }
  | { op: 'unlink'; nth: number }

const who = fc.nat(40)
const name = fc.nat(NAMES.length - 1)

const step: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.record({
      op: fc.constant('add' as const),
      name,
      year: fc.integer({ min: 1900, max: 1990 }),
    }),
  },
  fc.record({ op: fc.constant('rename' as const), who, name }),
  fc.record({ op: fc.constant('clan' as const), who }),
  fc.record({ op: fc.constant('place' as const), who, name }),
  fc.record({ op: fc.constant('remove' as const), who }),
  {
    weight: 2,
    arbitrary: fc.record({ op: fc.constant('parent' as const), child: who, parent: who }),
  },
  fc.record({ op: fc.constant('union' as const), a: who, b: who }),
  fc.record({ op: fc.constant('unlink' as const), nth: fc.nat(40) }),
)

const applier = () => {
  const ids = seededIds(11)
  const stamp = { createdBy: FIXTURE_ACCOUNT, createdAt: FIXTURE_INSTANT }
  const or = (state: TreeState, result: CommandResult) =>
    Result.isSuccess(result) ? result.success : state
  return (state: TreeState, s: Step): TreeState => {
    const people = Object.keys(state.persons) as PersonId[]
    const at = (n: number) => people[n % Math.max(people.length, 1)]
    if (s.op === 'add') {
      const person = createPerson(
        {
          names: [personName({ given: NAMES[s.name]! })],
          birth: exactDate(s.year),
          ...stamp,
        },
        ids,
      )
      return or(state, addPerson(state, person))
    }
    if (s.op === 'unlink') {
      const links = Object.keys(state.parentLinks)
      const link = links[s.nth % Math.max(links.length, 1)]
      return link
        ? or(
            state,
            removeRecord(state, 'parentLink', link, { by: stamp.createdBy, at: stamp.createdAt }),
          )
        : state
    }
    if (s.op === 'parent') {
      const child = at(s.child)
      const parent = at(s.parent)
      return child && parent
        ? or(state, addParentLink(state, parentLink(child, parent, { id: ids.next('parentLink') })))
        : state
    }
    if (s.op === 'union') {
      const a = at(s.a)
      const b = at(s.b)
      return a && b
        ? or(state, addUnion(state, createUnion(a, b, { id: ids.next('union') })))
        : state
    }
    const id = at(s.who)
    if (!id) return state
    if (s.op === 'remove') {
      return or(
        state,
        removeRecord(state, 'person', id, { by: stamp.createdBy, at: stamp.createdAt }),
      )
    }
    if (s.op === 'clan') return or(state, editPerson(state, id, { facts: { clan: 'Talai' } }))
    if (s.op === 'place') return bornIn(state, id, [`Nyeri ${NAMES[s.name]}`], s.name + 100)
    const nameId = state.persons[id]?.primaryNameId
    return nameId
      ? or(
          state,
          editPerson(state, id, { names: { [nameId]: personName({ given: NAMES[s.name]! }) } }),
        )
      : state
  }
}

const rebuilt = (trees: [typeof TREE, TreeState][]): SearchIndex => {
  const index = createSearchIndex()
  for (const [id, state] of trees) index.setTree(id, state)
  return index
}

const expectSame = (actual: SearchIndex, expected: SearchIndex) => {
  expect(actual.toJSON()).toEqual(expected.toJSON())
  expect(actual.size).toBe(expected.size)
  // No term of a removed or renamed person may linger.
  expect(actual.termCount).toBe(expected.termCount)
  for (const query of QUERIES) expect(actual.search(query)).toEqual(expected.search(query))
}

describe('incremental update equals rebuild', () => {
  it('after any sequence of edits', () => {
    fc.assert(
      fc.property(fc.array(step, { maxLength: 50 }), (steps) => {
        const apply = applier()
        const index = createSearchIndex()
        let state = emptyTree('Test')
        index.setTree(TREE, state)
        for (const s of steps) {
          state = apply(state, s)
          index.setTree(TREE, state)
        }
        expectSame(index, rebuilt([[TREE, state]]))
      }),
      { numRuns: 100 },
    )
  })

  it('after saving, loading and editing further', () => {
    fc.assert(
      fc.property(
        fc.array(step, { maxLength: 25 }),
        fc.array(step, { maxLength: 25 }),
        (before, after) => {
          const apply = applier()
          const first = before.reduce(apply, emptyTree('Test'))
          const saved = JSON.stringify(rebuilt([[TREE, first]]))
          const loaded = loadSearchIndex(saved)!
          expectSame(loaded, rebuilt([[TREE, first]]))
          const second = after.reduce(apply, first)
          loaded.setTree(TREE, structuredClone(second))
          expectSame(loaded, rebuilt([[TREE, second]]))
        },
      ),
      { numRuns: 60 },
    )
  })

  it('when one tree replaces another with any shape, among other trees', () => {
    fc.assert(
      fc.property(arbTreeState, arbTreeState, arbTreeState, (other, before, after) => {
        const index = rebuilt([
          [OTHER_TREE, other],
          [TREE, before],
        ])
        index.setTree(TREE, after)
        expectSame(
          index,
          rebuilt([
            [OTHER_TREE, other],
            [TREE, after],
          ]),
        )
        index.removeTree(OTHER_TREE)
        expectSame(index, rebuilt([[TREE, after]]))
      }),
      { numRuns: 100 },
    )
  })
})

describe('changes', () => {
  const family = () => {
    const builder = treeOf({
      father: { given: 'Njoroge' },
      child: { given: 'Kamau' },
      other: { given: 'Atieno' },
    })
    const { people } = builder.build()
    builder.link(people['child']!, people['father']!)
    return builder.build()
  }

  it('counts only people whose indexed details changed', () => {
    const { state, people } = family()
    const index = createSearchIndex()
    expect(index.setTree(TREE, state)).toEqual({ added: 3, updated: 0, removed: 0 })
    expect(index.setTree(TREE, structuredClone(state))).toEqual({
      added: 0,
      updated: 0,
      removed: 0,
    })
    const nameId = state.persons[people['father']!]!.primaryNameId!
    const renamed = editPerson(state, people['father']!, {
      names: { [nameId]: personName({ given: 'Mutua' }) },
    })
    if (Result.isFailure(renamed)) throw new Error('rename refused')
    // The child is re-indexed too, because the father's name is searchable on them.
    expect(index.setTree(TREE, renamed.success)).toEqual({ added: 0, updated: 2, removed: 0 })
    expect(index.search('Kamau Mutua')[0]?.matched.map((m) => m.field)).toEqual([
      'name',
      'relative',
    ])
  })

  it('drops removed people and every trace of their names', () => {
    const { state, people } = family()
    const index = createSearchIndex()
    index.setTree(TREE, state)
    const removed = removeRecord(state, 'person', people['father']!, {
      by: FIXTURE_ACCOUNT,
      at: FIXTURE_INSTANT,
    })
    if (Result.isFailure(removed)) throw new Error('remove refused')
    expect(index.setTree(TREE, removed.success)).toEqual({ added: 0, updated: 1, removed: 1 })
    expect(index.search('Njoroge')).toEqual([])
    expect(JSON.stringify(index)).not.toContain('njoroge')
    expect(index.size).toBe(2)
  })

  it('leaves nothing behind when a tree is removed', () => {
    const index = createSearchIndex()
    index.setTree(TREE, family().state)
    index.removeTree(TREE)
    expect([index.size, index.termCount, index.treeIds()]).toEqual([0, 0, []])
  })
})
