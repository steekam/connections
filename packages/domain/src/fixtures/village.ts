import { seededIds, type PersonId, type UnionId } from '../ids'
import type { ParentLink, Person, TreeState, Union } from '../records'
import { emptyTree } from '../tree'
import { FIXTURE_ACCOUNT, FIXTURE_INSTANT } from './builder'

/** Generations in each village: four deep ones and a young one. */
const GENERATIONS = [12, 12, 12, 12, 2]
const SIZE = 20

export interface VillageTree {
  state: TreeState
  /** `villages[v][g]`: the people of one generation of one village, oldest generation first. */
  villages: PersonId[][][]
}

/**
 * The finder's worst case: villages of 20 per generation that marry only among themselves, so
 * after a few generations everyone descends from everyone in the first one by thousands of paths.
 * 1,000 people.
 */
export const villageTree = (): VillageTree => {
  const ids = seededIds(41)
  const persons: Record<PersonId, Person> = {}
  const unions: Record<UnionId, Union> = {}
  const parentLinks: Record<string, ParentLink> = {}

  const makePerson = (male: boolean): PersonId => {
    const id = ids.next('person')
    const nameId = ids.next('name')
    persons[id] = {
      id,
      names: { [nameId]: { kind: 'birth', parts: [{ type: 'given', value: 'Kamau' }] } },
      primaryNameId: nameId,
      sex: male ? 'male' : 'female',
      lifeStatus: 'unknown',
      events: {},
      facts: {},
      mediaRefs: {},
      citations: [],
      isPlaceholder: false,
      createdBy: FIXTURE_ACCOUNT,
      createdAt: FIXTURE_INSTANT,
    }
    return id
  }

  const villages = GENERATIONS.map((generations) => {
    const rows = [Array.from({ length: SIZE }, (_, i) => makePerson(i % 2 === 0))]
    while (rows.length < generations) {
      const previous = rows[rows.length - 1]!
      const next: PersonId[] = []
      for (let couple = 0; couple < SIZE / 2; couple++) {
        // Shift the wives each generation so brothers and sisters do not marry.
        const father = previous[couple * 2]!
        const mother = previous[((couple + 1 + (rows.length % 3)) % (SIZE / 2)) * 2 + 1]!
        const unionId = ids.next('union')
        unions[unionId] = {
          id: unionId,
          partnerA: father,
          partnerB: mother,
          kind: 'marriage-customary',
          status: 'ongoing',
          citations: [],
        }
        for (let child = 0; child < 2; child++) {
          const childId = makePerson((couple + child) % 2 === 0)
          next.push(childId)
          for (const parentId of [father, mother]) {
            const id = ids.next('parentLink')
            parentLinks[id] = {
              id,
              childId,
              parentId,
              type: 'biological',
              confidence: 'confirmed',
              citations: [],
              unionId,
            }
          }
        }
      }
      // Men at even places, women at odd ones, so the next generation can pair up.
      const men = next.filter((id) => persons[id]!.sex === 'male')
      const women = next.filter((id) => persons[id]!.sex === 'female')
      rows.push(men.flatMap((man, i) => [man, women[i]!]))
    }
    return rows
  })

  const state: TreeState = { ...emptyTree('Village'), persons, unions, parentLinks }
  return { state, villages }
}
