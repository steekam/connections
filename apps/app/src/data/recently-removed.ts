import { valuesOf, type RecordKind, type Tombstone, type TreeState } from '@tawi/domain'
import { nameOf, shortName } from './words'

export const KEPT_DAYS = 30

export type Gone = { kind: RecordKind; id: string; title: string; removed: Tombstone }

export const recentlyRemoved = (state: TreeState, now: Date): Gone[] => {
  const since = now.getTime() - KEPT_DAYS * 24 * 60 * 60 * 1000
  const present = (id: keyof TreeState['persons']) => !state.persons[id]?.removed
  const recent = (removed: Tombstone | undefined): removed is Tombstone =>
    removed !== undefined && !removed.undone && Date.parse(removed.at) >= since

  const gone: Gone[] = []
  for (const person of valuesOf(state.persons)) {
    if (!recent(person.removed)) continue
    const { id, removed } = person
    gone.push({ kind: 'person', id, title: nameOf(state, id), removed })
  }
  // A link that went with its person comes back with them, so it is not listed twice.
  for (const union of valuesOf(state.unions)) {
    const { id, removed, partnerA, partnerB } = union
    if (!recent(removed) || !present(partnerA) || !present(partnerB)) continue
    const title = `The link between ${shortName(state, partnerA)} and ${shortName(state, partnerB)}`
    gone.push({ kind: 'union', id, title, removed })
  }
  for (const link of valuesOf(state.parentLinks)) {
    const { id, removed, childId, parentId } = link
    if (!recent(removed) || !present(childId) || !present(parentId)) continue
    const title = `${shortName(state, parentId)} as a parent of ${shortName(state, childId)}`
    gone.push({ kind: 'parentLink', id, title, removed })
  }
  return gone.sort((a, b) => b.removed.at.localeCompare(a.removed.at))
}
