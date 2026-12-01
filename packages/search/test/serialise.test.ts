import { addPerson, createPlaceholder, emptyTree, seededIds } from '@tawi/domain'
import { FIXTURE_ACCOUNT, FIXTURE_INSTANT } from '@tawi/domain/fixtures'
import { Result } from 'effect'
import { describe, expect, it } from 'vitest'
import { createSearchIndex, INDEX_VERSION, loadSearchIndex } from '../src'
import { corpus } from './corpus'
import { TREE, treeOf } from './helpers'

describe('saving and loading', () => {
  const { index } = corpus()

  it('gives the same results after a round trip through a string or an object', () => {
    for (const data of [JSON.stringify(index), index.toJSON()]) {
      const loaded = loadSearchIndex(data)!
      expect(loaded.size).toBe(index.size)
      for (const query of ['Wanjiru', 'Mohammed', 'Kamau Njoroge', 'Ng’ang’a 1940', 'Kip']) {
        expect(loaded.search(query)).toEqual(index.search(query))
      }
    }
  })

  it('refuses another version or other data', () => {
    expect(loadSearchIndex({ ...index.toJSON(), version: INDEX_VERSION + 1 })).toBeUndefined()
    expect(loadSearchIndex('{"hello":1}')).toBeUndefined()
    expect(loadSearchIndex(null)).toBeUndefined()
  })
})

describe('edge cases', () => {
  const stamp = { createdBy: FIXTURE_ACCOUNT, createdAt: FIXTURE_INSTANT }

  it('skips placeholders', () => {
    const added = addPerson(emptyTree('t'), createPlaceholder(stamp, seededIds(3)))
    if (Result.isFailure(added)) throw new Error('refused')
    const index = createSearchIndex()
    index.setTree(TREE, added.success)
    expect(index.size).toBe(0)
    expect(index.search('Unknown')).toEqual([])
  })

  it('copes with names that are also JavaScript property names', () => {
    const { state } = treeOf({
      a: { given: 'constructor', family: 'toString' },
      b: { given: '__proto__', family: 'valueOf' },
    }).build()
    const index = createSearchIndex()
    index.setTree(TREE, state)
    expect(index.search('constructor')).toHaveLength(1)
    expect(index.search('proto')).toHaveLength(1)
    index.removeTree(TREE)
    expect(index.termCount).toBe(0)
  })

  it('searches other scripts, with a transliterator when one is given', () => {
    const { state } = treeOf({ a: { given: 'አበበ' } }).build()
    const plain = createSearchIndex()
    plain.setTree(TREE, state)
    expect(plain.search('አበበ')).toHaveLength(1)
    expect(plain.search('Abebe')).toEqual([])
    const transliterate = (text: string) => text.replace('አበበ', 'abebe')
    const latin = createSearchIndex({ transliterate })
    latin.setTree(TREE, state)
    expect(latin.search('Abebe')).toHaveLength(1)
    expect(loadSearchIndex(JSON.stringify(latin), { transliterate })!.search('Abebe')).toHaveLength(
      1,
    )
  })

  it('reads years of other calendars as Gregorian years', () => {
    const { state } = treeOf({
      a: {
        given: 'Tesfaye',
        birth: { kind: 'exact', calendar: 'ethiopian', start: { y: 1952, m: 5, d: 1 } },
      },
    }).build()
    const index = createSearchIndex()
    index.setTree(TREE, state)
    expect(index.search('Tesfaye 1960')[0]?.partial).toBe(false)
  })
})
