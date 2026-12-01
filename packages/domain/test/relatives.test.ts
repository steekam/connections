import { Result } from 'effect'
import { describe, expect, test } from 'vitest'
import {
  activeUnions,
  addChildOf,
  addParentOf,
  addPartnership,
  addPerson,
  addSiblingOf,
  householdsOf,
  indexTree,
  moveUnion,
  parentsOf,
  siblingsOf,
  validateTree,
  type TreeState,
} from '../src/index'
import { at, by, ids, person, tree, unwrap } from './helpers'

const stamp = { createdBy: by, createdAt: at }
const husband = person('Ochieng', { sex: 'male' })
const wives = ['Akoth', 'Anyango', 'Awino'].map((name) => person(name, { sex: 'female' }))
const union = () => ({ id: ids.next('union'), kind: 'marriage-customary' as const })

const married = (...order: number[]): TreeState => {
  let state = unwrap(addPerson(tree(), husband))
  for (const i of order) state = unwrap(addPartnership(state, husband.id, wives[i]!, union()))
  return state
}

const ranked = (state: TreeState) =>
  activeUnions(state, husband.id).map((u) => `${state.persons[u.partnerB]!.id}:${u.rankForA}`)

const expected = (...order: number[]) => order.map((i, n) => `${wives[i]!.id}:${n + 1}`)

describe('partnerships', () => {
  test('several partners are numbered in the order they are added', () => {
    expect(ranked(married(0, 1, 2))).toEqual(expected(0, 1, 2))
  })

  test('adding at an earlier place moves the later ones down', () => {
    const state = unwrap(addPartnership(married(0, 2), husband.id, wives[1]!, union(), 2))
    expect(ranked(state)).toEqual(expected(0, 1, 2))
  })

  test('a partnership can be moved', () => {
    const state = married(0, 1, 2)
    const third = activeUnions(state, husband.id)[2]!
    expect(ranked(unwrap(moveUnion(state, third.id, husband.id, 1)))).toEqual(expected(2, 0, 1))
  })
})

describe('children, parents, brothers and sisters', () => {
  test('children group under their mother', () => {
    let state = married(0, 1)
    const first = person('Otieno')
    const second = person('Omondi')
    state = unwrap(
      addChildOf(
        state,
        husband.id,
        { child: first, otherParentId: wives[0]!.id, type: 'biological' },
        ids,
      ),
    )
    state = unwrap(
      addChildOf(
        state,
        husband.id,
        { child: second, otherParentId: wives[1]!.id, type: 'biological' },
        ids,
      ),
    )
    const households = householdsOf(indexTree(state), husband.id)
    expect(households.map((h) => [h.otherParent?.id, h.children.map((c) => c.child.id)])).toEqual([
      [wives[0]!.id, [first.id]],
      [wives[1]!.id, [second.id]],
    ])
    expect(households.every((h) => h.unionId !== undefined)).toBe(true)
  })

  test('a step-child is the other parent’s own child', () => {
    const child = person('Zawadi')
    const state = unwrap(
      addChildOf(married(0), husband.id, { child, otherParentId: wives[0]!.id, type: 'step' }, ids),
    )
    const types = parentsOf(indexTree(state), child.id).map((p) => p.link.type)
    expect(types).toEqual(['step', 'biological'])
  })

  test('a second parent married to the first joins their partnership', () => {
    const child = person('Brian')
    const mother = person('Adhiambo', { sex: 'female' })
    const father = person('Odhiambo', { sex: 'male' })
    let state = unwrap(addPerson(tree(), child))
    state = unwrap(addParentOf(state, child.id, { parent: mother, type: 'biological' }, ids))
    state = unwrap(
      addParentOf(
        state,
        child.id,
        { parent: father, type: 'biological', coupleWith: mother.id },
        ids,
      ),
    )
    const links = parentsOf(indexTree(state), child.id).map((p) => p.link.unionId)
    expect(links[0]).toBeDefined()
    expect(links[1]).toBe(links[0])
    expect(validateTree(state, { asOf: new Date(at) })).toEqual([])
  })

  test('a third birth parent is refused and nothing changes', () => {
    const child = person('Brian')
    let state = unwrap(addPerson(tree(), child))
    for (const name of ['A', 'B']) {
      state = unwrap(
        addParentOf(state, child.id, { parent: person(name), type: 'biological' }, ids),
      )
    }
    const third = addParentOf(state, child.id, { parent: person('C'), type: 'biological' }, ids)
    expect(Result.isFailure(third) ? third.failure.map((v) => v.code) : []).toEqual([
      'too-many-biological-parents',
    ])
  })

  test('siblings with no known parent share one unnamed parent', () => {
    const one = person('Wanjiru')
    const two = person('Nyokabi')
    const state = unwrap(addSiblingOf(unwrap(addPerson(tree(), one)), one.id, two, [], stamp, ids))
    const index = indexTree(state)
    expect(parentsOf(index, two.id)[0]!.parent.isPlaceholder).toBe(true)
    expect(siblingsOf(index, one.id).map((s) => s.sibling.id)).toEqual([two.id])
  })

  test('a sibling takes the chosen parents and their link types', () => {
    const one = person('Otieno')
    const two = person('Atieno')
    let state = married(0)
    state = unwrap(
      addChildOf(
        state,
        husband.id,
        { child: one, otherParentId: wives[0]!.id, type: 'adopted' },
        ids,
      ),
    )
    state = unwrap(addSiblingOf(state, one.id, two, [husband.id, wives[0]!.id], stamp, ids))
    const parents = parentsOf(indexTree(state), two.id)
    expect(parents.map((p) => p.link.type)).toEqual(['adopted', 'adopted'])
    expect(parents.every((p) => p.link.unionId !== undefined)).toBe(true)
  })
})
