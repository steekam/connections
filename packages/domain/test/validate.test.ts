import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import {
  aboutDate,
  addParentLink,
  afterDate,
  beforeDate,
  addPerson,
  addUnion,
  createUnion,
  exactDate,
  parentLink,
  removeRecord,
  validateTree,
  type FuzzyDate,
  type ParentLinkType,
  type Person,
  type PersonId,
  type ReviewIssueKind,
  type TreeState,
} from '../src/index'
import { arbTreeState } from '../src/testing'
import { ids, person, tomb, tree, unwrap } from './helpers'

const asOf = new Date('2026-11-28T00:00:00Z')
const kinds = (state: TreeState): ReviewIssueKind[] =>
  validateTree(state, { asOf }).map((i) => i.kind)

const withPeople = (...people: Person[]): TreeState =>
  people.reduce((state, p) => unwrap(addPerson(state, p)), tree())

/** Writes a link with no rule checks, as a CRDT merge would. */
const force = (
  state: TreeState,
  child: Person,
  parent: Person,
  type: ParentLinkType = 'biological',
): TreeState => {
  const l = parentLink(child.id, parent.id, { id: ids.next('parentLink'), type })
  return { ...state, parentLinks: { ...state.parentLinks, [l.id]: l } }
}

describe('merge checks', () => {
  test('three biological parents after an offline merge is a review issue, not an error', () => {
    const [c, a, b, x] = [person('Amina'), person('A'), person('B'), person('X')]
    let base = withPeople(c, a, b, x)
    base = unwrap(addParentLink(base, parentLink(c.id, a.id, { id: ids.next('parentLink') })))
    // Two devices, each adding a second father while offline; both pass the hard rules locally.
    const deviceOne = unwrap(
      addParentLink(base, parentLink(c.id, b.id, { id: ids.next('parentLink') })),
    )
    const deviceTwo = unwrap(
      addParentLink(base, parentLink(c.id, x.id, { id: ids.next('parentLink') })),
    )
    const merged: TreeState = {
      ...base,
      parentLinks: { ...deviceOne.parentLinks, ...deviceTwo.parentLinks },
    }
    const issues = validateTree(merged, { asOf })
    expect(issues.map((i) => i.kind)).toEqual(['too-many-biological-parents'])
    expect(issues[0]?.message).toBe(
      'Amina has 3 birth parents recorded. Please check which are right.',
    )
    expect(issues[0]?.records).toHaveLength(4)
    expect(Object.keys(merged.parentLinks)).toHaveLength(3)
  })

  test('an ancestor cycle is reported once, with every person in it', () => {
    const [a, b, c] = [person('A'), person('B'), person('C')]
    let state = withPeople(a, b, c)
    state = force(force(force(state, a, b), b, c), c, a)
    const issues = validateTree(state, { asOf }).filter((i) => i.kind === 'ancestor-cycle')
    expect(issues).toHaveLength(1)
    expect(issues[0]?.records.map((r) => r.id).sort()).toEqual([a.id, b.id, c.id].sort())
  })

  test('step and guardian loops are not cycles', () => {
    const [a, b] = [person('A'), person('B')]
    expect(kinds(force(force(withPeople(a, b), a, b, 'step'), b, a, 'guardian'))).toEqual([])
  })

  test('self parent, duplicate link and missing person', () => {
    const [a, b] = [person('A'), person('B')]
    expect(kinds(force(withPeople(a), a, a))).toContain('self-parent')
    expect(kinds(force(force(withPeople(a, b), a, b, 'foster'), a, b, 'foster'))).toEqual([
      'duplicate-parent-link',
    ])
    // One device removed B while another, offline, linked A to B.
    const removed = unwrap(removeRecord(withPeople(a, b), 'person', b.id, tomb))
    expect(kinds(force(removed, a, b))).toEqual(['link-missing-person'])
  })

  test('parent born less than 10 years before the child', () => {
    const p = person('P', { birth: exactDate(1950) })
    const c = person('C', { birth: exactDate(1955) })
    expect(kinds(force(withPeople(p, c), c, p))).toEqual(['parent-too-young'])
    // About dates are generous: about 1945 could be 1940, so 1955 is fine.
    const q = person('Q', { birth: aboutDate(1945) })
    expect(kinds(force(withPeople(q, c), c, q))).toEqual([])
  })

  test('person checks: dates, names and living status', () => {
    expect(
      kinds(withPeople(person('A', { birth: exactDate(1950), death: exactDate(1940) }))),
    ).toEqual(['death-before-birth'])
    expect(
      kinds(withPeople({ ...person('A', { death: exactDate(1990) }), lifeStatus: 'living' })),
    ).toEqual(['living-with-death'])
    expect(
      kinds(withPeople({ ...person('A', { birth: exactDate(1890) }), lifeStatus: 'living' })),
    ).toEqual(['living-implausibly-old'])
    const unnamed = { ...person('A'), names: {} }
    expect(kinds({ ...tree(), persons: { [unnamed.id]: unnamed } })).toEqual(['missing-name'])
    const badPrimary = { ...person('A'), primaryNameId: ids.next('name') }
    expect(kinds({ ...tree(), persons: { [badPrimary.id]: badPrimary } })).toEqual([
      'bad-primary-name',
    ])
    const twoBirths = {
      ...person('A'),
      events: {
        [ids.next('event')]: { type: 'birth' as const },
        [ids.next('event')]: { type: 'birth' as const },
      },
    }
    expect(kinds({ ...tree(), persons: { [twoBirths.id]: twoBirths } })).toEqual([
      'duplicate-life-event',
    ])
    const badDate = {
      ...person('A'),
      events: {
        [ids.next('event')]: {
          type: 'birth' as const,
          date: {
            kind: 'exact' as const,
            start: { y: 1950, m: 2, d: 30 },
            calendar: 'gregorian' as const,
          },
        },
      },
    }
    expect(kinds({ ...tree(), persons: { [badDate.id]: badDate } })).toEqual(['invalid-date'])
  })

  test('union checks', () => {
    const a = person('A', { death: exactDate(1960) })
    const b = person('B')
    const state = withPeople(a, b)
    const put = (u: ReturnType<typeof createUnion>): TreeState => ({
      ...state,
      unions: { [u.id]: u },
    })
    expect(kinds(put(createUnion(a.id, a.id, { id: ids.next('union') })))).toEqual(['self-union'])
    expect(kinds(put(createUnion(a.id, ids.next('person'), { id: ids.next('union') })))).toEqual([
      'union-missing-partner',
    ])
    expect(kinds(put(createUnion(a.id, b.id, { id: ids.next('union'), rankForA: -1 })))).toEqual([
      'invalid-rank',
    ])
    expect(
      kinds(
        put(
          createUnion(b.id, a.id, {
            id: ids.next('union'),
            start: exactDate(1950),
            end: exactDate(1940),
          }),
        ),
      ),
    ).toEqual(['union-end-before-start'])
    expect(
      kinds(put(createUnion(b.id, a.id, { id: ids.next('union'), start: exactDate(1970) }))),
    ).toEqual(['union-after-death'])
    const badDate = {
      kind: 'exact' as const,
      start: { y: 1950, m: 0 },
      calendar: 'gregorian' as const,
    }
    expect(kinds(put(createUnion(a.id, b.id, { id: ids.next('union'), start: badDate })))).toEqual([
      'invalid-date',
    ])
  })

  test('a link placed in a union the parent is not part of', () => {
    const [c, a, b, x] = [person('C'), person('A'), person('B'), person('X')]
    const u = createUnion(a.id, b.id, { id: ids.next('union') })
    const state = unwrap(addUnion(withPeople(c, a, b, x), u))
    const l = parentLink(c.id, x.id, { id: ids.next('parentLink'), unionId: u.id })
    expect(kinds({ ...state, parentLinks: { [l.id]: l } })).toEqual(['union-mismatch'])
  })

  test('places: missing region and cycles', () => {
    const [p1, p2] = [ids.next('place'), ids.next('place')]
    const missing: TreeState = {
      ...tree(),
      places: { [p1]: { id: p1, name: 'Nyeri', parentPlaceId: p2, altNames: [] } },
    }
    expect(kinds(missing)).toEqual(['missing-place'])
    const loop: TreeState = {
      ...tree(),
      places: {
        [p1]: { id: p1, name: 'Nyeri', parentPlaceId: p2, altNames: [] },
        [p2]: { id: p2, name: 'Central', parentPlaceId: p1, altNames: [] },
      },
    }
    expect(kinds(loop)).toEqual(['place-cycle'])
  })

  test('same-person link to a removed person', () => {
    const p = person('P')
    const link = {
      id: ids.next('sameAs'),
      localPersonId: p.id,
      remote: new Uint8Array(1),
      remoteSummary: { name: 'X', parents: [] },
      proposedBy: tomb.by,
      approvedBy: tomb.by,
      approvedAt: tomb.at,
    }
    const removed = unwrap(removeRecord(withPeople(p), 'person', p.id, tomb))
    expect(kinds({ ...removed, sameAsLinks: { [link.id]: link } })).toEqual([
      'same-as-missing-person',
    ])
  })

  test('the open side of "before" and "after" dates proves nothing', () => {
    const born = (date: FuzzyDate, death?: FuzzyDate) =>
      person('A', { birth: date, ...(death ? { death } : {}) })
    expect(kinds(withPeople(born(beforeDate(1960), exactDate(1920))))).toEqual([])
    expect(kinds(withPeople(born(exactDate(1960), afterDate(1900))))).toEqual([])
    expect(kinds(withPeople({ ...born(afterDate(1850)), lifeStatus: 'living' }))).toEqual([])
    expect(kinds(withPeople(born(exactDate(1960), beforeDate(1950))))).toEqual([
      'death-before-birth',
    ])
    const [child, parent] = [born(exactDate(1960)), born(beforeDate(1990))]
    expect(kinds(force(withPeople(child, parent), child, parent))).toEqual([])
  })

  test('two bad dates on one record get two issue ids', () => {
    const [c, p] = [person('C'), person('P')]
    const bad: FuzzyDate = { kind: 'exact', start: { y: 1950, m: 14 }, calendar: 'gregorian' }
    const state = force(withPeople(c, p), c, p)
    const parentLinks = Object.fromEntries(
      Object.values(state.parentLinks).map((l) => [l.id, { ...l, start: bad, end: bad }]),
    )
    const issues = validateTree({ ...state, parentLinks }, { asOf })
    expect(issues.map((i) => i.kind)).toEqual(['invalid-date', 'invalid-date'])
    expect(new Set(issues.map((i) => i.id)).size).toBe(2)
  })

  test('removing a person or a partnership leaves nothing to review', () => {
    const [c, a, b] = [person('C'), person('A'), person('B')]
    const union = createUnion(a.id, b.id, { id: ids.next('union') })
    let state = unwrap(addUnion(withPeople(c, a, b), union))
    state = unwrap(
      addParentLink(
        state,
        parentLink(c.id, a.id, { id: ids.next('parentLink'), unionId: union.id }),
      ),
    )
    expect(kinds(unwrap(removeRecord(state, 'union', union.id, tomb)))).toEqual([])
    const gone = unwrap(removeRecord(state, 'person', a.id, tomb))
    expect(kinds(gone)).toEqual([])
    expect(Object.values(gone.parentLinks).every((l) => l.removed)).toBe(true)
    expect(gone.unions[union.id]?.removed).toEqual(tomb)
  })

  test('issue ids are stable for the same problem', () => {
    const [a, b, c] = [person('A'), person('B'), person('C')]
    const state = force(force(force(withPeople(a, b, c), a, b), b, c), c, a)
    expect(validateTree(state, { asOf }).map((i) => i.id)).toEqual(
      validateTree(state, { asOf }).map((i) => i.id),
    )
  })

  test('property: validateTree never throws and never changes the tree', () => {
    fc.assert(
      fc.property(arbTreeState, (state) => {
        const before = structuredClone(state)
        const issues = validateTree(state, { asOf })
        expect(Array.isArray(issues)).toBe(true)
        expect(state).toEqual(before)
      }),
      { numRuns: 300 },
    )
  })

  test('property: any child with more than two biological parents is flagged', () => {
    fc.assert(
      fc.property(arbTreeState, (state) => {
        const counts = new Map<PersonId, number>()
        for (const l of Object.values(state.parentLinks)) {
          const active =
            !l.removed &&
            l.childId !== l.parentId &&
            [l.childId, l.parentId].every((id) => state.persons[id] && !state.persons[id]?.removed)
          if (active && l.type === 'biological')
            counts.set(l.childId, (counts.get(l.childId) ?? 0) + 1)
        }
        const flagged = new Set(
          validateTree(state, { asOf })
            .filter((i) => i.kind === 'too-many-biological-parents')
            .map((i) => i.records[0]?.id),
        )
        for (const [child, n] of counts) expect(flagged.has(child)).toBe(n > 2)
      }),
      { numRuns: 300 },
    )
  })
})
