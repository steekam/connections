/**
 * The invented family on the landing page: Okello, his wives Akoth, Anyango and Awino, and four
 * generations. Achieng, who keeps the record, and Brian are half second cousins.
 */
import { aboutDate, exactDate, type FuzzyDate, type Sex } from '@tawi/domain'
import { familyBuilder, type Fixture } from '@tawi/domain/fixtures'

type Person = [label: string, given: string, family: string, sex: Sex, born: FuzzyDate]

export const landingFamily = (): Fixture => {
  const b = familyBuilder('Achieng’s family', 1409)
  const add = ([label, given, family, sex, birth]: Person, clan = 'Kakello', death?: FuzzyDate) =>
    b.person(label, { given, family }, { sex, birth, clan, ...(death ? { death } : {}) })
  const marry = (label: string, husband: string, wife: string, rank = 1) => {
    const people = b.build().people
    return b.union(label, people[husband]!, people[wife]!, {
      kind: 'marriage-customary',
      status: 'unknown',
      rankForA: rank,
    })
  }
  const children = (union: ReturnType<typeof b.union>, people: [Person, string?, FuzzyDate?][]) => {
    for (const [person, clan, death] of people) b.childOf(add(person, clan, death), union)
  }

  add(['okello', 'Okello', 'Odongo', 'male', aboutDate(1918)], 'Kakello', exactDate(1991))
  add(['akoth', 'Akoth', 'Okello', 'female', aboutDate(1924)], 'Kanyada', exactDate(2009))
  add(['anyango', 'Anyango', 'Okello', 'female', aboutDate(1931)], 'Karachuonyo', exactDate(2017))
  add(['awino', 'Awino', 'Okello', 'female', aboutDate(1944)], 'Kagan')

  const first = marry('first', 'okello', 'akoth', 1)
  const second = marry('second', 'okello', 'anyango', 2)
  const third = marry('third', 'okello', 'awino', 3)

  children(first, [
    [['otieno', 'Otieno', 'Okello', 'male', aboutDate(1946)], 'Kakello', exactDate(2015)],
    [['adhiambo', 'Adhiambo', 'Okello', 'female', aboutDate(1950)]],
  ])
  children(second, [
    [['atieno', 'Atieno', 'Okello', 'female', aboutDate(1953)]],
    [['omondi', 'Omondi', 'Okello', 'male', exactDate(1958)]],
  ])
  children(third, [
    [['ouma', 'Ouma', 'Okello', 'male', exactDate(1966)]],
    [['akinyi', 'Akinyi', 'Okello', 'female', exactDate(1969)]],
  ])

  // No partners recorded for Otieno or Atieno: each house then stays one card wide on the tree.
  const only = (parent: string, child: Person, clan: string) => {
    const people = b.build().people
    b.link(add(child, clan), people[parent]!)
  }
  only('otieno', ['odhiambo', 'Odhiambo', 'Okello', 'male', exactDate(1971)], 'Kakello')
  only('atieno', ['apiyo', 'Apiyo', 'Were', 'female', exactDate(1976)], 'Kanyamwa')

  add(['nekesa', 'Nekesa', 'Okello', 'female', exactDate(1974)], 'Bukusu')
  children(marry('odhiambo-nekesa', 'odhiambo', 'nekesa'), [
    [['achieng', 'Achieng', 'Okello', 'female', exactDate(1997)]],
    [['kevin', 'Kevin', 'Okello', 'male', exactDate(2001)]],
  ])

  add(['owino', 'Peter', 'Owino', 'male', exactDate(1972)], 'Kagan')
  children(marry('owino-apiyo', 'owino', 'apiyo'), [
    [['brian', 'Brian', 'Owino', 'male', exactDate(1999)], 'Kagan'],
  ])

  return b.build()
}
