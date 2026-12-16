/** The invented family the Help guides show: Amina, her husband Kipchumba, and his second wife Grace. */
import { exactDate } from '@tawi/domain'
import { familyBuilder, type Fixture } from '@tawi/domain/fixtures'

/** Before Grace is added, when the guide adds her as a second wife, `withGrace` is false. */
export const guideFamily = (withGrace = true): Fixture => {
  const b = familyBuilder('Amina’s family', 701)
  const kipchumba = b.person(
    'kipchumba',
    { given: 'Kipchumba', family: 'Kiptoo' },
    { sex: 'male', birth: exactDate(1962) },
  )
  const amina = b.person(
    'amina',
    { given: 'Amina', family: 'Kiptoo' },
    { sex: 'female', birth: exactDate(1968), clan: 'Kakello' },
  )
  const first = b.union('first', kipchumba, amina, {
    kind: 'marriage-customary',
    status: 'ongoing',
    rankForA: 1,
  })
  const children = (
    union: ReturnType<typeof b.union>,
    people: [string, string, string, 'male' | 'female', number][],
  ) => {
    for (const [label, given, family, sex, year] of people) {
      b.childOf(b.person(label, { given, family }, { sex, birth: exactDate(year) }), union)
    }
  }
  children(first, [
    ['faith', 'Faith', 'Kiptoo', 'female', 1994],
    ['brian', 'Brian', 'Kiptoo', 'male', 1997],
  ])
  if (withGrace) {
    const grace = b.person(
      'grace',
      { given: 'Grace', family: 'Chebet' },
      { sex: 'female', birth: exactDate(1975) },
    )
    const second = b.union('second', kipchumba, grace, {
      kind: 'marriage-customary',
      status: 'ongoing',
      rankForA: 2,
    })
    children(second, [['mercy', 'Mercy', 'Chebet', 'female', 2001]])
  }
  return b.build()
}
