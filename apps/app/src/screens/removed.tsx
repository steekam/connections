/** Recently removed: anything removed in the last 30 days can come back. */
import { restoreRecord } from '@tawi/domain'
import { Result } from 'effect'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { formatDate } from '../data/format'
import { KEPT_DAYS, type Gone, recentlyRemoved } from '../data/recently-removed'
import { explain } from '../data/words'
import { Screen } from '../shell/screen'
import { change, currentState, family } from '../state/family'
import { Button } from '../ui/button'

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
