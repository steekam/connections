import { describe, expect, test } from 'vitest'
import { indexTree, partnersOf, validateTree } from '../src/index'
import { FIXTURE_AS_OF, handBuiltFamilies, syntheticTree } from '../src/fixtures'

describe('fixtures', () => {
  test.each(Object.entries(handBuiltFamilies))('%s has no review issues', (_, make) => {
    expect(validateTree(make().state, { asOf: FIXTURE_AS_OF })).toEqual([])
  })

  test('fixtures are deterministic', () => {
    expect(handBuiltFamilies.polygamous()).toEqual(handBuiltFamilies.polygamous())
    expect(syntheticTree({ persons: 300 })).toEqual(syntheticTree({ persons: 300 }))
  })

  test('the synthetic tree has exactly 5,000 people, polygamous unions, and no review issues', () => {
    const { state, people } = syntheticTree()
    const persons = Object.values(state.persons)
    expect(persons).toHaveLength(5000)
    expect(validateTree(state, { asOf: FIXTURE_AS_OF })).toEqual([])
    const index = indexTree(state)
    const polygamous = persons.filter((p) => partnersOf(index, p.id).length >= 2)
    expect(polygamous.length).toBeGreaterThan(10)
    expect(persons.some((p) => p.isPlaceholder)).toBe(true)
    expect(Object.values(state.parentLinks).some((l) => l.type === 'adopted')).toBe(true)
    expect(people['root']).toBeDefined()
  })

  test('the generator honours size and seed', () => {
    expect(Object.keys(syntheticTree({ persons: 50 }).state.persons)).toHaveLength(50)
    expect(syntheticTree({ persons: 100, seed: 1 })).not.toEqual(
      syntheticTree({ persons: 100, seed: 2 }),
    )
  })
})
