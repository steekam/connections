/** Making an account: your name, then how to lock your family. */
import { useNavigate } from '@solidjs/router'
import { createSignal, Show } from 'solid-js'
import { createAccount } from '../../account/account'
import { Screen } from '../../shell/screen'
import { status } from '../../state/family'
import { Button } from '../../ui/button'
import { TextField } from '../../ui/text-field'
import { ChooseLock } from './choose-lock'
import { AlreadyHere } from './sign-in'

const SignUp = () => {
  const navigate = useNavigate()
  const [name, setName] = createSignal('')
  const [named, setNamed] = createSignal(false)
  const [error, setError] = createSignal('')
  // Decided on arrival: making the account must not swap the screen under the person.
  const hadAccount = status() !== 'new'
  const done = () => navigate('/recovery-kit', { replace: true })

  const next = (event: Event) => {
    event.preventDefault()
    if (!name().trim()) return setError('Type your first name.')
    setNamed(true)
  }

  return (
    <Show when={!hadAccount} fallback={<AlreadyHere />}>
      <Screen title={named() ? 'Lock your family' : 'Create your account'} parent="/welcome">
        <Show
          when={named()}
          fallback={
            <form class="task-form" novalidate onSubmit={next}>
              <p>Only the people you choose can see your family. Not even us.</p>
              <TextField
                label="Your first name"
                value={name()}
                onValueChange={setName}
                autocomplete="given-name"
                error={error()}
              />
              <Button block type="submit">
                Continue
              </Button>
              <Button variant="quiet" href="/sign-in">
                I already have an account
              </Button>
            </form>
          }
        >
          <ChooseLock
            askLogin
            onPasskey={async () => {
              await createAccount({ name: name().trim(), passkey: true })
              done()
            }}
            onPassword={async (password, login) => {
              await createAccount({ name: name().trim(), login, password })
              done()
            }}
          />
        </Show>
      </Screen>
    </Show>
  )
}

export default SignUp
