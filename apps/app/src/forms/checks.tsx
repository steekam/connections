import { newAgeIssues, type ReviewIssue, type Step } from '@tawi/domain'
import { Result } from 'effect'
import { createSignal, For, Show } from 'solid-js'
import { currentState } from '../state/family'
import { Button } from '../ui/button'
import { WarningIcon } from '../ui/icons'

/**
 * "Please check" before saving: the change is tried on a copy first. When it would add an age
 * problem (older than an ancestor, a parent under 12, a parent dead before the birth), a card says
 * so in a plain sentence. It never blocks: "Save anyway" goes ahead, and fixing the form and
 * saving again re-checks.
 */
export const useAgeCheck = () => {
  const [found, setFound] = createSignal<ReviewIssue[]>([])
  const [proceed, setProceed] = createSignal<{ save: () => void }>({ save: () => undefined })

  return {
    /** Runs `save` now, or shows the card first. A refused step goes on, so its own reason shows. */
    guard(step: Step, save: () => void) {
      const before = currentState()
      const tried = step(before)
      const issues = Result.isSuccess(tried) ? newAgeIssues(before, tried.success) : []
      if (issues.length === 0) {
        setFound([])
        return save()
      }
      setFound(issues)
      setProceed({ save })
    },
    /** Put this inside the form, where the person is already looking. */
    card: () => (
      <Show when={found().length > 0}>
        <section class="check-card" role="alert" tabindex="-1" data-testid="age-check">
          <h2 class="row-title">Please check</h2>
          <For each={found()}>
            {(issue) => (
              <p class="check-message">
                <WarningIcon />
                <span>{issue.message}</span>
              </p>
            )}
          </For>
          <div class="check-actions">
            <Button variant="secondary" block onClick={() => setFound([])}>
              I will check
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                setFound([])
                proceed().save()
              }}
            >
              Save anyway
            </Button>
          </div>
        </section>
      </Show>
    ),
  }
}
