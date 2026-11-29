import { expect, test } from 'vitest'
import { displayName, findRelationships, indexTree, type PersonId } from '../src/index'
import { handBuiltFamilies } from '../src/fixtures'

/**
 * The wording a person who knows such families should check (roadmap WP-04). Each line reads
 * "B is A's …". After a deliberate wording change run `vitest run -u` and review the diff.
 */
const PAIRS: Record<keyof typeof handBuiltFamilies, [string, string][]> = {
  kamauGolden: [
    ['mwangi', 'wanjiku'],
    ['mwangi', 'wairimu'],
    ['mwangi', 'otieno'],
    ['mwangi', 'grace'],
    ['mwangi', 'njeri'],
    ['mwangi', 'tumaini'],
    ['wanjiku', 'njeri'],
    ['wanjiku', 'otieno'],
    ['baraka', 'chebet'],
    ['baraka', 'juma'],
    ['baraka', 'njeri'],
    ['baraka', 'otieno'],
    ['baraka', 'tumaini'],
    ['zawadi', 'neema'],
    ['zawadi', 'kamau'],
    ['zawadi', 'otieno'],
    ['akinyi', 'wairimu'],
    ['akinyi', 'neema'],
    ['juma', 'wanjiku'],
  ],
  doubleCousins: [
    ['baraka', 'chebet'],
    ['baraka', 'gitau'],
    ['mwangi', 'atieno'],
    ['wanjiku', 'chebet'],
  ],
  polygamous: [
    ['otieno', 'omondi'],
    ['akoth', 'anyango'],
    ['omondi', 'akoth'],
    ['brian', 'achieng'],
    ['otieno', 'adhiambo'],
  ],
  adoption: [
    ['akinyi', 'nafula'],
    ['akinyi', 'mary'],
    ['akinyi', 'sifuna'],
    ['akinyi', 'wekesa'],
  ],
  unknownFather: [
    ['wangari', 'kariuki'],
    ['njoki', 'kariuki'],
  ],
  remarriedWidow: [
    ['kimani', 'kariuki'],
    ['wanjiru', 'njambi'],
    ['kamande', 'muthoni'],
    ['kamande', 'nyambura'],
    ['nyambura', 'njambi'],
    ['wanjiru', 'muthoni'],
  ],
}

test('golden kinship labels', async () => {
  const lines: string[] = []
  for (const [family, pairs] of Object.entries(PAIRS)) {
    const f = handBuiltFamilies[family as keyof typeof handBuiltFamilies]()
    const index = indexTree(f.state)
    lines.push(`## ${family}`)
    for (const [a, b] of pairs) {
      const [from, to] = [a, b].map((label): PersonId => f.people[label]!)
      const names = [from!, to!].map((id) => displayName(index.person(id)!))
      const report = findRelationships(index, from!, to!)
      const said = report.relationships.map((rel) => rel.label).join('; also ')
      lines.push(`${names[1]} is ${names[0]}'s: ${said || '(no connection)'}`)
    }
  }
  await expect(`${lines.join('\n')}\n`).toMatchFileSnapshot('golden/kinship-labels.txt')
})
