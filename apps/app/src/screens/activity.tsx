/**
 * "Recent activity": what this phone has noted about itself in the last 24 hours, in plain words.
 * It never leaves the phone by itself. The person can clear it, or send it with one message from
 * the feedback form.
 */
import { createSignal, For, onSettled, Show } from 'solid-js'
import { Screen } from '../shell/screen'
import { clearActivity, describe, readActivity, summary } from '../support/activity'
import type { ActivityEntry } from '@tawi/telemetry/buffer'
import { Button } from '../ui/button'
import { Disclosure } from '../ui/disclosure'

const Activity = () => {
  const [entries, setEntries] = createSignal<ActivityEntry[]>([])
  const [loaded, setLoaded] = createSignal(false)

  onSettled(
    () =>
      void readActivity().then((found) => {
        setEntries(found)
        setLoaded(true)
      }),
  )

  const clear = async () => {
    await clearActivity()
    setEntries([])
  }

  return (
    <Screen
      title="Recent activity"
      crumbs={['Me']}
      parent="/me"
      tab="me"
      actions={
        <Button
          block
          variant="secondary"
          disabled={entries().length === 0}
          onClick={() => void clear()}
        >
          Clear
        </Button>
      }
    >
      <p>
        Tawi notes which screens you open, how long things take and what goes wrong, for the last 24
        hours. It stays on this phone. It holds no names, no dates of birth and nothing you typed.
        You can send it with a message from Send feedback, only if you choose to.
      </p>
      <Show when={loaded()}>
        <h2>{summary(entries())}</h2>
        <Show when={entries().length > 0} fallback={<p>Nothing yet.</p>}>
          <ol class="activity-list" aria-label="Recent activity">
            <For each={entries().toReversed()}>{(entry) => <li>{describe(entry)}</li>}</For>
          </ol>
          <Disclosure label="Show exactly what is kept">
            <pre class="activity-raw">{JSON.stringify(entries(), null, 1)}</pre>
          </Disclosure>
        </Show>
      </Show>
    </Screen>
  )
}

export default Activity
