import { useNavigate } from '@solidjs/router'
import { Show } from 'solid-js'
import { canStartWithMe, startWithMe } from '../data/start-me'
import { Screen } from '../shell/screen'
import { status } from '../state/family'
import { Button } from '../ui/button'
import { EmptyState } from '../ui/empty-state'

/** Home with no family yet (screens.md, 4). */
export const FirstRun = () => {
  const navigate = useNavigate()
  // Sign-up already asked the name and sex, so one tap makes the person; otherwise ask here.
  const start = () => {
    const next = startWithMe()
    if (next) navigate(next, { replace: true })
  }
  return (
    <Screen
      title="Your family"
      tab="family"
      actions={
        <Show
          when={canStartWithMe()}
          fallback={
            <Button block href="/first-person">
              Add my name
            </Button>
          }
        >
          <Button block onClick={start}>
            Add my name
          </Button>
        </Show>
      }
    >
      <EmptyState illustration="empty-family" title="Start with your own name">
        <p>Your family record begins with one name. You can add everyone else next.</p>
      </EmptyState>
      <Show when={status() === 'ready'}>
        <Button variant="quiet" href="/me/restore">
          Restore from backup
        </Button>
      </Show>
    </Screen>
  )
}
