import fc from 'fast-check'
import { Schema } from 'effect'
import { describe, expect, test } from 'vitest'
import { decodeTree, InboxItem, PersonalVault, TreeState } from '../src/index'
import { handBuiltFamilies, syntheticTree } from '../src/fixtures'
import { arbTreeState } from '../src/testing'

describe('schema decoding', () => {
  test('every fixture decodes to itself', () => {
    for (const make of Object.values(handBuiltFamilies)) {
      const { state } = make()
      expect(decodeTree(state)).toEqual({ state, problems: [] })
      expect(Schema.is(TreeState)(state)).toBe(true)
    }
  })

  test('property: random trees decode to themselves', () => {
    fc.assert(
      fc.property(arbTreeState, (state) => {
        expect(decodeTree(structuredClone(state))).toEqual({ state, problems: [] })
      }),
      { numRuns: 200 },
    )
  })

  test('one bad record is reported and left out; the rest still decode', () => {
    const { state } = handBuiltFamilies.polygamous()
    const [firstId, first] = Object.entries(state.persons)[0] ?? []
    if (!firstId || !first) throw new Error('empty fixture')
    const broken = {
      ...state,
      persons: { ...state.persons, [firstId]: { ...first, sex: 'other' } },
    }
    const { state: decoded, problems } = decodeTree(broken)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatchObject({ collection: 'persons', key: firstId })
    expect(Object.keys(decoded.persons)).toHaveLength(Object.keys(state.persons).length - 1)
  })

  test('a record stored under the wrong key is reported', () => {
    const { state } = handBuiltFamilies.adoption()
    const [, union] = Object.entries(state.unions)[0] ?? []
    const { problems } = decodeTree({ ...state, unions: { '00000000000000000000000000': union } })
    expect(problems.map((p) => p.collection)).toEqual(['unions'])
  })

  test('garbage input gives an empty tree with problems, never a throw', () => {
    const { state, problems } = decodeTree({ meta: 3, persons: [] })
    expect(Object.keys(state.persons)).toEqual([])
    expect(problems.map((p) => p.collection)).toEqual(['meta', 'persons'])
    expect(decodeTree(null).problems).toHaveLength(1)
  })

  test('the 5,000-person tree decodes', () => {
    const { state } = syntheticTree()
    expect(decodeTree(state).problems).toEqual([])
  })

  test('inbox items and the vault have schemas', () => {
    expect(
      Schema.is(InboxItem)({
        type: 'withdraw',
        suggestionId: '00000000000000000000000001',
        by: '00000000000000000000000002',
        at: 'x',
      }),
    ).toBe(true)
    expect(Schema.is(InboxItem)({ type: 'review' })).toBe(false)
    expect(Schema.is(PersonalVault)({ proposals: {}, notSame: {}, savedQueries: [] })).toBe(true)
  })
})
