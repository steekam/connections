import type { Sex } from '../../records'
import type { Bond, Kinship } from '../types'
import { invertKinship, type KinshipNamer, type NamingContext } from './namer'

type Words = readonly [male: string, female: string, neutral: string]

const pick = (sex: Sex, [male, female, neutral]: Words): string =>
  sex === 'male' ? male : sex === 'female' ? female : neutral

const PARENT: Words = ['father', 'mother', 'parent']
const CHILD: Words = ['son', 'daughter', 'child']
const SIBLING: Words = ['brother', 'sister', 'sibling']
const SPOUSE: Words = ['husband', 'wife', 'spouse']
const FIANCE: Words = ['fiancé', 'fiancée', 'fiancé(e)']

const ORDINALS = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
  'eleventh',
]

const greats = (count: number): string => 'great-'.repeat(Math.max(0, count))

const halved = (term: string, half: boolean): string =>
  !half ? term : term.startsWith('great-') ? `half ${term}` : `half-${term}`

/** The blood term for someone `up` generations up and `down` generations down. */
const bloodTerm = (up: number, down: number, sex: Sex, half = false): string => {
  const neutral = sex !== 'male' && sex !== 'female'
  if (up === 0 && down === 0) return 'self'
  if (down === 0) {
    return up === 1 ? pick(sex, PARENT) : `${greats(up - 2)}grand${pick(sex, PARENT)}`
  }
  if (up === 0) {
    return down === 1 ? pick(sex, CHILD) : `${greats(down - 2)}grand${pick(sex, CHILD)}`
  }
  if (up === 1 && down === 1) return halved(pick(sex, SIBLING), half)
  if (down === 1) {
    if (neutral) return `${bloodTerm(up - 1, 0, sex)}'s ${halved('sibling', half)}`
    return halved(`${greats(up - 2)}${pick(sex, ['uncle', 'aunt', ''])}`, half)
  }
  if (up === 1) {
    if (neutral) return `${halved('sibling', half)}'s ${bloodTerm(0, down - 1, sex)}`
    return halved(`${greats(down - 2)}${pick(sex, ['nephew', 'niece', ''])}`, half)
  }
  const removed = Math.abs(up - down)
  const times = removed === 1 ? 'once' : removed === 2 ? 'twice' : `${removed} times`
  const cousin = `${ORDINALS[Math.min(up, down) - 2] ?? `${Math.min(up, down) - 1}th`} cousin`
  return `${half ? 'half ' : ''}${cousin}${removed ? ` ${times} removed` : ''}`
}

const multiple = (times: number): string =>
  times === 2 ? 'double ' : times === 3 ? 'triple ' : times > 3 ? `${times}-fold ` : ''

const qualifiers = (kin: Kinship): string =>
  [
    kin.adopted && kin.type === 'blood' ? ' (by adoption)' : '',
    kin.halfness === 'unknown' && kin.type === 'blood' ? ' (may be half)' : '',
    kin.unconfirmed ? ' (unconfirmed)' : '',
  ].join('')

const isInformal = (bond: Bond | undefined): boolean =>
  bond === 'cohabitation' || bond === 'engagement'

/** The word for a partner when it follows someone's name: "brother's wife". */
const partnerWord = (bond: Bond | undefined, sex: Sex): string =>
  bond === 'engagement'
    ? pick(sex, FIANCE)
    : bond === 'cohabitation'
      ? 'partner'
      : pick(sex, SPOUSE)

const term = (kin: Kinship, { sexes, times }: NamingContext): string => {
  const { type, up, down, bond } = kin
  const target = sexes[sexes.length - 1] ?? 'unknown'
  const former = kin.former ? 'former ' : ''
  const half = kin.halfness === 'half'
  switch (type) {
    case 'self':
      return 'self'
    case 'blood':
      return `${multiple(times)}${bloodTerm(up, down, target, half)}`
    case 'partner':
      return `${former}${bond === 'unknown' ? 'partner' : partnerWord(bond, target)}`
    case 'step': {
      if (!isInformal(bond)) {
        const word = up === 0 ? CHILD : down === 0 ? PARENT : SIBLING
        return `${former}step-${pick(target, word)}`
      }
      const link = sexes[1] ?? 'unknown'
      if (up === 0) return `${former}${partnerWord(bond, link)}'s ${pick(target, CHILD)}`
      const parent = pick(link, PARENT)
      if (down === 0) return `${parent}'s ${former}${partnerWord(bond, target)}`
      const other = partnerWord(bond, sexes[2] ?? 'unknown')
      return `${parent}'s ${former}${other}'s ${pick(target, CHILD)}`
    }
    case 'foster':
      return `foster ${pick(target, up === 0 ? CHILD : down === 0 ? PARENT : SIBLING)}`
    case 'guardian':
      return down === 0 ? 'guardian' : 'ward'
    case 'co-spouse': {
      const shared = partnerWord(bond, sexes[1] ?? 'unknown')
      if (kin.sequential) return `other ${partnerWord(bond, target)} of the same ${shared}`
      if (isInformal(bond)) return `${former}${shared}'s other partner`
      return `${former}co-${pick(target, SPOUSE)}`
    }
    case 'co-parent':
      return `child's ${pick(target, ['father', 'mother', 'other parent'])}`
    case 'connected':
      return 'connected through other family members'
    case 'in-law': {
      const nextToEnd = sexes[sexes.length - 2] ?? 'unknown'
      if (kin.marriage === 'theirs') {
        const spouse = partnerWord(bond, target)
        if (!isInformal(bond)) {
          if (up === 1 && down === 1) return `${former}${pick(target, SIBLING)}-in-law`
          if (up === 0 && down === 1) return `${former}${pick(target, CHILD)}-in-law`
          if (down === 1) return `${former}${bloodTerm(up, down, target)} by marriage`
        }
        return `${bloodTerm(up, down, nextToEnd, half)}'s ${former}${spouse}`
      }
      const link = sexes[1] ?? 'unknown'
      if (!isInformal(bond)) {
        if (up === 1 && down === 0) return `${former}${pick(target, PARENT)}-in-law`
        if (up === 1 && down === 1) return `${former}${pick(target, SIBLING)}-in-law`
      }
      return `${former}${partnerWord(bond, link)}'s ${bloodTerm(up, down, target, half)}`
    }
  }
}

const plural = (word: string): string => word.replace(/(wife)$/, 'wives').replace(/([^s])$/, '$1s')

const pairTerm = (kin: Kinship, context: NamingContext): string => {
  const { type, up, down, bond, halfness } = kin
  const { sexes, path, times } = context
  const first = sexes[0] ?? 'unknown'
  const last = sexes[sexes.length - 1] ?? 'unknown'
  const former = kin.former ? 'former ' : ''
  const half = halfness === 'half'
  const mixed = [first, last].sort().join() === 'female,male'
  if (type === 'self') return 'the same person'
  if (type === 'connected') return 'connected through other family members'
  if (type === 'co-spouse' && kin.sequential) return 'married to the same person at different times'
  if (type === 'partner') {
    if (bond === 'engagement') return `${former}engaged couple`
    if (bond !== 'marriage') return `${former}partners`
    return `${former}${mixed ? 'husband and wife' : 'spouses'}`
  }
  if (type === 'blood' && up === 1 && down === 1) {
    if (first === last) return halved(plural(pick(first, SIBLING)), half)
    return mixed
      ? `${halved('brother', half)} and ${halved('sister', half)}`
      : halved('siblings', half)
  }
  if (type === 'blood' && up >= 2 && down >= 2) {
    return `${multiple(times)}${bloodTerm(up, down, 'unknown', half).replace('cousin', 'cousins')}`
  }
  if (type === 'step' && up === 1 && down === 1 && !isInformal(bond)) {
    return `${former}step-${first === last ? plural(pick(first, SIBLING)) : 'siblings'}`
  }
  if (type === 'foster' && up === 1 && down === 1) return 'foster siblings'
  if (type === 'co-spouse' && !isInformal(bond) && first === last) {
    return `${former}co-${plural(pick(first, SPOUSE))}`
  }
  // Different words for each end: name the older generation first.
  const back: NamingContext = { path: [...path].reverse(), sexes: [...sexes].reverse(), times }
  const mine = term(invertKinship(kin), back)
  const theirs = term(kin, context)
  return up < down ? `${mine} and ${theirs}` : `${theirs} and ${mine}`
}

export const englishNamer: KinshipNamer = {
  locale: 'en',
  name: (kin, context) => `${term(kin, context)}${qualifiers(kin)}`,
  pair: (kin, context) => `${pairTerm(kin, context)}${qualifiers(kin)}`,
}
