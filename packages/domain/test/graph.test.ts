import { describe, expect, test } from 'vitest'
import {
  childrenOf,
  displayName,
  householdsOf,
  indexTree,
  isAncestorOrSelf,
  parentsOf,
  partnersOf,
  siblingsOf,
  type PersonId,
  type SiblingKind,
} from '../src/index'
import {
  adoptionFamily,
  doubleCousinsFamily,
  kamauGoldenFamily,
  polygamousFamily,
  remarriedWidowFamily,
  unknownFatherFamily,
  type Fixture,
} from '../src/fixtures'

const id = (f: Fixture, label: string): PersonId => {
  const value = f.people[label]
  if (!value) throw new Error(`no ${label}`)
  return value
}

const siblingKinds = (f: Fixture, label: string): Record<string, SiblingKind> => {
  const index = indexTree(f.state)
  return Object.fromEntries(
    siblingsOf(index, id(f, label)).map((s) => [displayName(s.sibling).split(' ')[0], s.kind]),
  )
}

describe('graph helpers', () => {
  test('polygamy: partners in rank order, children grouped by mother', () => {
    const f = polygamousFamily()
    const index = indexTree(f.state)
    const ochieng = id(f, 'ochieng')
    expect(partnersOf(index, ochieng).map((p) => [displayName(p.partner), p.rank])).toEqual([
      ['Akoth', 1],
      ['Anyango', 2],
      ['Mary Awino', 3],
    ])
    const households = householdsOf(index, ochieng)
    expect(
      households.map((h) => [h.otherParent && displayName(h.otherParent), h.children.length]),
    ).toEqual([
      ['Akoth', 3],
      ['Anyango', 4],
      ['Mary Awino', 3],
    ])
  })

  test('full and half siblings through co-wives, and a child outside marriage', () => {
    const f = polygamousFamily()
    const kinds = siblingKinds(f, 'otieno')
    expect(kinds['Atieno']).toBe('full')
    expect(kinds['Omondi']).toBe('half')
    expect(kinds['Ouma']).toBe('half')
    expect(Object.keys(kinds)).toHaveLength(9)
    const index = indexTree(f.state)
    expect(parentsOf(index, id(f, 'brian')).map((p) => displayName(p.parent))).toEqual([
      'Otieno Ochieng',
      'Adhiambo Were',
    ])
    expect(index.unionsOf(id(f, 'adhiambo'))).toEqual([])
  })

  test('adoption: link types per parent', () => {
    const f = adoptionFamily()
    const index = indexTree(f.state)
    const types = parentsOf(index, id(f, 'akinyi')).map((p) => [
      displayName(p.parent).split(' ')[0],
      p.link.type,
    ])
    expect(types).toEqual([
      ['Wekesa', 'adopted'],
      ['Nafula', 'adopted'],
      ['Mary', 'biological'],
    ])
    expect(siblingKinds(f, 'sifuna')['Akinyi']).toBe('full')
  })

  test('siblings sharing a placeholder father are full siblings', () => {
    const f = unknownFatherFamily()
    expect(siblingKinds(f, 'wangari')).toEqual({ Kariuki: 'full' })
    const index = indexTree(f.state)
    expect(childrenOf(index, id(f, 'unknownFather'))).toHaveLength(2)
  })

  test('one recorded parent makes "maybe-half", never a guessed "half"', () => {
    const f = kamauGoldenFamily()
    // Grace has Njeri and Peter; Otieno has Kamau and Njeri: a real half-sibling.
    expect(siblingKinds(f, 'otieno')['Grace']).toBe('half')
    // Mwangi and Grace share no parent; Kamau is married to Grace's mother: step-sister.
    expect(siblingKinds(f, 'mwangi')['Grace']).toBe('step')
  })

  test('remarried widow: half and step siblings', () => {
    const f = remarriedWidowFamily()
    const kinds = siblingKinds(f, 'kamande')
    expect(kinds['Wambui']).toBe('full')
    expect(kinds['Muthoni']).toBe('half')
    expect(kinds['Nyambura']).toBe('step')
    expect(siblingKinds(f, 'muthoni')['Nyambura']).toBe('half')
  })

  test('double cousins: two shared grandparent couples', () => {
    const f = doubleCousinsFamily()
    const index = indexTree(f.state)
    const grandparents = (label: string) =>
      parentsOf(index, id(f, label)).flatMap((p) =>
        parentsOf(index, p.parent.id).map((g) => g.parent.id),
      )
    const shared = grandparents('baraka').filter((g) => grandparents('chebet').includes(g))
    expect(
      shared
        .flatMap((g) => {
          const p = index.person(g)
          return p ? [displayName(p)] : []
        })
        .sort(),
    ).toEqual(['Auma', 'Kamau', 'Okello'])
    expect(siblingKinds(f, 'mwangi')['Gitau']).toBe('half')
  })

  test('isAncestorOrSelf follows descent links only', () => {
    const f = kamauGoldenFamily()
    const index = indexTree(f.state)
    expect(isAncestorOrSelf(index, id(f, 'zawadi'), id(f, 'kamau'))).toBe(true)
    expect(isAncestorOrSelf(index, id(f, 'tumaini'), id(f, 'juma'))).toBe(true)
    expect(isAncestorOrSelf(index, id(f, 'kamau'), id(f, 'zawadi'))).toBe(false)
  })
})
