/** Recently removed: anything removed in the last 30 days can come back. */
import {
  restoreRecord,
  valuesOf,
  type RecordKind,
  type Tombstone,
  type TreeState,
} from '@tawi/domain'
import { Result } from 'effect'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { formatDate } from '../data/format'
import { explain, nameOf, shortName } from '../data/words'
import { Screen } from '../shell/screen'
import { change, currentState, family } from '../state/family'
import { Button } from '../ui/button'

const KEPT_DAYS = 30

export type Gone = { kind: RecordKind; id: string; title: string; removed: Tombstone }

export const recentlyRemoved = (state: TreeState, now: Date): Gone[] => {
  const since = now.getTime() - KEPT_DAYS * 24 * 60 * 60 * 1000
  const present = (id: keyof TreeState['persons']) => !state.persons[id]?.removed
  const recent = (removed: Tombstone | undefined): removed is Tombstone =>
    removed !== undefined && Date.parse(removed.at) >= since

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

export const day = (instant: string): string => {
  const date = new Date(instant)
  return formatDate({
    kind: 'exact',
    calendar: 'gregorian',
    start: { y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate() },
  })
}

/** Brings one removed record back; returns what went wrong, or nothing. */
export const bringBack = (item: Gone): string => {
  const before = currentState()
  const result = change(`Brought back: ${item.title}.`, (state) =>
    restoreRecord(state, item.kind, item.id),
  )
  return Result.isSuccess(result) ? '' : explain(before, result.failure)
}

export const Removed = () => {
  const [problem, setProblem] = createSignal('')
  const gone = createMemo(() => {
    const current = family()
    return current ? recentlyRemoved(current.state, new Date()) : []
  })

  return (
    <Screen
      title="Recently removed"
      crumbs={['Me']}
      parent="/me"
      tab="me"
      actions={
        <Button block href="/me">
          Back to settings
        </Button>
      }
    >
      <Show when={problem()}>
        <p class="problem" role="alert">
          {problem()}
        </p>
      </Show>
      <Show
        when={gone().length > 0}
        fallback={<p>Nothing was removed in the last {KEPT_DAYS} days.</p>}
      >
        <p>Things stay here for {KEPT_DAYS} days.</p>
        <ul class="check-list">
          <For each={gone()}>
            {(item) => (
              <li class="check-card">
                <p>
                  <span class="row-title">{item.title}</span>
                  <span class="row-detail">Removed {day(item.removed.at)}</span>
                </p>
                <Button
                  variant="secondary"
                  block
                  aria-label={`Bring back ${item.title}`}
                  onClick={() => setProblem(bringBack(item))}
                >
                  Bring back
                </Button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </Screen>
  )
}
