import { Show } from 'solid-js'
import { TRUSTED_RECOVERY } from '../config'
import { deviceRecord, updateDevice } from '../state/family'
import { Button } from '../ui/button'

const MANY_PEOPLE = 6
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/**
 * The one prompt on Home: the recovery page is not saved, or nobody is trusted and the family has
 * more than a handful of people. Hidden for a week when dismissed.
 */
export const WaysPrompt = (props: { people: number }) => {
  const trusted = () => deviceRecord()?.trusted
  const hidden = () => (trusted()?.promptHiddenUntil ?? 0) > Date.now()
  const noPage = () => !deviceRecord()?.kitSaved
  const noPeople = () =>
    TRUSTED_RECOVERY && (trusted()?.people?.length ?? 0) === 0 && props.people >= MANY_PEOPLE
  return (
    <Show when={(noPage() || noPeople()) && !hidden()}>
      <section class="notice" aria-labelledby="recovery-title">
        <h2 id="recovery-title">Save your recovery page</h2>
        <Show
          when={noPage()}
          fallback={
            TRUSTED_RECOVERY ? (
              <>
                <p>
                  Choose three people you trust. Any two of them can help you get back in if you
                  lose your phone and your recovery page.
                </p>
                <Button href="/me/people">Choose people I trust</Button>
              </>
            ) : undefined
          }
        >
          <p>Your recovery page is not saved. Without it, a lost phone can mean a lost record.</p>
          <Button href="/recovery-kit">Save recovery page</Button>
        </Show>
        <Button
          variant="quiet"
          onClick={() =>
            updateDevice({ trusted: { ...trusted(), promptHiddenUntil: Date.now() + WEEK_MS } })
          }
        >
          Not now
        </Button>
      </section>
    </Show>
  )
}
