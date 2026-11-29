import { aboutDate, exactDate } from '@tawi/domain'
import { describe, expect, it } from 'vitest'
import { createSearchIndex, DEFAULT_LIMIT } from '../src'
import { bornIn, labelled, OTHER_TREE, TREE, treeOf, type People } from './helpers'

const rank = (people: People) => {
  const { state, people: ids } = treeOf(people).build()
  return labelled(state, ids)
}

describe('ranking order', () => {
  const tiers = rank({
    fuzzy: { given: 'Kamar' },
    phonetic: { given: 'Kamao' },
    prefix: { given: 'Kamauni' },
    exact: { given: 'Kamau' },
  })

  it('puts exact before prefix before phonetic before fuzzy', () => {
    expect(tiers.labels('Kamau')).toEqual(['exact', 'prefix', 'phonetic', 'fuzzy'])
    expect(tiers.search('Kamau').map((hit) => hit.match)).toEqual([
      'exact',
      'prefix',
      'phonetic',
      'fuzzy',
    ])
  })

  it('treats a name that differs only in accents as exact', () => {
    const { search } = rank({ accented: { given: 'Wanjirũ' } })
    expect(search('Wanjiru')[0]?.match).toBe('exact')
  })

  it('orders phonetic matches: spelling variant, then same name, then loose sound', () => {
    const { labels } = rank({
      sound: { given: 'Mohmd' },
      sameName: { given: 'Mamadou' },
      spelling: { given: 'Mohamet', family: 'Muhammed' },
      variant: { given: 'Mohammedh' },
    })
    expect(labels('Mohammed').slice(0, 2)).toEqual(['variant', 'sameName'])
  })

  it('puts one typo before two', () => {
    const { labels } = rank({ two: { given: 'Wekaso' }, one: { given: 'Wekasa' } })
    expect(labels('Wekesa')).toEqual(['one', 'two'])
  })

  it('ranks by the weakest word, so no exact word makes up for a fuzzy one', () => {
    const { labels } = rank({
      oneFuzzy: { given: 'Wanjiru', family: 'Kamar' },
      bothPrefix: { given: 'Wanjiruh', family: 'Kamauni' },
      bothExact: { given: 'Wanjiru', family: 'Kamau' },
    })
    expect(labels('Wanjiru Kamau')).toEqual(['bothExact', 'bothPrefix', 'oneFuzzy'])
  })

  it('hides partial matches when somebody matches every word', () => {
    const { search } = rank({
      full: { given: 'Akinyi', family: 'Ouma' },
      half: { given: 'Akinyi', family: 'Were' },
    })
    expect(search('Akinyi Ouma').map((h) => [h.label, h.partial])).toEqual([['full', false]])
  })

  it('returns partial matches when nobody matches every word', () => {
    const { search } = rank({ half: { given: 'Akinyi', family: 'Were' } })
    expect(search('Akinyi Zzzz').map((h) => [h.label, h.partial])).toEqual([['half', true]])
  })

  it('puts a name before a clan, a place and a parent, all else equal', () => {
    const builder = treeOf({
      byPlace: { given: 'Amina', family: 'Soi' },
      byClan: { given: 'Amina', family: 'Rono', clan: 'Talai' },
      byParent: { given: 'Amina', family: 'Koech' },
      byName: { given: 'Amina', family: 'Talai' },
      father: { given: 'Talai' },
    })
    const { people } = builder.build()
    builder.link(people['byParent']!, people['father']!)
    const state = bornIn(builder.build().state, people['byPlace']!, ['Talai'])
    const { search } = labelled(state, people)
    expect(search('Amina Talai').map((h) => [h.label, h.matched[1]?.field])).toEqual([
      ['byName', 'name'],
      ['byClan', 'clan'],
      ['byPlace', 'place'],
      ['byParent', 'relative'],
    ])
  })

  it('puts the stated birth year before a year inside "about"', () => {
    const { labels } = rank({
      about: { given: 'Njeri', birth: aboutDate(1942) },
      exact: { given: 'Njeri', birth: exactDate(1940) },
    })
    expect(labels('Njeri 1940')).toEqual(['exact', 'about'])
  })

  it('raises people who also match the optional words', () => {
    const { labels } = rank({
      other: { given: 'Moi', family: 'Daniel' },
      arap: { given: 'Daniel', family: 'arap Moi' },
    })
    expect(labels('arap Moi')).toEqual(['arap', 'other'])
  })

  it('does not let an optional word favour names that merely start with it', () => {
    const { search } = rank({
      b: { given: 'Kamau', family: 'Waweru' },
      a: { given: 'Kamau', family: 'Otieno' },
    })
    expect(search('Kamau wa').map((h) => [h.label, h.matched.length])).toEqual([
      ['a', 1],
      ['b', 1],
    ])
  })

  it('treats a lone particle as a name', () => {
    const { labels } = rank({ ben: { given: 'Ben' } })
    expect(labels('Ben')).toEqual(['ben'])
  })

  it('orders equal matches alphabetically', () => {
    const { labels } = rank({
      c: { given: 'Otieno', family: 'Were' },
      a: { given: 'Otieno', family: 'Achola' },
      b: { given: 'Otieno', family: 'Ouko' },
    })
    expect(labels('Otieno')).toEqual(['a', 'b', 'c'])
  })
})

describe('boost hook', () => {
  const { state, people } = treeOf({
    far: { given: 'Chebet', family: 'Aaa' },
    near: { given: 'Chebet', family: 'Zzz' },
    weaker: { given: 'Chebett' },
  }).build()
  const { labels } = labelled(state, people)
  const closeness: Record<string, number> = { [people['near']!]: 5, [people['weaker']!]: 100 }

  it('orders equally good matches without changing which tier wins', () => {
    expect(labels('Chebet')).toEqual(['far', 'near', 'weaker'])
    expect(labels('Chebet', { boost: ({ personId }) => closeness[personId] ?? 0 })).toEqual([
      'near',
      'far',
      'weaker',
    ])
  })

  it('receives the tree and person', () => {
    const seen: string[] = []
    labels('Chebet', {
      boost: ({ treeId, personId }) => {
        seen.push(`${treeId}:${personId}`)
        return 0
      },
    })
    expect(seen.sort()).toEqual(
      Object.values(people)
        .map((id) => `${TREE}:${id}`)
        .sort(),
    )
  })
})

describe('several trees', () => {
  const first = treeOf({ a: { given: 'Nafula' } }, 1).build()
  const second = treeOf({ a: { given: 'Nafula' } }, 1).build()
  const index = createSearchIndex()
  index.setTree(TREE, first.state)
  index.setTree(OTHER_TREE, second.state)

  it('returns one hit per tree, even for the same person id', () => {
    expect(
      index
        .search('Nafula')
        .map((hit) => hit.treeId)
        .sort(),
    ).toEqual([TREE, OTHER_TREE].sort())
  })

  it('can search some trees only', () => {
    expect(index.search('Nafula', { treeIds: [OTHER_TREE] }).map((h) => h.treeId)).toEqual([
      OTHER_TREE,
    ])
  })

  it('returns the head of the full ranking when limited', () => {
    const { index: mixed } = rank(
      Object.fromEntries(
        Array.from({ length: 60 }, (_, i) => [
          `p${i}`,
          { given: ['Mutua', 'Mutuah', 'Mutuku', 'Mutwa', 'Mutu', 'Muthoni'][(i * 7) % 6] },
        ]),
      ),
    )
    const all = mixed.search('Mutua', { limit: 1000 })
    for (const limit of [0, 1, 7, 33]) {
      expect(mixed.search('Mutua', { limit })).toEqual(all.slice(0, limit))
    }
  })

  it('limits the number of hits', () => {
    const people: People = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [`p${i}`, { given: 'Mutua' }]),
    )
    const { index: many } = rank(people)
    expect(many.search('Mutua')).toHaveLength(DEFAULT_LIMIT)
    expect(many.search('Mutua', { limit: 25 })).toHaveLength(25)
  })
})
