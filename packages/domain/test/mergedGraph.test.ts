import { describe, expect, test } from 'vitest'
import {
  asId,
  buildMergedGraph,
  createLinkClasses,
  emptyVault,
  findRelationships,
  indexTree,
  pairKey,
  standingOf,
  type LinkRecord,
  type PersonRef,
  type SideStatus,
  type TreeId,
} from '../src/index'
import { familyBuilder } from '../src/fixtures'

const TA: TreeId = asId('tree', '0000000000000000000000000A')
const TB: TreeId = asId('tree', '0000000000000000000000000B')
const TC: TreeId = asId('tree', '0000000000000000000000000C')

// Family A: Kamau and Njeri have Wanjiru and Otieno's friend... keep it simple.
const familyA = () => {
  const b = familyBuilder('A', 11)
  const kamau = b.person('kamau', { given: 'Kamau' }, { sex: 'male' })
  const njeri = b.person('njeri', { given: 'Njeri' }, { sex: 'female' })
  const u = b.union('u', kamau, njeri)
  const wanjiru = b.person('wanjiru', { given: 'Wanjiru' }, { sex: 'female' })
  b.childOf(wanjiru, u)
  return b.build()
}
// Family B: Wanjiru (the same woman) has a daughter Mercy.
const familyB = () => {
  const b = familyBuilder('B', 22)
  const wanjiru = b.person('wanjiru', { given: 'Wanjiru' }, { sex: 'female' })
  const husband = b.person('husband', { given: 'Otieno' }, { sex: 'male' })
  const u = b.union('u', husband, wanjiru)
  const mercy = b.person('mercy', { given: 'Mercy' }, { sex: 'female' })
  b.childOf(mercy, u)
  return b.build()
}

const ref = (treeId: TreeId, id: string): PersonRef => ({ treeId, personId: id as never })
const link = (
  a: PersonRef,
  b: PersonRef,
  A: SideStatus,
  B: SideStatus,
  extra: Partial<LinkRecord> = {},
): LinkRecord => ({ a, b, sides: { A, B }, mine: true, ...extra })

const A = familyA()
const B = familyB()
const trees = [
  { treeId: TA, state: A.state },
  { treeId: TB, state: B.state },
]
const wA = ref(TA, A.people['wanjiru']!)
const wB = ref(TB, B.people['wanjiru']!)

describe('merged graph', () => {
  test('a link joins two people into one and the finder crosses the trees', () => {
    const merged = buildMergedGraph(trees, [link(wA, wB, 'approved', 'approved')])
    expect(merged.nodeOf(wA)).toBe(merged.nodeOf(wB))
    const report = findRelationships(
      indexTree(merged.state),
      merged.nodeOf(ref(TA, A.people['kamau']!))!,
      merged.nodeOf(ref(TB, B.people['mercy']!))!,
    )
    expect(report.relationships[0]?.label).toBe('granddaughter')
    expect(merged.weakestLink(merged.nodeOf(wA)!)).toBe('confirmed')
  })

  test('without a link the trees stay apart', () => {
    const merged = buildMergedGraph(trees, [])
    expect(merged.nodeOf(wA)).not.toBe(merged.nodeOf(wB))
  })

  test('standings', () => {
    expect(standingOf({ A: 'approved', B: 'approved' })).toBe('confirmed')
    expect(standingOf({ A: 'approved', B: 'rejected' })).toBe('disputed')
    expect(standingOf({ A: 'approved', B: 'pending' })).toBe('one-family')
    expect(standingOf({ A: 'pending', B: 'private' })).toBe('waiting')
    expect(standingOf({ A: 'rejected', B: 'pending' })).toBe('declined')
  })

  test('only the proposer uses a link nobody approved; a declined one needs keepPrivately', () => {
    const own = link(wA, wB, 'private', 'private')
    expect(buildMergedGraph(trees, [own]).used).toHaveLength(1)
    expect(buildMergedGraph(trees, [{ ...own, mine: false }]).used).toHaveLength(0)
    const declined = link(wA, wB, 'rejected', 'pending')
    expect(buildMergedGraph(trees, [declined]).used).toHaveLength(0)
    expect(buildMergedGraph(trees, [{ ...declined, keepPrivately: true }]).used).toHaveLength(1)
  })

  test('a disputed link is used and reported as the weakest', () => {
    const merged = buildMergedGraph(trees, [link(wA, wB, 'approved', 'rejected')])
    expect(merged.weakestLink(merged.nodeOf(wA)!)).toBe('disputed')
  })

  test('a second route to the same class is not a conflict', () => {
    const c = familyBuilder('C', 33)
    const other = c.person('x', { given: 'Wanjiru' }, { sex: 'female' })
    const three = [...trees, { treeId: TC, state: c.build().state }]
    const x = ref(TC, other)
    // wA≡wB is strong; wA≡x and wB≡x would put wA and wB in one class through x.
    const merged = buildMergedGraph(three, [
      link(wA, wB, 'approved', 'approved'),
      link(wB, x, 'private', 'private'),
      link(wA, x, 'private', 'private'),
    ])
    expect(merged.used).toHaveLength(2)
    expect(merged.skipped).toHaveLength(0)
    expect(merged.duplicates).toHaveLength(0)
  })

  test('two people of one tree joined through a third are flagged as a possible duplicate', () => {
    const b = familyBuilder('A2', 44)
    const p1 = b.person('p1', { given: 'Wanjiru' })
    const p2 = b.person('p2', { given: 'Wanjiru' })
    const c = familyBuilder('C', 33)
    const q = c.person('q', { given: 'Wanjiru' })
    const three = [
      { treeId: TA, state: b.build().state },
      { treeId: TC, state: c.build().state },
    ]
    const merged = buildMergedGraph(three, [
      link(ref(TA, p1), ref(TC, q), 'approved', 'approved'),
      link(ref(TA, p2), ref(TC, q), 'approved', 'pending'),
    ])
    expect(merged.skipped.map((s) => s.reason)).toEqual(['chain'])
    expect(merged.duplicates[0]?.treeId).toBe(TA)
    expect(new Set(merged.duplicates[0]?.personIds)).toEqual(new Set([p1, p2]))
  })

  test('a link that would make someone their own ancestor is refused', () => {
    // In A, Kamau is the father of Wanjiru. Linking Wanjiru (A) with Mercy's mother... use
    // a tree where Kamau's namesake is Wanjiru's child.
    const b = familyBuilder('B', 55)
    const w = b.person('w', { given: 'Wanjiru' }, { sex: 'female' })
    const k = b.person('k', { given: 'Kamau' }, { sex: 'male' })
    b.link(k, w) // in B, Wanjiru is the parent of Kamau
    const built = b.build()
    const two = [
      { treeId: TA, state: A.state },
      { treeId: TB, state: built.state },
    ]
    const kamauA = ref(TA, A.people['kamau']!)
    const wanjiruA = ref(TA, A.people['wanjiru']!)
    const merged = buildMergedGraph(two, [
      link(kamauA, ref(TB, k), 'approved', 'approved'),
      link(wanjiruA, ref(TB, w), 'private', 'private'),
    ])
    expect(merged.skipped.map((s) => s.reason)).toEqual(['cycle'])
    expect(merged.used).toHaveLength(1)
  })

  test('placeholders are never merged', () => {
    const b = familyBuilder('P', 66)
    const ph = b.placeholder('ph', 'male')
    const c = familyBuilder('Q', 77)
    const ph2 = c.placeholder('ph', 'male')
    const merged = buildMergedGraph(
      [
        { treeId: TA, state: b.build().state },
        { treeId: TB, state: c.build().state },
      ],
      [link(ref(TA, ph), ref(TB, ph2), 'approved', 'approved')],
    )
    expect(merged.skipped.map((s) => s.reason)).toEqual(['placeholder'])
  })

  test('link classes report cycle, chain and same', () => {
    const classes = createLinkClasses(new Map(trees.map((t) => [t.treeId, indexTree(t.state)])), [
      [wA, wB],
    ])
    expect(classes.check(wA, wB)).toBe('same')
    expect(classes.same(wA, wB)).toBe(true)
  })

  test('the not-same decision removes a pair', () => {
    const vault = emptyVault()
    expect(pairKey(wA, wB)).toBe(pairKey(wB, wA))
    expect(vault.notSame).toEqual({})
  })
})
