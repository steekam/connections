import { Screen } from '../shell/screen'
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
    <EmptyState illustration="empty-family" title="Let’s start with you">
      <p>Your family tree begins with one name. You can add everyone else next.</p>
    </EmptyState>
  </Screen>
)
