/** On a person's page: make a link a relative can answer without an account, send it, or cancel it. */
import type { PersonId } from '@tawi/domain'
import { createSignal, Show } from 'solid-js'
import { askTheirSide, cancelFormLink } from '../../sharing/forms'
import { deviceRecord } from '../../state/family'
import { Button } from '../../ui/button'
import { Problem, Working } from '../account/parts'
import { useTask } from '../account/task'
import { explainSharing } from './explain'

const AskTheirSide = (props: { id: PersonId; name: string }) => {
  const [link, setLink] = createSignal('')
  const [copied, setCopied] = createSignal(false)
  const task = useTask(explainSharing)
  /** The newest link about this person that still works. Cancelling it brings up the one before. */
  const open = () =>
    deviceRecord()?.formLinks?.findLast(
      (record) =>
        record.treeId === deviceRecord()?.treeId &&
        record.anchorId === props.id &&
        record.expiresAt > Date.now(),
    )
  const text = () => `Tell us about your side of the family. Open this link: ${link()}`
  const share = async () => {
    // The sheet can be closed, or refused when making the link took too long: the button stays.
    if (navigator.share) await navigator.share({ text: text() }).catch(() => {})
    else {
      await navigator.clipboard.writeText(text())
      setCopied(true)
    }
  }

  return (
    <section class="section" aria-label="Their side of the family">
      <Show
        when={link()}
        fallback={
          <Button
            variant="secondary"
            block
            disabled={task.busy()}
            onClick={() =>
              task.run(async () => {
                setLink(await askTheirSide(props.id))
                await share()
              })
            }
          >
            Ask for their side
          </Button>
        }
      >
        <h2>Send this to someone on {props.name}’s side</h2>
        <p>They need no account. The link works for 14 days.</p>
        <p class="invite-link" data-testid="form-link">
          {link()}
        </p>
        <Button block onClick={() => task.run(share)}>
          {copied() ? 'Copied' : 'Share the link'}
        </Button>
      </Show>
      <Show when={open()}>
        {(record) => (
          <>
            <Show when={!link()}>
              <p>
                A link you made works until{' '}
                {new Date(record().expiresAt).toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'long',
                })}
                .
              </p>
            </Show>
            <Button
              variant="quiet"
              block
              disabled={task.busy()}
              onClick={() =>
                task.run(async () => {
                  await cancelFormLink(record().id)
                  setLink('')
                  setCopied(false)
                })
              }
            >
              Cancel this link
            </Button>
            <p>Cancelling also deletes any answers sent to it.</p>
          </>
        )}
      </Show>
      <Working busy={task.busy()} />
      <Problem text={task.problem()} />
    </section>
  )
}

export default AskTheirSide
