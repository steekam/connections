import { describe, expect, test } from 'vitest'
import {
  addChild,
  addParentLink,
  addPartner,
  addPerson,
  addSameAsLink,
  addUnion,
  changeLinkType,
  createUnion,
  editParentLink,
  editPerson,
  editUnion,
  exactDate,
  parentLink,
  personName,
  removeRecord,
  setLifeMoment,
  shareUnknownParent,
  validateTree,
  type NameId,
  type ParentLinkType,
  type Person,
  type TreeState,
} from '../src/index'
import { at, by, codes, ids, person, placeholder, tomb, tree, unwrap } from './helpers'

const withPeople = (...people: Person[]): TreeState =>
  people.reduce((state, p) => unwrap(addPerson(state, p)), tree())

const link = (child: Person, parent: Person, type: ParentLinkType = 'biological') =>
  parentLink(child.id, parent.id, { id: ids.next('parentLink'), type })

describe('person rules', () => {
  test('a named person is added; a duplicate id is refused', () => {
    const p = person('Kamau')
    const state = unwrap(addPerson(tree(), p))
    expect(state.persons[p.id]).toEqual(p)
    expect(codes(addPerson(state, p))).toEqual(['duplicate-id'])
  })

  test('a non-placeholder needs a name', () => {
    expect(codes(addPerson(tree(), { ...person('A'), names: {} }))).toContain('missing-name')
    expect(codes(addPerson(tree(), placeholder()))).toEqual([])
  })

  test('the primary name must exist', () => {
    const p = { ...person('A'), primaryNameId: ids.next('name') }
    expect(codes(addPerson(tree(), p))).toEqual(['bad-primary-name'])
  })

  test('at most one birth and one death', () => {
    const p = person('A')
    const twoBirths = {
      ...p,
      events: {
        [ids.next('event')]: { type: 'birth' as const },
        [ids.next('event')]: { type: 'birth' as const },
      },
    }
    expect(codes(addPerson(tree(), twoBirths))).toEqual(['duplicate-life-event'])
  })

  test('dates must exist in their calendar', () => {
    const p = {
      ...person('A'),
      events: {
        [ids.next('event')]: {
          type: 'birth' as const,
          date: {
            kind: 'exact' as const,
            start: { y: 1941, m: 2, d: 29 },
            calendar: 'gregorian' as const,
          },
        },
      },
    }
    expect(codes(addPerson(tree(), p))).toEqual(['invalid-date'])
  })

  test('a patch merges maps key by key and null clears an optional field', () => {
    const p = { ...person('A'), gender: 'x', facts: { clan: 'Ambui', totem: 'hare' } }
    const state = withPeople(p)
    const nickname = ids.next('name')
    const edited = unwrap(
      editPerson(state, p.id, {
        gender: null,
        facts: { totem: null, religion: 'Quaker' },
        names: { [nickname]: personName({ nickname: 'Ace' }, 'nickname') },
      }),
    ).persons[p.id]
    expect(edited).not.toHaveProperty('gender')
    expect(edited?.facts).toEqual({ clan: 'Ambui', religion: 'Quaker' })
    expect(Object.keys(edited?.names ?? {})).toHaveLength(2)
  })

  test('null clears a union end date; undefined leaves a field alone', () => {
    const [a, b] = [person('A'), person('B')]
    const u = createUnion(a.id, b.id, { id: ids.next('union'), end: exactDate(1990) })
    const state = unwrap(addUnion(withPeople(a, b), u))
    const kept = unwrap(editUnion(state, u.id, { end: undefined, kind: 'cohabitation' }))
    expect(kept.unions[u.id]?.end).toEqual(exactDate(1990))
    expect(unwrap(editUnion(state, u.id, { end: null })).unions[u.id]).not.toHaveProperty('end')
  })

  test('editPerson keeps id and creation stamps and rechecks rules', () => {
    const p = person('A')
    const state = withPeople(p)
    const edited = unwrap(editPerson(state, p.id, { sex: 'female', facts: { clan: 'Ambui' } }))
    expect(edited.persons[p.id]).toMatchObject({
      id: p.id,
      sex: 'female',
      createdBy: by,
      createdAt: at,
    })
    const [nameId] = Object.values(state.persons).flatMap((x) => Object.keys(x.names) as NameId[])
    if (!nameId) throw new Error('no name')
    expect(codes(editPerson(state, p.id, { names: { [nameId]: null } }))).toContain('missing-name')
    expect(codes(editPerson(state, ids.next('person'), {}))).toEqual(['unknown-record'])
  })
})

describe('union rules', () => {
  test('exactly two different, existing people', () => {
    const [a, b] = [person('A'), person('B')]
    const state = withPeople(a, b)
    expect(codes(addUnion(state, createUnion(a.id, b.id, { id: ids.next('union') })))).toEqual([])
    expect(codes(addUnion(state, createUnion(a.id, a.id, { id: ids.next('union') })))).toContain(
      'self-union',
    )
    expect(
      codes(addUnion(state, createUnion(a.id, ids.next('person'), { id: ids.next('union') }))),
    ).toEqual(['unknown-person'])
  })

  test('polygamy: one man, three concurrent ranked unions', () => {
    const [h, w1, w2, w3] = [person('H'), person('W1'), person('W2'), person('W3')]
    let state = withPeople(h, w1, w2, w3)
    for (const [i, w] of [w1, w2, w3].entries()) {
      state = unwrap(
        addUnion(
          state,
          createUnion(h.id, w.id, {
            id: ids.next('union'),
            kind: 'marriage-customary',
            status: 'ongoing',
            rankForA: i + 1,
          }),
        ),
      )
    }
    expect(Object.keys(state.unions)).toHaveLength(3)
  })

  test('the same pair may marry, divorce and remarry', () => {
    const [a, b] = [person('A'), person('B')]
    let state = withPeople(a, b)
    state = unwrap(
      addUnion(state, createUnion(a.id, b.id, { id: ids.next('union'), status: 'divorced' })),
    )
    state = unwrap(
      addUnion(state, createUnion(a.id, b.id, { id: ids.next('union'), status: 'ongoing' })),
    )
    expect(Object.keys(state.unions)).toHaveLength(2)
  })

  test('ranks are positive whole numbers; dates must be valid', () => {
    const [a, b] = [person('A'), person('B')]
    const state = withPeople(a, b)
    expect(
      codes(addUnion(state, createUnion(a.id, b.id, { id: ids.next('union'), rankForA: 0 }))),
    ).toEqual(['invalid-rank'])
    expect(
      codes(addUnion(state, createUnion(a.id, b.id, { id: ids.next('union'), rankForB: 1.5 }))),
    ).toEqual(['invalid-rank'])
    const bad = {
      kind: 'exact' as const,
      start: { y: 1950, m: 14 },
      calendar: 'gregorian' as const,
    }
    expect(
      codes(addUnion(state, createUnion(a.id, b.id, { id: ids.next('union'), start: bad }))),
    ).toEqual(['invalid-date'])
  })

  test('editUnion rechecks and refuses unknown ids', () => {
    const [a, b] = [person('A'), person('B')]
    const u = createUnion(a.id, b.id, { id: ids.next('union') })
    const state = unwrap(addUnion(withPeople(a, b), u))
    expect(unwrap(editUnion(state, u.id, { status: 'widowed' })).unions[u.id]?.status).toBe(
      'widowed',
    )
    expect(codes(editUnion(state, u.id, { partnerB: a.id }))).toContain('self-union')
    expect(codes(editUnion(state, ids.next('union'), {}))).toEqual(['unknown-record'])
  })
})

describe('parent link rules', () => {
  test('every link type is accepted', () => {
    const types: ParentLinkType[] = [
      'biological',
      'adopted',
      'step',
      'foster',
      'guardian',
      'unknown',
    ]
    for (const type of types) {
      const [c, p] = [person('C'), person('P')]
      expect(codes(addParentLink(withPeople(c, p), link(c, p, type)))).toEqual([])
    }
  })

  test('zero, one or two known parents are all fine', () => {
    const [c, m, f] = [person('C'), person('M'), person('F')]
    let state = withPeople(c, m, f)
    state = unwrap(addParentLink(state, link(c, m)))
    state = unwrap(addParentLink(state, link(c, f)))
    expect(Object.keys(state.parentLinks)).toHaveLength(2)
  })

  test('a person cannot be their own parent', () => {
    const c = person('C')
    expect(codes(addParentLink(withPeople(c), link(c, c)))).toEqual(['self-parent'])
  })

  test('both people must exist and not be removed', () => {
    const [c, p] = [person('C'), person('P')]
    const state = unwrap(removeRecord(withPeople(c, p), 'person', p.id, tomb))
    expect(codes(addParentLink(state, link(c, p)))).toEqual(['unknown-person'])
  })

  test('at most two biological parents, but other types may be added', () => {
    const [c, a, b, x] = [person('C'), person('A'), person('B'), person('X')]
    let state = withPeople(c, a, b, x)
    state = unwrap(addParentLink(state, link(c, a)))
    state = unwrap(addParentLink(state, link(c, b)))
    expect(codes(addParentLink(state, link(c, x)))).toEqual(['too-many-biological-parents'])
    expect(codes(addParentLink(state, link(c, x, 'adopted')))).toEqual([])
    expect(codes(addParentLink(state, link(c, x, 'step')))).toEqual([])
  })

  test('no duplicate (child, parent, type), but a second type is allowed', () => {
    const [c, p] = [person('C'), person('P')]
    const state = unwrap(addParentLink(withPeople(c, p), link(c, p, 'guardian')))
    expect(codes(addParentLink(state, link(c, p, 'guardian')))).toEqual(['duplicate-parent-link'])
    expect(codes(addParentLink(state, link(c, p, 'foster')))).toEqual([])
  })

  test('a link must not make someone their own ancestor', () => {
    const [g, p, c] = [person('G'), person('P'), person('C')]
    let state = withPeople(g, p, c)
    state = unwrap(addParentLink(state, link(p, g)))
    state = unwrap(addParentLink(state, link(c, p, 'adopted')))
    expect(codes(addParentLink(state, link(g, c)))).toEqual(['ancestor-cycle'])
    expect(codes(addParentLink(state, link(g, c, 'unknown')))).toEqual(['ancestor-cycle'])
    // step, foster and guardian are not descent, so they cannot form an ancestor cycle.
    expect(codes(addParentLink(state, link(g, c, 'guardian')))).toEqual([])
  })

  test('the union must include the parent', () => {
    const [c, a, b, x] = [person('C'), person('A'), person('B'), person('X')]
    const u = createUnion(a.id, b.id, { id: ids.next('union') })
    const state = unwrap(addUnion(withPeople(c, a, b, x), u))
    expect(
      codes(
        addParentLink(state, parentLink(c.id, a.id, { id: ids.next('parentLink'), unionId: u.id })),
      ),
    ).toEqual([])
    expect(
      codes(
        addParentLink(state, parentLink(c.id, x.id, { id: ids.next('parentLink'), unionId: u.id })),
      ),
    ).toEqual(['union-mismatch'])
  })

  test('changing a link type rechecks the rules, ignoring the link itself', () => {
    const [c, a, b, x] = [person('C'), person('A'), person('B'), person('X')]
    let state = withPeople(c, a, b, x)
    state = unwrap(addParentLink(state, link(c, a)))
    state = unwrap(addParentLink(state, link(c, b)))
    const third = link(c, x, 'step')
    state = unwrap(addParentLink(state, third))
    expect(codes(changeLinkType(state, third.id, 'biological'))).toEqual([
      'too-many-biological-parents',
    ])
    const first = Object.values(state.parentLinks)[0]
    if (!first) throw new Error('no link')
    expect(codes(changeLinkType(state, first.id, 'biological'))).toEqual([])
    expect(codes(editParentLink(state, ids.next('parentLink'), {}))).toEqual(['unknown-record'])
  })
})

describe('compound commands', () => {
  test('addChild adds the person and both links, or nothing', () => {
    const [m, f] = [person('M'), person('F')]
    const state = withPeople(m, f)
    const c = person('C')
    const next = unwrap(addChild(state, c, [link(c, m), link(c, f)]))
    expect(next.persons[c.id]).toBeDefined()
    expect(Object.keys(next.parentLinks)).toHaveLength(2)
    const refused = addChild(state, c, [link(c, m), link(c, m)])
    expect(codes(refused)).toEqual(['duplicate-parent-link'])
    expect(state.persons[c.id]).toBeUndefined()
  })

  test('addPartner adds the person and the union', () => {
    const a = person('A')
    const b = person('B')
    const next = unwrap(
      addPartner(withPeople(a), b, createUnion(a.id, b.id, { id: ids.next('union') })),
    )
    expect(Object.keys(next.unions)).toHaveLength(1)
  })

  test('siblings share one placeholder parent (brief 13)', () => {
    const [mother, s1, s2] = [person('M'), person('S1'), person('S2')]
    const father = placeholder('male')
    const state = unwrap(
      shareUnknownParent(withPeople(mother, s1, s2, father), father.id, [
        { childId: s1.id, linkId: ids.next('parentLink') },
        { childId: s2.id, linkId: ids.next('parentLink') },
      ]),
    )
    const links = Object.values(state.parentLinks)
    expect(links.map((l) => l.parentId)).toEqual([father.id, father.id])
  })

  test('removeRecord leaves a tombstone, never deletes', () => {
    const [c, p] = [person('C'), person('P')]
    const l = link(c, p)
    const u = createUnion(c.id, p.id, { id: ids.next('union') })
    let state = unwrap(addUnion(unwrap(addParentLink(withPeople(c, p), l)), u))
    state = unwrap(removeRecord(state, 'parentLink', l.id, tomb))
    state = unwrap(removeRecord(state, 'union', u.id, tomb))
    state = unwrap(removeRecord(state, 'person', c.id, tomb))
    expect(state.parentLinks[l.id]?.removed).toEqual(tomb)
    expect(state.unions[u.id]?.removed).toEqual(tomb)
    expect(state.persons[c.id]?.removed).toEqual(tomb)
    expect(codes(removeRecord(state, 'person', ids.next('person'), tomb))).toEqual([
      'unknown-record',
    ])
  })

  test('addSameAsLink needs the local person', () => {
    const p = person('P')
    const sameAs = {
      id: ids.next('sameAs'),
      localPersonId: p.id,
      remote: new Uint8Array(8),
      remoteSummary: { name: 'Wanjiku', parents: [] },
      proposedBy: by,
      approvedBy: by,
      approvedAt: at,
    }
    expect(codes(addSameAsLink(withPeople(p), sameAs))).toEqual([])
    expect(codes(addSameAsLink(tree(), sameAs))).toEqual(['unknown-person'])
  })

  test('person with a death date is stored deceased', () => {
    expect(person('A', { death: exactDate(1990) }).lifeStatus).toBe('deceased')
  })
})

test('two births from two phones are flagged, and the person can still be edited', () => {
  const amina = person('Amina', { birth: exactDate(1950, 1, 1) })
  // What a merge of two offline edits leaves behind.
  const second = { type: 'birth' as const, date: exactDate(1951, 1, 1) }
  const merged: Person = {
    ...amina,
    events: { ...amina.events, [ids.next('event')]: second },
  }
  const state: TreeState = { ...tree(), persons: { [merged.id]: merged } }
  expect(validateTree(state, { asOf: new Date(at) }).map((i) => i.kind)).toContain(
    'duplicate-life-event',
  )
  unwrap(editPerson(state, merged.id, { sex: 'female' }))
  const settled = unwrap(
    setLifeMoment(state, merged.id, 'birth', { date: exactDate(1951, 1, 1) }, ids),
  )
  expect(Object.values(settled.persons[merged.id]!.events)).toHaveLength(1)
  expect(
    codes(editPerson(settled, merged.id, { events: { [ids.next('event')]: second } })),
  ).toEqual(['duplicate-life-event'])
})
