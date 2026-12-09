/** Which hint a first family needs next: parents, the father's wives, then their children. */
import {
  activeUnions,
  childrenOf,
  otherPartner,
  parentsOf,
  type PersonId,
  type TreeIndex,
  type TreeState,
} from '@tawi/domain'

export const GUIDE = {
  parents: 'Next: add your mother and father.',
  wives: 'Did your father have more than one wife? Add each one from his card.',
  children: 'Add children from each mother’s house. Use “Save and add another”.',
}

export const guideStep = (
  state: TreeState,
  index: TreeIndex,
  meId: PersonId,
): keyof typeof GUIDE | undefined => {
  const parents = parentsOf(index, meId)
  const father = parents.find((entry) => entry.parent.sex === 'male')?.parent.id
  if (!father || parents.length < 2) return 'parents'
  const wives = activeUnions(state, father).map((union) => otherPartner(union, father))
  const children = childrenOf(index, father).map((entry) => entry.child.id)
  if (wives.length < 2) return children.some((id) => id !== meId) ? 'children' : 'wives'
  const everyHouse = wives.every((wife) =>
    childrenOf(index, wife).some((entry) => children.includes(entry.child.id)),
  )
  return everyHouse ? undefined : 'children'
}
