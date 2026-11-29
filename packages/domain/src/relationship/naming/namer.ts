import type { Sex } from '../../records'
import type { Kinship, PathStep } from '../types'

/**
 * Everything a namer may need besides the structure. Classificatory systems pick words by the
 * sex of the people in between (father's brother and mother's brother differ), so the whole
 * path is here; `personId`s let a namer look up birth order.
 */
export interface NamingContext {
  /** From A to B. */
  path: readonly PathStep[]
  /** The sex of each person on `path`. */
  sexes: readonly Sex[]
  /** Independent routes with this same name: 2 for double cousins. */
  times: number
}

export interface KinshipNamer {
  locale: string
  /** What B is to A: "second cousin once removed". */
  name: (kin: Kinship, context: NamingContext) => string
  /** What the two are to each other: "second cousins once removed". */
  pair: (kin: Kinship, context: NamingContext) => string
}

/** The concepts a language must have words for. */
export const KIN_TERM_KEYS = [
  'self',
  'partner',
  'parent',
  'grandparent',
  'child',
  'grandchild',
  'sibling',
  'parents-sibling',
  'siblings-child',
  'cousin',
  'co-spouse',
  'co-parent',
  'step-parent',
  'step-child',
  'step-sibling',
  'foster-parent',
  'foster-child',
  'foster-sibling',
  'guardian',
  'ward',
  'parent-in-law',
  'child-in-law',
  'sibling-in-law',
  'relatives-partner',
  'partners-relative',
  'connected',
] as const

export type KinTermKey = (typeof KIN_TERM_KEYS)[number]

/** The concept behind a kinship. Degree, removal, sex and "half" come from the Kinship itself. */
export const kinTermKey = ({ type, up, down, marriage }: Kinship): KinTermKey => {
  switch (type) {
    case 'self':
    case 'partner':
    case 'co-spouse':
    case 'co-parent':
    case 'connected':
      return type
    case 'guardian':
      return down === 0 ? 'guardian' : 'ward'
    case 'step':
    case 'foster':
      return up === 0 ? `${type}-child` : down === 0 ? `${type}-parent` : `${type}-sibling`
    case 'in-law':
      if (up === 1 && down === 1) return 'sibling-in-law'
      if (marriage === 'yours' && up === 1 && down === 0) return 'parent-in-law'
      if (marriage === 'theirs' && up === 0 && down === 1) return 'child-in-law'
      return marriage === 'theirs' ? 'relatives-partner' : 'partners-relative'
    case 'blood':
      if (down === 0) return up === 1 ? 'parent' : 'grandparent'
      if (up === 0) return down === 1 ? 'child' : 'grandchild'
      if (up === 1) return down === 1 ? 'sibling' : 'siblings-child'
      return down === 1 ? 'parents-sibling' : 'cousin'
  }
}

/** The same relationship seen from the other end. */
export const invertKinship = (kin: Kinship): Kinship => ({
  ...kin,
  up: kin.down,
  down: kin.up,
  ...(kin.marriage ? { marriage: kin.marriage === 'theirs' ? 'yours' : 'theirs' } : {}),
})
