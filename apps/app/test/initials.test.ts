import { expect, test } from 'vitest'
import { initials } from '../src/ui/initials'

test.each([
  ['Wanjiku', 'WA'],
  ['Grace Adongo', 'GA'],
  ['Kamau wa Njoroge', 'KN'],
  ['Kiprop arap Moi', 'KM'],
  ['  ', '?'],
  ['Ĩrũngũ', 'ĨR'],
])('initials of %j are %s', (name, expected) => {
  expect(initials(name)).toBe(expected)
})
