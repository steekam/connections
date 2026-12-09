/**
 * An "Ask for their side" link, opened: no account, one name, sealed on this phone and sent. The
 * link stays in the address until the answer has gone, so that a reload does not lose it.
 */
import { init, parseFormLink, sealFormAnswer, type FormLink } from '@tawi/crypto'
import { createSignal, onSettled, Show } from 'solid-js'
import { api, refusal } from '../../account/api'
import { possessive } from '../../data/words'
import { Screen } from '../../shell/screen'
import { Button } from '../../ui/button'
import { TextField } from '../../ui/text-field'
import { Problem, Working } from '../account/parts'
import { useTask } from '../account/task'

const explain = (error: unknown): string => {
  const tag = refusal(error)
  if (tag === 'NotFound') return 'This link does not work any more. Ask for a new one.'
  if (tag === 'Conflict') return 'This link has had all the answers it can take. Ask for a new one.'
  if (tag === 'RateLimited') return 'Too many tries. Wait a while, then try again.'
  return 'Tawi could not send that. Check your internet and try again.'
}

const TheirSide = () => {
  const fragment = window.location.hash.slice(1)
  const [link, setLink] = createSignal<FormLink>()
  const [broken, setBroken] = createSignal(!fragment)
  const [name, setName] = createSignal('')
  const [sent, setSent] = createSignal(false)
  const task = useTask(explain)

  onSettled(() => {
    if (!fragment) return
    void init().then(() => {
      try {
        setLink(parseFormLink(fragment))
      } catch (error) {
        console.warn(error)
        setBroken(true)
      }
    })
  })

  const send = () =>
    task.run(async () => {
      const opened = link()!
      const sealed = sealFormAnswer(opened, { from: name().trim().slice(0, 60) })
      await api((c) => c.forms.submit({ payload: { token: opened.token, sealed } }))
      setSent(true)
      // The link is a secret: keep it out of the browser's history.
      window.history.replaceState(window.history.state, '', '/f')
    })

  return (
    <Screen title="Tell us about your family" root>
      <Show when={broken()}>
        <p>Ask your relative to send the link again, then open it on this phone.</p>
      </Show>
      <Show when={link()}>
        {(opened) => (
          <Show
            when={!sent()}
            fallback={<p role="status">Sent. Only the relative who asked you can read it.</p>}
          >
            <p>
              A relative is asking about {possessive(opened().firstName)} side of the family. You do
              not need an account.
            </p>
            <form
              class="task-form"
              novalidate
              onSubmit={(event: Event) => {
                event.preventDefault()
                if (name().trim()) void send()
                else task.setProblem('Type your name first.')
              }}
            >
              <TextField label="Your name" value={name()} onValueChange={setName} />
              <Button block type="submit" disabled={task.busy()}>
                Send
              </Button>
            </form>
          </Show>
        )}
      </Show>
      <Working busy={task.busy()} />
      <Problem text={task.problem()} />
    </Screen>
  )
}

export default TheirSide
