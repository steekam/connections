import { Show } from 'solid-js'
import { Screen } from '../shell/screen'
import { status } from '../state/family'
import { Button } from '../ui/button'
import { EmptyState } from '../ui/empty-state'

/** Home with no family yet (screens.md, 4). */
export const FirstRun = () => (
  <Screen
    title="Your family"
    tab="family"
    actions={
      <Button block href="/first-person">
        Add my name
      </Button>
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
