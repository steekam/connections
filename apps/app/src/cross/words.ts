/** The words the cross-family screens use for people in other families and for link standings. */
import { personDetails, type LinkStanding, type PersonRef } from '@tawi/domain'
import { lifeYears } from '../data/format'
import { nameOf } from '../data/words'
import { readableTrees } from './state'

const treeOf = (treeId: string) => readableTrees().find((t) => t.treeId === treeId)

export const familyTitle = (treeId: string): string => treeOf(treeId)?.title ?? 'Another family'

export const refName = (ref: PersonRef): string => {
  const tree = treeOf(ref.treeId)
  return tree ? nameOf(tree.state, ref.personId) : 'Someone'
}

/** "1950–2010 · Mwangi family" */
export const refLine = (ref: PersonRef): string => {
  const tree = treeOf(ref.treeId)
  const years = tree ? lifeYears(personDetails(tree.state, ref.personId)) : ''
  return [years, familyTitle(ref.treeId)].filter(Boolean).join(' · ')
}

export const STANDING_WORDS: Record<LinkStanding, string> = {
  confirmed: 'Both families agreed',
  'one-family': 'One family agreed. The other has not answered yet',
  disputed: 'One family agreed and the other said no',
  waiting: 'Waiting for both families',
  declined: 'A family said no',
  cancelled: 'Taken back',
}
