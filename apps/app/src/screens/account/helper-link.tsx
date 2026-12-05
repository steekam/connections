/** A link that asks you to be one of someone's trusted people: say yes, then check each other. */
import { createSignal, onSettled, Show } from 'solid-js'
import { keepHelperLink, pendingHelperLink } from '../../account/helper-pending'
import {
  answerHelperLink,
  confirmKeeper,
  explainTrusted,
  myAccountSafetyCode,
  openHelperLink,
  trustedLocal,
} from '../../account/trusted'
import { Screen } from '../../shell/screen'
import { status } from '../../state/family'
import { Button } from '../../ui/button'
import { TextField } from '../../ui/text-field'
import { Problem, Working } from './parts'
import { explainFailure, useTask } from './task'

const explain = (error: unknown) => explainTrusted(error) ?? explainFailure(error)

const HelperLink = () => {
  const fragment = window.location.hash.slice(1) || pendingHelperLink() || ''
  const [code, setCode] = createSignal('')
  const [heard, setHeard] = createSignal('')
  const [opened, setOpened] = createSignal(trustedLocal().helping?.fragment === fragment)
  const [answered, setAnswered] = createSignal(false)
  const [done, setDone] = createSignal(false)
  const task = useTask(explain)
  const helping = () => trustedLocal().helping

  onSettled(() => {
    // The link is a secret: keep it out of the browser's history.
    if (window.location.hash) window.history.replaceState(window.history.state, '', '/h')
    if (fragment) keepHelperLink(fragment)
  })

  const open = (event: Event) => {
    event.preventDefault()
    void task.run(async () => {
      await openHelperLink(fragment, code().trim())
      setOpened(true)
      await answerHelperLink()
      setAnswered(true)
    })
  }

  const confirm = (event: Event) => {
    event.preventDefault()
    void task.run(async () => {
      await confirmKeeper(heard())
      keepHelperLink(undefined)
      setDone(true)
    })
  }

  return (
    <Screen title="Be someone’s helper" parent="/">
      <Show
        when={fragment}
        fallback={<p>Ask your relative to send the link again, then open it on this phone.</p>}
      >
        <Show
          when={status() === 'ready'}
          fallback={
            <>
              <p>
                Someone asked you to be one of the people they trust. Make your account first. It
                takes a minute, and then open the link again.
              </p>
              <Button block href="/sign-up">
                Create my account
              </Button>
              <Button variant="quiet" href="/sign-in">
                I already have an account
              </Button>
            </>
          }
        >
          <Show when={!done()} fallback={<Done />}>
            <Show
              when={opened() && helping()}
              fallback={
                <form class="task-form" novalidate onSubmit={open}>
                  <p>Someone asked you to be one of the people they trust.</p>
                  <TextField
                    label="The code they tell you on the phone"
                    value={code()}
                    onValueChange={setCode}
                    inputmode="numeric"
                  />
                  <Button block type="submit" disabled={task.busy()}>
                    Continue
                  </Button>
                </form>
              }
            >
              {(link) => (
                <>
                  <p>
                    <strong>{link().ownerName || 'Someone'}</strong> asked you to be one of three
                    people they trust. If they ever lose their phone, any two of you together can
                    help them get back in. You can never read their family.
                  </p>
                  <Show when={answered() || opened()}>
                    <h2>Check each other</h2>
                    <p>
                      Call {link().ownerName || 'them'}. Read them these numbers, and type the
                      numbers they read to you.
                    </p>
                    <p class="safety-code" data-testid="safety-code">
                      {myAccountSafetyCode()}
                    </p>
                    <form class="task-form" novalidate onSubmit={confirm}>
                      <TextField
                        label="The numbers they read to you"
                        value={heard()}
                        onValueChange={setHeard}
                        inputmode="numeric"
                      />
                      <Button block type="submit" disabled={task.busy()}>
                        Check the numbers
                      </Button>
                    </form>
                  </Show>
                </>
              )}
            </Show>
          </Show>
        </Show>
      </Show>
      <Working busy={task.busy()} />
      <Problem text={task.problem()} />
    </Screen>
  )
}

const Done = () => (
  <>
    <h2>You are one of their trusted people</h2>
    <p>
      When they have chosen all three people, Tawi will ask you to confirm. If they ever ask for
      your help, it shows here.
    </p>
    <Button block href="/helping">
      Open my helper page
    </Button>
  </>
)

export default HelperLink
