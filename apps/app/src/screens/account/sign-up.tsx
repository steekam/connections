/** Making an account: your name, then how to lock your family. */
import { useNavigate } from '@solidjs/router'
import type { Sex } from '@tawi/domain'
import { createSignal, Show } from 'solid-js'
import { createAccount } from '../../account/account'
import { CONSENT_SENTENCE, offeredAtSignUp, setSharing } from '../../support/consent'
import { timing, trackSignUp } from '../../support/telemetry'
import { Screen } from '../../shell/screen'
import { status, updateDevice } from '../../state/family'
import { settings, updateSettings } from '../../state/settings'
import { Button } from '../../ui/button'
import { ChoiceGroup } from '../../ui/choice-group'
import { SettingSwitch } from '../../ui/switch'
import { TextField } from '../../ui/text-field'
import { ChooseLock } from './choose-lock'
import { AlreadyHere } from './sign-in'

const SignUp = () => {
  const navigate = useNavigate()
  const [name, setName] = createSignal('')
  const [sex, setSex] = createSignal<Sex>('unknown')
  const [named, setNamed] = createSignal(false)
  const [error, setError] = createSignal('')
  // Decided on arrival: making the account must not swap the screen under the person.
  const hadAccount = status() !== 'new'
  const [share, setShare] = createSignal(offeredAtSignUp())
  const make = async (account: Parameters<typeof createAccount>[0]) => {
    const started = Date.now()
    await createAccount(account)
    updateDevice({ selfSex: sex() })
    trackSignUp('passkey' in account ? 'passkey' : 'password')
    timing('signup', Date.now() - started)
    navigate('/recovery-kit', { replace: true })
  }

  const next = (event: Event) => {
    event.preventDefault()
    if (!name().trim()) return setError('Type your first name.')
    // Continuing with the switch shown is the agreement. Nothing is sent before this.
    setSharing(share())
    setNamed(true)
  }

  return (
    <Show when={!hadAccount} fallback={<AlreadyHere />}>
      <Screen title={named() ? 'Lock your family' : 'Create your account'} parent="/welcome">
        <Show
          when={named()}
          fallback={
            <form class="task-form" novalidate onSubmit={next}>
              <p>
                Your family is kept safely on our servers, locked so only you and the relatives you
                share with can open it. Not even the Tawi team can.
              </p>
              <TextField
                label="Your first name"
                value={name()}
                onValueChange={setName}
                autocomplete="given-name"
                error={error()}
              />
              <ChoiceGroup<Sex>
                legend="Sex"
                value={sex()}
                onValueChange={setSex}
                choices={[
                  { value: 'female', label: 'Female' },
                  { value: 'male', label: 'Male' },
                ]}
              />
              <SettingSwitch
                label="Simple mode"
                hint="For someone older: larger writing and buttons, and your family as a list."
                checked={settings().simpleMode}
                onCheckedChange={(simpleMode) => updateSettings({ simpleMode })}
              />
              <SettingSwitch
                label="Send reports"
                hint={CONSENT_SENTENCE}
                checked={share()}
                onCheckedChange={setShare}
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
              await make({ name: name().trim(), passkey: true })
            }}
            onPassword={async (password, login) => {
              await make({ name: name().trim(), login, password })
            }}
          />
        </Show>
      </Screen>
    </Show>
  )
}

export default SignUp
