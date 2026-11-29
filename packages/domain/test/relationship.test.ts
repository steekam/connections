import { describe, expect, test } from 'vitest'
import {
  aboutDate,
  checkCouple,
  exactDate,
  findRelationships,
  indexTree,
  KIN_TERM_KEYS,
  KIKUYU_TERMS,
  englishNamer,
  namerFor,
  pairName,
  SWAHILI_TERMS,
  type ParentLink,
  type ParentLinkId,
  type PersonId,
  type RelationshipReport,
  type Sex,
} from '../src/index'
import {
  adoptionFamily,
  doubleCousinsFamily,
  familyBuilder,
  kamauGoldenFamily,
  polygamousFamily,
  remarriedWidowFamily,
  unknownFatherFamily,
  type Fixture,
  type PersonOptions,
  type UnionOptions,
} from '../src/fixtures'

const id = (f: Fixture, label: string): PersonId => {
  const value = f.people[label]
  if (!value) throw new Error(`no ${label}`)
  return value
}

const find = (f: Fixture, a: string, b: string): RelationshipReport =>
  findRelationships(indexTree(f.state), id(f, a), id(f, b))

const labels = (f: Fixture, a: string, b: string): string[] =>
  find(f, a, b).relationships.map((rel) => rel.label)

const couple = (f: Fixture, a: string, b: string) =>
  checkCouple(indexTree(f.state), id(f, a), id(f, b))

/** A small family drawn with labels: `person('name', 'm')`, `kids(father, mother, ...)`. */
const draw = () => {
  const b = familyBuilder('Test family', 900)
  const sexes: Record<string, Sex> = { m: 'male', f: 'female', x: 'unknown' }
  const person = (label: string, sex: 'm' | 'f' | 'x', options: PersonOptions = {}) =>
    b.person(label, { given: label }, { sex: sexes[sex], ...options })
  const kids = (parents: PersonId[], ...children: PersonId[]) => {
    for (const child of children) for (const parent of parents) b.link(child, parent)
  }
  let unions = 0
  const marry = (x: PersonId, y: PersonId, options: UnionOptions = {}) =>
    b.union(`u${unions++}`, x, y, { kind: 'marriage-customary', status: 'ongoing', ...options })
  return { ...b, person, kids, marry }
}

/** Merged data can break the hard rules, so add a birth link around the commands. */
const forceLink = (f: Fixture, childId: PersonId, parentId: PersonId, n: number): Fixture => {
  const linkId = `7${String(n).padStart(25, '0')}` as ParentLinkId
  const link: ParentLink = {
    id: linkId,
    childId,
    parentId,
    type: 'biological',
    confidence: 'confirmed',
    citations: [],
  }
  return { ...f, state: { ...f.state, parentLinks: { ...f.state.parentLinks, [linkId]: link } } }
}

describe('domain-model §6.6: verified behaviour', () => {
  const f = kamauGoldenFamily()

  // [from, to, label, r]
  test.each<[string, string, string, number]>([
    ['mwangi', 'wairimu', 'sister', 0.5],
    ['mwangi', 'otieno', 'half-brother', 0.25],
    ['baraka', 'chebet', 'half first cousin', 0.0625],
    ['zawadi', 'neema', 'first cousin once removed', 0.0625],
    ['zawadi', 'kamau', 'great-grandfather', 0.125],
    ['baraka', 'juma', 'uncle by marriage', 0],
    ['mwangi', 'grace', 'step-sister', 0],
    ['wanjiku', 'njeri', 'co-wife', 0],
    ['mwangi', 'njeri', 'step-mother', 0],
    ['akinyi', 'wairimu', 'sister-in-law', 0],
    ['baraka', 'tumaini', 'first cousin once removed (by adoption)', 0],
    // Four more, to cover the rest of the prototype's rules.
    ['mwangi', 'wanjiku', 'mother', 0.5],
    ['baraka', 'njeri', "grandfather's wife", 0],
    ['wanjiku', 'otieno', 'step-son', 0],
    ['mwangi', 'mwangi', 'self', 1],
  ])('%s → %s: %s', (a, b, label, r) => {
    const report = find(f, a, b)
    expect(report.relationships.map((rel) => rel.label)).toEqual([label])
    expect(report.r).toBe(r)
  })

  test('double cousins: two independent first cousins, r = 0.25', () => {
    const d = draw()
    const [pa, ma, pb, mb] = [
      d.person('pa', 'm'),
      d.person('ma', 'f'),
      d.person('pb', 'm'),
      d.person('mb', 'f'),
    ]
    const [bro1, bro2] = [d.person('bro1', 'm'), d.person('bro2', 'm')]
    const [sis1, sis2] = [d.person('sis1', 'f'), d.person('sis2', 'f')]
    d.marry(pa, ma)
    d.marry(pb, mb)
    d.kids([pa, ma], bro1, bro2)
    d.kids([pb, mb], sis1, sis2)
    d.marry(bro1, sis1)
    d.marry(bro2, sis2)
    const one = d.person('one', 'm')
    const two = d.person('two', 'f')
    d.kids([bro1, sis1], one)
    d.kids([bro2, sis2], two)
    const f2 = d.build()
    const report = find(f2, 'one', 'two')
    const blood = report.relationships.filter((rel) => rel.kin.type === 'blood')
    expect(blood.map((rel) => rel.label)).toEqual(['double first cousin'])
    expect(blood[0]!.routes.map((route) => route.ancestors)).toEqual(
      expect.arrayContaining([
        [pa, ma],
        [pb, mb],
      ]),
    )
    expect(report.r).toBe(0.25)
    expect(couple(f2, 'one', 'two').headline).toBe('Related: double first cousins')
  })
})

describe('polygamy and double relationships', () => {
  test('through co-wives: half first cousins and full first cousins at once', () => {
    const f = doubleCousinsFamily()
    const report = find(f, 'baraka', 'chebet')
    expect(report.relationships.map((rel) => [rel.label, rel.r])).toEqual([
      ['first cousin', 0.125],
      ['half first cousin', 0.0625],
    ])
    expect(report.r).toBe(0.1875)
    expect(report.relationships[1]!.routes[0].ancestors).toEqual([id(f, 'kamau')])
  })

  test('related through the father and through the mothers, who are co-wives and sisters', () => {
    const d = draw()
    const [gf, gm] = [d.person('gf', 'm'), d.person('gm', 'f')]
    const husband = d.person('husband', 'm')
    const [first, second] = [d.person('first', 'f'), d.person('second', 'f')]
    d.marry(gf, gm)
    d.kids([gf, gm], first, second)
    d.marry(husband, first, { rankForA: 1 })
    d.marry(husband, second, { rankForA: 2 })
    d.kids([husband, first], d.person('x', 'm'))
    d.kids([husband, second], d.person('y', 'f'))
    const f = d.build()
    expect(labels(f, 'x', 'y')).toEqual(['half-sister', 'first cousin'])
    expect(find(f, 'x', 'y').r).toBe(0.375)
    expect(labels(f, 'first', 'second')).toEqual(['sister', 'co-wife'])
  })

  test('a cousin you married is both your wife and your cousin', () => {
    const d = draw()
    const g = d.person('g', 'm')
    const [p, q] = [d.person('p', 'm'), d.person('q', 'f')]
    d.kids([g], p, q)
    const x = d.person('x', 'm')
    const y = d.person('y', 'f')
    d.kids([p], x)
    d.kids([q], y)
    d.marry(x, y)
    expect(labels(d.build(), 'x', 'y')).toEqual(['wife', 'first cousin (may be half)'])
  })

  test('levirate: an uncle who married the widow is also step-father', () => {
    const d = draw()
    const g = d.person('g', 'm')
    const [dead, brother] = [d.person('dead', 'm'), d.person('brother', 'm')]
    const widow = d.person('widow', 'f')
    d.kids([g], dead, brother)
    d.marry(dead, widow, { status: 'widowed' })
    d.marry(brother, widow)
    const child = d.person('child', 'f')
    d.kids([dead, widow], child)
    const cousin = d.person('cousin', 'm')
    d.kids([brother], cousin)
    const f = d.build()
    expect(labels(f, 'child', 'brother')).toEqual(['step-father', 'uncle (may be half)'])
    expect(labels(f, 'child', 'cousin')).toEqual(['step-brother', 'first cousin (may be half)'])
  })

  test('closer common ancestors hide the ones above them', () => {
    const f = polygamousFamily()
    expect(labels(f, 'otieno', 'atieno')).toEqual(['sister'])
    expect(find(f, 'otieno', 'atieno').relationships[0]!.routes[0].ancestors).toEqual([
      id(f, 'ochieng'),
      id(f, 'akoth'),
    ])
    expect(labels(f, 'otieno', 'omondi')).toEqual(['half-brother'])
    expect(labels(f, 'akoth', 'anyango')).toEqual(['co-wife'])
    expect(labels(f, 'omondi', 'awino')).toEqual(['step-mother'])
    expect(labels(f, 'ochieng', 'brian')).toEqual(['grandson'])
    expect(labels(f, 'otieno', 'adhiambo')).toEqual(["child's mother"])
  })

  test('marriages that did not overlap do not make co-spouses', () => {
    const f = remarriedWidowFamily()
    expect(labels(f, 'kimani', 'kariuki')).toEqual(['other husband of the same wife'])
    expect(find(f, 'kimani', 'kariuki').relationships[0]!.kin.sequential).toBe(true)
    expect(labels(f, 'wanjiru', 'njambi')).toEqual(['other wife of the same husband'])
    expect(labels(f, 'kamande', 'muthoni')).toEqual(['half-sister'])
    expect(labels(f, 'kamande', 'nyambura')).toEqual(['step-sister'])
    // A step link and the marriage say the same thing once.
    expect(labels(f, 'nyambura', 'njambi')).toEqual(['step-mother'])
    expect(labels(f, 'njambi', 'nyambura')).toEqual(['step-daughter'])
  })
})

describe('adoption, unknown parents and merged data', () => {
  test('adoption is descent for names and nothing for r', () => {
    const f = adoptionFamily()
    expect(labels(f, 'akinyi', 'nafula')).toEqual(['mother (by adoption)', 'aunt (may be half)'])
    expect(labels(f, 'akinyi', 'mary')).toEqual(['mother', 'aunt (by adoption) (may be half)'])
    expect(labels(f, 'akinyi', 'sifuna')).toEqual([
      'brother (by adoption)',
      'first cousin (may be half)',
    ])
    expect(find(f, 'akinyi', 'wekesa').relationships[0]!.r).toBe(0)
    expect(find(f, 'akinyi', 'mary').r).toBe(0.5)
  })

  test('children of one placeholder father are full siblings', () => {
    const f = unknownFatherFamily()
    expect(labels(f, 'wangari', 'kariuki')).toEqual(['brother'])
    expect(find(f, 'wangari', 'kariuki').r).toBe(0.5)
    // The path goes through the named parent, not the placeholder.
    expect(find(f, 'wangari', 'kariuki').relationships[0]!.routes[0].ancestors[0]).toBe(
      id(f, 'wambui'),
    )
  })

  test('parents who never married still make full siblings', () => {
    const d = draw()
    const [dad, mum] = [d.person('dad', 'm'), d.person('mum', 'f')]
    d.kids([dad, mum], d.person('a', 'm'), d.person('b', 'f'))
    expect(labels(d.build(), 'a', 'b')).toEqual(['sister'])
  })

  test('one recorded parent is "may be half", and r could be double', () => {
    const d = draw()
    d.kids([d.person('dad', 'm')], d.person('a', 'm'), d.person('b', 'f'))
    const report = find(d.build(), 'a', 'b')
    expect(report.relationships[0]!.label).toBe('sister (may be half)')
    expect([report.r, report.rUpperBound]).toEqual([0.25, 0.5])
  })

  test("a parent link of type 'unknown' is flagged unconfirmed", () => {
    const d = draw()
    const child = d.person('child', 'f')
    d.link(child, d.person('njeri', 'f'), 'unknown')
    const report = find(d.build(), 'child', 'njeri')
    expect(report.relationships[0]!.label).toBe('mother (unconfirmed)')
    expect(report.r).toBe(0.5)
    expect(couple(d.build(), 'child', 'njeri').unconfirmed).toBe(true)
  })

  test('three birth parents share the child, and are reported', () => {
    const d = draw()
    const parents = [d.person('p1', 'm'), d.person('p2', 'f')]
    const third = d.person('p3', 'f')
    const [a, b] = [d.person('a', 'm'), d.person('b', 'f')]
    d.kids(parents, a, b)
    const f = forceLink(forceLink(d.build(), a, third, 1), b, third, 2)
    const report = find(f, 'a', 'b')
    expect(report.relationships.map((rel) => rel.label)).toEqual(['sister'])
    expect(report.relationships[0]!.routes[0].ancestors).toHaveLength(3)
    expect(report.r).toBeCloseTo(1 / 3)
    expect(report.conflicts).toEqual([a, b].sort())
    expect(find(f, 'a', 'p3').r).toBeCloseTo(1 / 3)
  })

  test('an ancestor cycle ends the search', () => {
    const d = draw()
    const [a, b, c] = [d.person('a', 'm'), d.person('b', 'm'), d.person('c', 'm')]
    d.link(a, b)
    d.link(b, c)
    const f = forceLink(d.build(), c, a, 1)
    expect(labels(f, 'a', 'b')).toEqual(['father', 'grandson'])
    expect(find(f, 'a', 'b').r).toBeLessThanOrEqual(1)
  })

  test('the search stops at 12 generations and says so', () => {
    const d = draw()
    const line = Array.from({ length: 15 }, (_, i) => d.person(`g${i}`, 'm'))
    for (let i = 0; i < 14; i++) d.link(line[i]!, line[i + 1]!)
    const f = d.build()
    expect(labels(f, 'g0', 'g12')).toEqual([`${'great-'.repeat(10)}grandfather`])
    expect(find(f, 'g0', 'g12').truncated).toBe(true)
    expect(find(f, 'g0', 'g13').relationships[0]!.kin.type).toBe('connected')
    expect(find(f, 'g0', 'g3').generations).toEqual({ from: 12, to: 11 })
  })

  test('paths to one ancestor are capped', () => {
    const d = draw()
    // Brother-sister marriages generation after generation double the paths each time.
    let pair = [d.person('m0', 'm'), d.person('f0', 'f')]
    for (let g = 1; g <= 9; g++) {
      const next = [d.person(`m${g}`, 'm'), d.person(`f${g}`, 'f')]
      d.kids(pair, ...next)
      pair = next
    }
    const report = find(d.build(), 'm9', 'f9')
    expect(report.truncated).toBe(true)
    expect(report.r).toBeLessThanOrEqual(1)
  })

  test('a long list is cut at the closest entries, and r still counts the rest', () => {
    const f = doubleCousinsFamily()
    const report = findRelationships(indexTree(f.state), id(f, 'baraka'), id(f, 'chebet'), {
      maxRelationships: 1,
    })
    expect(report.relationships.map((rel) => rel.label)).toEqual(['first cousin'])
    expect([report.r, report.truncated]).toEqual([0.1875, true])
  })

  test('removed and unrelated people', () => {
    const f = kamauGoldenFamily()
    const removed = {
      ...f.state,
      persons: {
        ...f.state.persons,
        [id(f, 'wairimu')]: {
          ...f.state.persons[id(f, 'wairimu')]!,
          removed: { by: f.state.persons[id(f, 'wairimu')]!.createdBy, at: '2026-11-29T00:00:00Z' },
        },
      },
    }
    expect(labels({ ...f, state: removed }, 'mwangi', 'wairimu')).toEqual([])
    const d = draw()
    d.person('a', 'm')
    d.person('b', 'f')
    expect(find(d.build(), 'a', 'b').relationships).toEqual([])
  })

  test('people with no named relationship get the chain that connects them', () => {
    const f = kamauGoldenFamily()
    const [only] = find(f, 'mwangi', 'peter').relationships
    expect(only!.label).toBe('connected through other family members')
    expect(only!.routes[0].path.map((s) => s.personId)).toEqual(
      ['mwangi', 'kamau', 'njeri', 'grace', 'peter'].map((label) => id(f, label)),
    )
  })
})

describe('marriage, step, foster and guardian ties', () => {
  const family = () => {
    const d = draw()
    const [gf, gm] = [d.person('gf', 'm'), d.person('gm', 'f')]
    d.marry(gf, gm)
    const [dad, aunt] = [d.person('dad', 'm'), d.person('aunt', 'f')]
    d.kids([gf, gm], dad, aunt)
    const me = d.person('me', 'f')
    d.kids([dad], me)
    return { d, gf, gm, dad, aunt, me }
  }

  test('a marriage that ended before the child was born makes no step relationship', () => {
    const f = remarriedWidowFamily()
    // Muthoni was born after Kimani died and after Wanjiru's divorce from her father.
    expect(labels(f, 'kimani', 'muthoni')).toEqual(["wife's daughter"])
    expect(labels(f, 'muthoni', 'kimani')).toEqual(["mother's husband"])
    expect(labels(f, 'wanjiru', 'muthoni')).toEqual(["former husband's daughter"])
    expect(labels(f, 'muthoni', 'wanjiru')).toEqual(["father's former wife"])
    expect(labels(f, 'kimani', 'kamande')).toEqual(['son'])
    expect(labels(f, 'kariuki', 'kamande')).toEqual(['step-son'])
    expect(couple(f, 'wanjiru', 'muthoni').verdict).toBe('not-closely-related')
  })

  test('divorce and annulment make a tie "former"; widowhood does not', () => {
    const { d, me } = family()
    const [ex, late, annulled] = [d.person('ex', 'm'), d.person('late', 'm'), d.person('ann', 'm')]
    d.marry(me, ex, { status: 'divorced' })
    d.marry(me, late, { status: 'widowed' })
    d.marry(me, annulled, { status: 'annulled' })
    const f = d.build()
    expect(labels(f, 'me', 'ex')).toEqual(['former husband'])
    expect(labels(f, 'me', 'late')).toEqual(['husband'])
    expect(labels(f, 'dad', 'ex')).toEqual(['former son-in-law'])
    expect(labels(f, 'aunt', 'ex')).toEqual(["niece's former husband"])
    expect(labels(f, 'ex', 'aunt')).toEqual(["former wife's aunt"])
    expect(labels(f, 'ex', 'late')).toEqual(['former co-husband'])
    expect(labels(f, 'dad', 'late')).toEqual(['son-in-law'])
  })

  test('remarriage after divorce is not former', () => {
    const { d, me } = family()
    const x = d.person('x', 'm')
    d.marry(me, x, { status: 'divorced' })
    d.marry(me, x)
    expect(labels(d.build(), 'me', 'x')).toEqual(['husband'])
  })

  test('parents-in-law, in-laws and "by marriage"', () => {
    const { d, me, aunt } = family()
    const husband = d.person('husband', 'm')
    d.marry(me, husband)
    const uncle = d.person('uncle', 'm')
    d.marry(uncle, aunt)
    const f = d.build()
    expect(labels(f, 'husband', 'dad')).toEqual(['father-in-law'])
    expect(labels(f, 'dad', 'husband')).toEqual(['son-in-law'])
    expect(labels(f, 'husband', 'gm')).toEqual(["wife's grandmother"])
    expect(labels(f, 'gm', 'husband')).toEqual(["granddaughter's husband"])
    expect(labels(f, 'me', 'uncle')).toEqual(['uncle by marriage'])
    expect(labels(f, 'uncle', 'me')).toEqual(["wife's niece"])
  })

  test('informal unions are not called in-laws or step', () => {
    const { d, me, dad } = family()
    const friend = d.person('friend', 'f')
    d.marry(dad, friend, { kind: 'cohabitation' })
    const fiance = d.person('fiance', 'm')
    d.marry(me, fiance, { kind: 'engagement' })
    const f = d.build()
    expect(labels(f, 'me', 'friend')).toEqual(["father's partner"])
    expect(labels(f, 'friend', 'me')).toEqual(["partner's daughter"])
    expect(labels(f, 'me', 'fiance')).toEqual(['fiancé'])
    expect(labels(f, 'dad', 'fiance')).toEqual(["daughter's fiancé"])
    expect(labels(f, 'fiance', 'dad')).toEqual(["fiancée's father"])
  })

  test('step, foster and guardian links, and foster siblings', () => {
    const d = draw()
    const carer = d.person('carer', 'f')
    const ward = d.person('ward', 'm')
    const fostered = d.person('fostered', 'f')
    const own = d.person('own', 'm')
    const guardian = d.person('guardian', 'm')
    const stepDad = d.person('stepDad', 'm')
    d.link(own, carer)
    d.link(fostered, carer, 'foster')
    d.link(ward, guardian, 'guardian')
    d.link(own, stepDad, 'step')
    const f = d.build()
    expect(labels(f, 'fostered', 'carer')).toEqual(['foster mother'])
    expect(labels(f, 'carer', 'fostered')).toEqual(['foster daughter'])
    expect(labels(f, 'fostered', 'own')).toEqual(['foster brother'])
    expect(labels(f, 'own', 'fostered')).toEqual(['foster sister'])
    expect(labels(f, 'ward', 'guardian')).toEqual(['guardian'])
    expect(labels(f, 'guardian', 'ward')).toEqual(['ward'])
    expect(labels(f, 'own', 'stepDad')).toEqual(['step-father'])
    expect(find(f, 'fostered', 'own').r).toBe(0)
  })
})

describe('English names', () => {
  /** What B is to A when B is `down` generations below an ancestor `up` generations above A. */
  const name = (up: number, down: number, sex: Sex, half = false) =>
    englishNamer.name(
      {
        type: 'blood',
        up,
        down,
        halfness: half ? 'half' : up && down ? 'full' : 'n/a',
        adopted: false,
        unconfirmed: false,
        former: false,
      },
      { path: [], sexes: ['unknown', sex], times: 1 },
    )

  test.each<[number, number, string, string, string]>([
    [1, 0, 'father', 'mother', 'parent'],
    [2, 0, 'grandfather', 'grandmother', 'grandparent'],
    [4, 0, 'great-great-grandfather', 'great-great-grandmother', 'great-great-grandparent'],
    [0, 1, 'son', 'daughter', 'child'],
    [0, 3, 'great-grandson', 'great-granddaughter', 'great-grandchild'],
    [1, 1, 'brother', 'sister', 'sibling'],
    [2, 1, 'uncle', 'aunt', "parent's sibling"],
    [3, 1, 'great-uncle', 'great-aunt', "grandparent's sibling"],
    [4, 1, 'great-great-uncle', 'great-great-aunt', "great-grandparent's sibling"],
    [1, 2, 'nephew', 'niece', "sibling's child"],
    [1, 4, 'great-great-nephew', 'great-great-niece', "sibling's great-grandchild"],
    [2, 2, 'first cousin', 'first cousin', 'first cousin'],
    [3, 3, 'second cousin', 'second cousin', 'second cousin'],
    [
      3,
      4,
      'second cousin once removed',
      'second cousin once removed',
      'second cousin once removed',
    ],
    [
      5,
      3,
      'second cousin twice removed',
      'second cousin twice removed',
      'second cousin twice removed',
    ],
    [
      2,
      5,
      'first cousin 3 times removed',
      'first cousin 3 times removed',
      'first cousin 3 times removed',
    ],
    [12, 12, 'eleventh cousin', 'eleventh cousin', 'eleventh cousin'],
  ])('up %i, down %i', (up, down, male, female, neutral) => {
    expect([name(up, down, 'male'), name(up, down, 'female'), name(up, down, 'unknown')]).toEqual([
      male,
      female,
      neutral,
    ])
    expect(name(up, down, 'intersex')).toBe(neutral)
  })

  test('half forms', () => {
    expect(name(1, 1, 'unknown', true)).toBe('half-sibling')
    expect(name(2, 1, 'female', true)).toBe('half-aunt')
    expect(name(2, 1, 'unknown', true)).toBe("parent's half-sibling")
    expect(name(3, 1, 'male', true)).toBe('half great-uncle')
    expect(name(1, 2, 'unknown', true)).toBe("half-sibling's child")
    expect(name(3, 3, 'male', true)).toBe('half second cousin')
  })

  test('what two people are to each other', () => {
    const f = kamauGoldenFamily()
    const index = indexTree(f.state)
    const pair = (a: string, b: string) => pairName(index, find(f, a, b).relationships[0]!)
    expect(pair('mwangi', 'wairimu')).toBe('brother and sister')
    expect(pair('mwangi', 'otieno')).toBe('half-brothers')
    expect(pair('baraka', 'neema')).toBe('first cousins')
    expect(pair('zawadi', 'neema')).toBe('first cousins once removed')
    expect(pair('baraka', 'wairimu')).toBe('aunt and nephew')
    expect(pair('wairimu', 'baraka')).toBe('aunt and nephew')
    expect(pair('zawadi', 'kamau')).toBe('great-grandfather and great-granddaughter')
    expect(pair('mwangi', 'akinyi')).toBe('husband and wife')
    expect(pair('wanjiku', 'njeri')).toBe('co-wives')
    expect(pair('mwangi', 'grace')).toBe('step-siblings')
    expect(pair('mwangi', 'njeri')).toBe('step-mother and step-son')
  })

  test('Swahili and Kikuyu keys are ready for native speakers and fall back to English', () => {
    for (const draft of [SWAHILI_TERMS, KIKUYU_TERMS]) {
      expect(Object.keys(draft).sort()).toEqual([...KIN_TERM_KEYS].sort())
    }
    expect(namerFor('sw-KE')).toBe(englishNamer)
    expect(namerFor('ki')).toBe(englishNamer)
  })
})

describe('couple check', () => {
  /** Two people whose closest common ancestors are a couple `depth` generations up. */
  const cousins = (depth: number, options: { a?: PersonOptions; b?: PersonOptions } = {}) => {
    const d = draw()
    const apex = [d.person('gf', 'm'), d.person('gm', 'f')]
    for (const side of ['a', 'b'] as const) {
      let parents = apex
      for (let g = 1; g < depth; g++) {
        const next = d.person(`${side}${g}`, 'm', { birth: aboutDate(1850 + g * 25) })
        d.kids(parents, next)
        parents = [next]
      }
      const own = side === 'a' ? { sex: 'm' as const } : { sex: 'f' as const }
      d.kids(parents, d.person(side, own.sex, options[side] ?? {}))
    }
    return d.build()
  }

  test('verdict first: second cousins are related', () => {
    const result = couple(cousins(3), 'a', 'b')
    expect(result.verdict).toBe('related')
    expect(result.headline).toBe('Related: second cousins')
    expect(result.commonAncestorFound).toBe(true)
    expect(result.generations).toEqual({ first: 3, second: 3 })
  })

  test('third cousins are the last "related"; fourth cousins are not closely related', () => {
    expect(couple(cousins(4), 'a', 'b').verdict).toBe('related')
    const fourth = couple(cousins(5), 'a', 'b')
    expect([fourth.verdict, fourth.headline]).toEqual([
      'not-closely-related',
      'Not closely related',
    ])
    expect(fourth.commonAncestorFound).toBe(true)
    expect(fourth.blood[0]!.label).toBe('fourth cousin')
  })

  test('nothing found is "not closely related", with no common ancestor', () => {
    const f = kamauGoldenFamily()
    const result = couple(f, 'baraka', 'halima')
    expect(result.verdict).toBe('not-closely-related')
    expect(result.commonAncestorFound).toBe(false)
    expect(result.r).toBe(0)
    expect(result.other.map((rel) => rel.label)).toEqual(['aunt by marriage'])
  })

  test('adopted and step family is related, but not by blood', () => {
    const f = kamauGoldenFamily()
    expect(couple(f, 'mwangi', 'grace').headline).toBe('Not related by blood: step-siblings')
    expect(couple(f, 'baraka', 'tumaini').verdict).toBe('related-not-by-blood')
    expect(couple(f, 'baraka', 'baraka').verdict).toBe('same-person')
  })

  test('same clan is flagged separately from closeness', () => {
    const clan = (value: string) => ({ clan: value, birth: exactDate(2000) })
    const same = cousins(6, { a: clan("Kap'lelach"), b: clan('kaplelach ') })
    expect(couple(same, 'a', 'b').verdict).toBe('not-closely-related')
    expect(couple(same, 'a', 'b').clan).toEqual({
      status: 'same',
      first: "Kap'lelach",
      second: 'kaplelach',
    })
    const different = cousins(2, { a: clan('Talai'), b: clan('Kaplelach') })
    expect(couple(different, 'a', 'b').clan.status).toBe('different')
    const unknown = cousins(2, { a: clan('Talai') })
    expect(couple(unknown, 'a', 'b').clan).toEqual({ status: 'unknown', first: 'Talai' })
  })
})
