import type { ReviewIssue } from '@tawi/domain'
import { For, Show } from 'solid-js'
import { Button } from '../ui/button'
import { WarningIcon } from '../ui/icons'
import type { Twin } from './checks-run'

/** The cards a change can raise before it is saved. */
const CheckCards = (props: {
  twin: Twin | undefined
  issues: ReviewIssue[]
  onDifferent: () => void
  onCheck: () => void
  onSaveAnyway: () => void
}) => (
  <>
    <Show when={props.twin}>
      {(same) => (
        <section class="check-card" role="alert" tabindex="-1" data-testid="same-person">
          <h2 class="row-title">Is this the same person as {same().name}?</h2>
          <Show when={same().detail}>
            <p>{same().detail}</p>
          </Show>
          <p>Someone with this name is already in the family. Nothing is saved yet.</p>
          <div class="check-actions">
            <Button variant="secondary" block href={`/family/person/${same().id}`}>
              Same person, open {same().name}
            </Button>
            <Button variant="quiet" onClick={props.onDifferent}>
              No, different person
            </Button>
          </div>
        </section>
      )}
    </Show>
    <Show when={props.issues.length > 0}>
      <section class="check-card" role="alert" tabindex="-1" data-testid="age-check">
        <h2 class="row-title">Please check</h2>
        <For each={props.issues}>
          {(issue) => (
            <p class="check-message">
              <WarningIcon />
              <span>{issue.message}</span>
            </p>
          )}
        </For>
        <div class="check-actions">
          <Button variant="secondary" block onClick={props.onCheck}>
            I will check
          </Button>
          <Button variant="quiet" onClick={props.onSaveAnyway}>
            Save anyway
          </Button>
        </div>
      </section>
    </Show>
  </>
)

export default CheckCards
