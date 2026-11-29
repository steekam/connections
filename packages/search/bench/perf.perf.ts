/**
 * Timings and index sizes for synthetic trees of 5,000 and 50,000 people.
 * Run with `pnpm --filter @tawi/search bench`.
 */
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { gzipSync } from 'node:zlib'
import { seededIds, type PersonId, type TreeId, type TreeState } from '@tawi/domain'
import { syntheticTree } from '@tawi/domain/fixtures'
import { it } from 'vitest'
import { createSearchIndex, loadSearchIndex } from '../src'

const TREE = seededIds(1).next('tree') satisfies TreeId

const QUERIES = [
  'Wanjiru',
  'wanjru',
  'Ocheing',
  'Kamao',
  'Mohammed',
  'Mary',
  'K',
  'Ka',
  'Wan',
  'Wanjiru Kamau',
  'Kamau wa Njoroge',
  'Achieng Otieno 1950',
  'Mzee Ochieng',
  'Nyeri',
  'Kakello',
  'Zzzzzz',
]

const SYLLABLES = [
  'ka',
  'ma',
  'wa',
  'nji',
  'ru',
  'o',
  'chi',
  'eng',
  'ti',
  'mwa',
  'ngi',
  'ki',
  'pro',
  'tich',
  'ne',
  'ya',
  'be',
  'lo',
  'shu',
  'de',
]

/**
 * syntheticTree draws from a few dozen names without accents. This gives half the people a name of
 * their own, some with accents, so the term dictionary is as large as a real family's or larger.
 */
const diverse = (state: TreeState): TreeState => {
  const random = seededIds(99).random
  const syllable = () => SYLLABLES[Math.floor(random() * SYLLABLES.length)] as string
  const persons = { ...state.persons }
  for (const [id, person] of Object.entries(persons)) {
    const nameId = person.primaryNameId
    const name = nameId ? person.names[nameId] : undefined
    if (!nameId || !name || random() < 0.5) continue
    const given = syllable() + syllable() + syllable()
    persons[id as PersonId] = {
      ...person,
      names: {
        ...person.names,
        [nameId]: {
          ...name,
          parts: name.parts.map((part) =>
            part.type === 'given' ? { ...part, value: random() < 0.2 ? `${given}ũ` : given } : part,
          ),
        },
      },
    }
  }
  return { ...state, persons }
}

setFlagsFromString('--expose-gc')
const collectGarbage = runInNewContext('gc') as () => void

const heap = (): number => {
  collectGarbage()
  return process.memoryUsage().heapUsed
}

const time = <T>(run: () => T): [T, number] => {
  const start = performance.now()
  const value = run()
  return [value, performance.now() - start]
}

const ms = (value: number): string => `${value.toFixed(value < 10 ? 1 : 0)} ms`
const mb = (bytes: number): string => `${(bytes / 1e6).toFixed(2)} MB`

const measure = (label: string, state: TreeState): void => {
  const before = heap()
  const index = createSearchIndex()
  const [, build] = time(() => index.setTree(TREE, state))
  const used = heap() - before
  const [json, save] = time(() => JSON.stringify(index))
  const [loaded, load] = time(() => loadSearchIndex(json))
  if (!loaded) throw new Error('load failed')

  // What a fresh read of the sync document looks like: equal records, all new objects.
  const copy = structuredClone(state)
  const [, unchanged] = time(() => index.setTree(TREE, copy))
  const [id, person] = Object.entries(state.persons).find(([, p]) => p.primaryNameId)!
  const renamed: TreeState = {
    ...state,
    persons: {
      ...state.persons,
      [id]: {
        ...person,
        names: {
          [person.primaryNameId!]: { kind: 'birth', parts: [{ type: 'given', value: 'Zuri' }] },
        },
      },
    },
  }
  const [changes, update] = time(() => index.setTree(TREE, renamed))

  for (const query of QUERIES) index.search(query)
  const timings = QUERIES.map((query) => {
    const runs = Array.from({ length: 15 }, () => time(() => index.search(query))[1]).sort(
      (a, b) => a - b,
    )
    return { query, median: runs[7]!, worst: runs[14]!, hits: index.search(query).length }
  })
  const sorted = timings.map((t) => t.median).sort((a, b) => a - b)

  console.log(
    [
      `\n== ${label}: ${index.size} people, ${index.termCount} terms and keys`,
      `build ${ms(build)} · save ${ms(save)} · load ${ms(load)}`,
      `heap ${mb(used)}`,
      `size ${mb(Buffer.byteLength(json))} (${mb(gzipSync(json).length)} gzipped)`,
      `setTree unchanged ${ms(unchanged)} · after one rename ${ms(update)} (${changes.updated} re-indexed)`,
      `query median of medians ${ms(sorted[sorted.length >> 1]!)} · slowest median ${ms(sorted.at(-1)!)}`,
      ...timings.map(
        (t) =>
          `  ${t.query.padEnd(22)} ${ms(t.median).padStart(8)}  worst ${ms(t.worst).padStart(8)}  ${t.hits} hits`,
      ),
    ].join('\n'),
  )
}

it.each([5_000, 50_000])('%i people', (persons) => {
  const { state } = syntheticTree({ persons })
  measure('syntheticTree', state)
  measure('syntheticTree with diverse names', diverse(state))
})
