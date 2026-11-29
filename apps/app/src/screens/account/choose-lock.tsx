/**
 * How this phone is opened: fingerprint or face first. A password is offered only when the phone
 * cannot do that, or the person asks.
 */
import { passwordWeakness, type PasswordWeakness } from '@tawi/crypto'
import { createSignal, onSettled, Show } from 'solid-js'
import { canUsePasskey, PasskeyUnavailable } from '../../account/passkey'
import { Button } from '../../ui/button'
import { TextField } from '../../ui/text-field'
import { PasswordField, Problem, Working } from './parts'
import { useTask } from './task'

const weak: Record<PasswordWeakness, string> = {
  'too-short': 'Make it longer: at least 10 letters.',
  'digits-only': 'Use words, not only numbers.',
  repetitive: 'It repeats too much. Try a few different words.',
  common: 'Many people use this one. Try a few words of your own.',
}

export const ChooseLock = (props: {
  /** Also ask for a phone number or email to sign in with. */
  askLogin: boolean
  onPasskey: () => Promise<void>
  onPassword: (password: string, login: string) => Promise<void>
}) => {
  // Unknown until the phone has said whether it can, so that the choices never jump.
  const [usePassword, setUsePassword] = createSignal<boolean>()
  const [login, setLogin] = createSignal('')
  const [password, setPassword] = createSignal('')
  const [loginError, setLoginError] = createSignal('')
  const [passwordError, setPasswordError] = createSignal('')
  const task = useTask()

  onSettled(() => {
    void canUsePasskey().then((can) => setUsePassword(!can))
  })

  const passkey = () =>
    task.run(async () => {
      try {
        await props.onPasskey()
      } catch (error) {
        if (!(error instanceof PasskeyUnavailable)) throw error
        setUsePassword(true)
        task.setProblem('This phone cannot do that. Choose a password instead.')
      }
    })

  const save = (event: Event) => {
    event.preventDefault()
    const name = login().trim()
    const missing = props.askLogin && name.replace(/\D/g, '').length < 6 && !name.includes('@')
    setLoginError(missing ? 'Type your phone number or email.' : '')
    const weakness = passwordWeakness(password())
    setPasswordError(weakness ? weak[weakness] : '')
    if (missing || weakness) return
    void task.run(() => props.onPassword(password(), name))
  }

  return (
    <>
      <Problem text={task.problem()} />
      <Show when={usePassword() === false}>
        <>
          <p>You will open Tawi the same way you open this phone.</p>
          <Button block disabled={task.busy()} onClick={passkey}>
            Use my fingerprint or face
          </Button>
          <Button variant="quiet" onClick={() => setUsePassword(true)}>
            Use a password instead
          </Button>
        </>
      </Show>
      <Show when={usePassword()}>
        <form class="task-form" novalidate onSubmit={save}>
          <p>
            <strong>We cannot reset your password,</strong> because we never see your family.
          </p>
          <Show when={props.askLogin}>
            <TextField
              label="Phone number or email"
              value={login()}
              onValueChange={setLogin}
              autocomplete="username"
              error={loginError()}
            />
          </Show>
          <PasswordField
            label="Choose a password"
            isNew
            value={password()}
            onValueChange={setPassword}
            error={passwordError()}
          />
          <Button block type="submit" disabled={task.busy()}>
            Continue
          </Button>
        </form>
      </Show>
      <Working busy={task.busy()} text="Locking your family. This takes a moment…" />
    </>
  )
}
