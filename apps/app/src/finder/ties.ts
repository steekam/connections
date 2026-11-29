import { findRelationships, type PersonId, type TreeIndex } from '@tawi/domain'

/** What `id` is to `meId`: "you", "your grandmother". Empty when the tree shows no tie. */
export const relationToMe = (index: TreeIndex, meId: PersonId, id: PersonId): string => {
  if (!index.person(meId)) return ''
  if (meId === id) return 'you'
  const [closest] = findRelationships(index, meId, id, { maxRelationships: 1 }).relationships
  if (!closest) return ''
  return closest.kin.type === 'connected' ? 'in your family' : `your ${closest.label}`
}
