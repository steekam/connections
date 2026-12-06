import type { PersonId, Step } from '@tawi/domain'
import { createSignal, lazy, Loading, Show } from 'solid-js'
import type { View } from './checks-run'

const Cards = lazy(() => import('./check-cards'))

/**
 * Questions before saving, asked on a copy of the change so nothing is written yet:
 * - "Is this the same person as …?" when a new person looks like someone already in the family;
 * - "Please check" when the change would make someone older than an ancestor, born when a parent
 *   was under 12, or born after a parent died.
 * Neither blocks. "No, different person" and "Save anyway" go ahead, and fixing the form and
 * saving again checks again. The checks load on the first save, so the first page stays light.
 */
export const useChecks = () => {
  const [view, setView] = createSignal<View>({ issues: [] })
  // People already said to be different: not asked about again on this form.
  const different = new Set<PersonId>()
  let checking = false

  return {
    /** Runs `save` now, or shows a card first. */
    guard(step: Step, save: () => void) {
      if (checking) return
      checking = true
      void import('./checks-run')
        .then(({ check }) => check(step, save, setView, different))
        .finally(() => {
          checking = false
        })
    },
    /** Put this inside the form, where the person is already looking. */
    card: () => (
      <Show when={view().twin || view().issues.length > 0}>
        <Loading>
          <Cards
            twin={view().twin}
            issues={view().issues}
            onDifferent={() => view().again?.()}
            onCheck={() => setView({ issues: [] })}
            onSaveAnyway={() => {
              const { save } = view()
              setView({ issues: [] })
              save?.()
            }}
          />
        </Loading>
      </Show>
    ),
  }
}
