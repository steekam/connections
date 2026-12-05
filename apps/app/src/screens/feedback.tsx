/** "Send feedback": a problem, an idea or a question, sent to the Tawi team (brief 39). */
import {
  MAX_FEEDBACK_LENGTH,
  type Feedback as Submission,
  type FeedbackContext,
  type FeedbackKind,
} from '@tawi/api-contract'
import { useLocation } from '@solidjs/router'
import { createSignal, For, onSettled, Show, untrack } from 'solid-js'
import { api, refusal } from '../account/api'
import { FORM_ID, TaskForm } from '../forms/task-form'
import { Screen } from '../shell/screen'
import { supportEmail } from '../support/build'
import { describe, forFeedback, readActivity, summary } from '../support/activity'
import { collectContext, contextLines } from '../support/context'
import type { ActivityEntry } from '@tawi/telemetry/buffer'
import { Disclosure } from '../ui/disclosure'
import { Button } from '../ui/button'
import { ChoiceGroup } from '../ui/choice-group'
import { TextArea } from '../ui/text-area'

type Rating = '0' | '1' | '2' | '3' | '4' | '5'

const asText = ({ kind, message, context }: Submission): string =>
  [
    `Tawi ${kind}`,
    '',
    message,
    '',
    ...contextLines(context).map(([label, value]) => `${label}: ${value}`),
  ].join('\n')

const Feedback = () => {
  const asked = untrack(() => new URLSearchParams(useLocation().search).get('kind'))
  const [kind, setKind] = createSignal<FeedbackKind>(asked === 'idea' ? 'idea' : 'problem')
  const [rating, setRating] = createSignal<Rating>('0')
  const [message, setMessage] = createSignal('')
  const [context, setContext] = createSignal<FeedbackContext>()
  const [problem, setProblem] = createSignal('')
  const [missing, setMissing] = createSignal('')
  const [unsent, setUnsent] = createSignal<Submission>()
  const [sent, setSent] = createSignal(false)
  const [activity, setActivity] = createSignal<ActivityEntry[]>([])
  const [withActivity, setWithActivity] = createSignal(false)
  let sending = false

  onSettled(() => {
    void collectContext().then(setContext)
    void readActivity().then(setActivity)
  })

  const send = async () => {
    const words = message().trim()
    setProblem('')
    setUnsent(undefined)
    if (!words) return setMissing('Write a few words first.')
    if (words.length > MAX_FEEDBACK_LENGTH) return setMissing('That is too long. Make it shorter.')
    setMissing('')
    const details = context()
    if (!details || sending) return
    sending = true
    const payload: Submission = {
      kind: kind(),
      ...(rating() === '0' ? {} : { rating: Number(rating()) }),
      message: words,
      context: details,
      // Only when the box is ticked: the buffer never goes with a message otherwise.
      ...(withActivity() && activity().length > 0 ? { activity: forFeedback(activity()) } : {}),
    }
    try {
      await api((client) => client.feedback.send({ payload }))
      setSent(true)
    } catch (error) {
      if (refusal(error) === 'RateLimited') {
        setProblem('Too many messages. Wait a minute, then send again.')
      } else {
        setUnsent(payload)
      }
    } finally {
      sending = false
    }
  }

  return (
    <Screen
      title="Send feedback"
      crumbs={['Me']}
      parent="/me"
      tab="me"
      actions={
        <Show
          when={!sent()}
          fallback={
            <Button block href="/">
              Done
            </Button>
          }
        >
          <Button block type="submit" form={FORM_ID}>
            Send
          </Button>
        </Show>
      }
    >
      <Show when={!sent()} fallback={<p role="status">Thank you. Your message was sent.</p>}>
        <TaskForm onSave={() => void send()} problem={problem()}>
          <Show when={unsent()}>
            {(payload) => (
              <div class="problem" role="alert" tabindex="-1">
                <p>Tawi could not send it. Send it yourself instead:</p>
                <p>
                  <a
                    href={`mailto:${supportEmail}?subject=${encodeURIComponent(`Tawi ${payload().kind}`)}&body=${encodeURIComponent(asText(payload()))}`}
                  >
                    Send by email
                  </a>
                </p>
                <p>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(asText(payload()))}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Send by WhatsApp
                  </a>
                </p>
              </div>
            )}
          </Show>
          <ChoiceGroup<FeedbackKind>
            legend="What is it?"
            value={kind()}
            onValueChange={setKind}
            choices={[
              { value: 'problem', label: 'A problem' },
              { value: 'idea', label: 'An idea' },
              { value: 'question', label: 'A question' },
            ]}
          />
          <TextArea
            label="Tell us in your own words"
            hint="What you write goes to the Tawi team by email. Leave out anything about your family that you want to keep private."
            error={missing()}
            onValueChange={setMessage}
          />
          <ChoiceGroup<Rating>
            legend="How is Tawi for you? (you can skip this)"
            value={rating()}
            onValueChange={setRating}
            choices={[
              { value: '0', label: 'No answer' },
              { value: '1', label: '1, very hard' },
              { value: '2', label: '2, hard' },
              { value: '3', label: '3, all right' },
              { value: '4', label: '4, good' },
              { value: '5', label: '5, very good' },
            ]}
          />
          <section>
            <label class="check-row">
              <input
                type="checkbox"
                checked={withActivity()}
                onChange={(event) => setWithActivity(event.currentTarget.checked)}
              />
              <span>Include my recent activity (last 24 hours, {summary(activity())})</span>
            </label>
            <Show when={withActivity()}>
              <Disclosure label="See what will be sent" open>
                <ol class="activity-list" aria-label="Activity that will be sent">
                  <For each={activity().toReversed()}>{(entry) => <li>{describe(entry)}</li>}</For>
                </ol>
                <pre class="activity-raw">{JSON.stringify(forFeedback(activity()), null, 1)}</pre>
              </Disclosure>
            </Show>
          </section>
          <section>
            <h2>This will be sent with your message</h2>
            <Show when={context()}>
              {(details) => (
                <dl class="sent-details">
                  <For each={contextLines(details())}>
                    {(line) => (
                      <div>
                        <dt>{line[0]}</dt>
                        <dd>{line[1]}</dd>
                      </div>
                    )}
                  </For>
                </dl>
              )}
            </Show>
            <p>No photos, screenshots or family details are attached.</p>
          </section>
        </TaskForm>
      </Show>
    </Screen>
  )
}

export default Feedback
