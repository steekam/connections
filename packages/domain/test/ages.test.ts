import { describe, expect, test } from 'vitest'
import {
  aboutDate,
  addParentLink,
  addPerson,
  ageIssues,
  beforeDate,
  exactDate,
  newAgeIssues,
  parentLink,
  type ParentLinkType,
  type Person,
  type TreeState,
} from '../src/index'
import { ids, person, tree, unwrap } from './helpers'

const withPeople = (...people: Person[]): TreeState =>
  people.reduce((state, p) => unwrap(addPerson(state, p)), tree())

const link = (
  state: TreeState,
  child: Person,
  parent: Person,
  type: ParentLinkType = 'biological',
) =>
  unwrap(
    addParentLink(state, parentLink(child.id, parent.id, { id: ids.next('parentLink'), type })),
  )

const kinds = (state: TreeState) => ageIssues(state).map((i) => i.kind)

describe('age checks', () => {
  test('a child older than a parent, a grandparent or a great-grandparent', () => {
    const kamau = person('Kamau', { birth: exactDate(1930) })
    const mother = person('Wanjiru', { sex: 'female', birth: exactDate(1950) })
    const grandmother = person('Njeri', { sex: 'female', birth: exactDate(1990) })
    let state = withPeople(kamau, mother, grandmother)
    state = link(state, kamau, mother)
    state = link(state, mother, grandmother)
    expect(ageIssues(state).map((i) => i.message)).toEqual([
      'Kamau would be older than their mother, Wanjiru. Please check the dates or the link.',
      'Kamau would be older than their grandmother, Njeri. Please check the dates or the link.',
      'Wanjiru would be older than their mother, Njeri. Please check the dates or the link.',
    ])
  })

  test('a grandparent younger than the child, though the parent in between is fine', () => {
    const child = person('Kamau', { birth: exactDate(1980) })
    const parent = person('Mwangi', { sex: 'male' })
    const grandmother = person('Njeri', { sex: 'female', birth: exactDate(2000) })
    let state = withPeople(child, parent, grandmother)
    state = link(state, child, parent)
    state = link(state, parent, grandmother)
    expect(ageIssues(state).map((i) => i.message)).toEqual([
      'Kamau would be older than their grandmother, Njeri. Please check the dates or the link.',
    ])
  })

  test('step, adopted and foster links are walked, with the step link worded softly', () => {
    const child = person('Kamau', { birth: exactDate(1950) })
    const step = person('Otieno', { birth: exactDate(1960) })
    const foster = person('Achieng', { birth: exactDate(1970) })
    const adopter = person('Baraka', { birth: exactDate(1980) })
    const stepGrand = person('Chebet', { birth: exactDate(1990) })
    let state = withPeople(child, step, foster, adopter, stepGrand)
    state = link(state, child, step, 'step')
    state = link(state, child, foster, 'foster')
    state = link(state, child, adopter, 'adopted')
    state = link(state, step, stepGrand, 'biological')
    const messages = ageIssues(state).map((i) => i.message)
    expect(messages.some((m) => m.includes('their stepparent, Otieno'))).toBe(true)
    expect(messages.some((m) => m.includes('their foster parent, Achieng'))).toBe(true)
    expect(messages.some((m) => m.includes('their parent, Baraka'))).toBe(true)
    expect(
      messages.some((m) => m.includes('Chebet') && m.includes('step, foster or guardian')),
    ).toBe(true)
  })

  test('a parent under 12 when the child was born, but not for a step parent', () => {
    const mother = person('Wanjiru', { sex: 'female', birth: exactDate(1950) })
    const child = person('Kamau', { birth: exactDate(1960) })
    expect(kinds(link(withPeople(mother, child), child, mother))).toEqual(['parent-too-young'])
    expect(kinds(link(withPeople(mother, child), child, mother, 'step'))).toEqual([])
    const old = person('Nyambura', { sex: 'female', birth: exactDate(1948) })
    expect(kinds(link(withPeople(old, child), child, old))).toEqual([])
  })

  test('a parent who died before the child was born, with nine months for a father', () => {
    const child = person('Kamau', { birth: exactDate(1960, 6, 1) })
    const mother = person('Wanjiru', { sex: 'female', death: exactDate(1960, 5, 1) })
    expect(kinds(link(withPeople(mother, child), child, mother))).toEqual([
      'parent-died-before-birth',
    ])
    const father = person('Mwangi', { sex: 'male', death: exactDate(1960, 5, 1) })
    expect(kinds(link(withPeople(father, child), child, father))).toEqual([])
    const long = person('Kariuki', { sex: 'male', death: exactDate(1959, 1, 1) })
    expect(kinds(link(withPeople(long, child), child, long))).toEqual(['parent-died-before-birth'])
  })

  test('uncertain dates raise nothing unless the ranges cannot overlap', () => {
    const child = person('Kamau', { birth: exactDate(1950) })
    // About 1935 is 1930 to 1940: the parent may be 10 to 20 years older, so 12 is possible.
    const about = person('Wanjiru', { birth: aboutDate(1935) })
    expect(kinds(link(withPeople(about, child), child, about))).toEqual([])
    // About 1953 is 1948 to 1958: the parent may be born before the child, but never 12 years before.
    const nearby = person('Njeri', { birth: aboutDate(1953) })
    expect(kinds(link(withPeople(nearby, child), child, nearby))).toEqual(['parent-too-young'])
    const far = person('Achieng', { birth: aboutDate(1970) })
    expect(kinds(link(withPeople(far, child), child, far))).toEqual(['older-than-ancestor'])
    // Born "before 1960" may be any year before: the child is not proven older.
    const before = person('Otieno', { birth: beforeDate(1960) })
    expect(kinds(link(withPeople(before, child), child, before))).toEqual([])
  })

  test('a father with children by several wives is judged once per child and mother', () => {
    const father = person('Mwangi', { sex: 'male', birth: exactDate(1940) })
    const wives = [1, 2, 3].map((n) =>
      person(`Wife${n}`, { sex: 'female', birth: exactDate(1945 + n) }),
    )
    const children = [1, 2, 3].map((n) => person(`Child${n}`, { birth: exactDate(1970 + n) }))
    // Same years for all of them: twins by different mothers raise nothing.
    const sameYear = person('Child4', { birth: exactDate(1971) })
    let state = withPeople(father, ...wives, ...children, sameYear)
    children.forEach((child, i) => {
      state = link(state, child, father)
      state = link(state, child, wives[i]!)
    })
    state = link(state, sameYear, father)
    state = link(state, sameYear, wives[0]!)
    expect(ageIssues(state)).toEqual([])
    // One wife who is too young is flagged for her own child only.
    const young = person('Wife4', { sex: 'female', birth: exactDate(1968) })
    const baby = person('Child5', { birth: exactDate(1972) })
    state = link(
      link(unwrap(addPerson(unwrap(addPerson(state, young)), baby)), baby, father),
      baby,
      young,
    )
    const found = ageIssues(state)
    expect(found.map((i) => i.kind)).toEqual(['parent-too-young'])
    expect(found[0]!.message).toContain('Wife4')
  })

  test('newAgeIssues reports only what a change adds', () => {
    const mother = person('Wanjiru', { sex: 'female', birth: exactDate(1950) })
    const child = person('Kamau', { birth: exactDate(1920) })
    const before = withPeople(mother, child)
    const after = link(before, child, mother)
    expect(newAgeIssues(before, after).map((i) => i.kind)).toEqual(['older-than-ancestor'])
    // Already there before: not new.
    expect(newAgeIssues(after, after)).toEqual([])
  })

  test('a loop of parents does not hang', () => {
    const a = person('A', { birth: exactDate(1950) })
    const b = person('B', { birth: exactDate(1950) })
    const state = withPeople(a, b)
    const forced = (child: Person, parent: Person) =>
      parentLink(child.id, parent.id, { id: ids.next('parentLink') })
    const la = forced(a, b)
    const lb = forced(b, a)
    const looped: TreeState = {
      ...state,
      parentLinks: { [la.id]: la, [lb.id]: lb },
    }
    expect(() => ageIssues(looped)).not.toThrow()
  })
})
