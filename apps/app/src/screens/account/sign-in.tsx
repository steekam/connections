/** Bringing an account to this phone: passkey, password, recovery page, or the other phone. */
import { useNavigate } from '@solidjs/router'
import {
  checkRecoveryWords,
  init,
  qrTextKind,
  recoveryKitFromQrText,
  recoveryKitFromWords,
  type RecoveryKit,
} from '@tawi/crypto'
import { createSignal, Show } from 'solid-js'
import {
  finishArrival,
  signInWithKit,
  signInWithPasskey,
  signInWithPassword,
  type Arrival,
} from '../../account/account'
import { TRUSTED_RECOVERY } from '../../config'
import { Screen } from '../../shell/screen'
import { status } from '../../state/family'
import { Button } from '../../ui/button'
import { List, ListRow } from '../../ui/list'
import { TextArea } from '../../ui/text-area'
import { TextField } from '../../ui/text-field'
import { ChooseLock } from './choose-lock'
import { PasswordField, Problem, Scanner, Working } from './parts'
import { useTask } from './task'

export const AlreadyHere = () => (
  <Screen
    title="This phone has an account"
    parent="/"
    actions={
      <Button block href="/">
        Go to your family
      </Button>
    }
  >
    <p>Tawi keeps one account on each phone. Yours is already here.</p>
  </Screen>
)

/**
 * A phone that arrived with the account: the families the server keeps for it come back at once.
 * Only when there are none (or this phone cannot reach them) does it ask for a backup file.
 */
export const useArrived = () => {
  const navigate = useNavigate()
  return async () => {
    try {
      const { bringFamilyBack } = await import('../../sharing/restore')
      const brought = await bringFamilyBack()
      if (brought.opened) return navigate('/', { replace: true })
      const why = brought.refused > 0 ? 'refused' : brought.unchecked > 0 ? 'unchecked' : 'none'
      navigate(`/me/restore?arrived=1&why=${why}`, { replace: true })
    } catch (error) {
      console.warn(error)
      navigate('/me/restore?arrived=1&why=offline', { replace: true })
    }
  }
}

const SignIn = () => {
  const arrived = useArrived()
  const [login, setLogin] = createSignal('')
  const [password, setPassword] = createSignal('')
  const task = useTask()
  const hadAccount = status() !== 'new'

  const submit = (event: Event) => {
    event.preventDefault()
    void task.run(async () => {
      await signInWithPassword(login().trim(), password())
      await arrived()
    })
  }

  return (
    <Show when={!hadAccount} fallback={<AlreadyHere />}>
      <Screen title="Sign in" parent="/welcome">
        <Problem text={task.problem()} />
        <Button
          block
          disabled={task.busy()}
          onClick={() =>
            task.run(async () => {
              await signInWithPasskey()
              await arrived()
            })
          }
        >
          Use my fingerprint or face
        </Button>
        <form class="task-form" novalidate onSubmit={submit}>
          <TextField
            label="Phone number or email"
            value={login()}
            onValueChange={setLogin}
            autocomplete="username"
          />
          <PasswordField label="Password" value={password()} onValueChange={setPassword} />
          <Button block variant="secondary" type="submit" disabled={task.busy()}>
            Sign in with password
          </Button>
        </form>
        <Working busy={task.busy()} />
        <Button variant="quiet" href="/recover">
          I cannot get in
        </Button>
      </Screen>
    </Show>
  )
}

export default SignIn

export const Recover = () => (
  <Screen title="Get back in" parent="/sign-in">
    <p>We cannot reset this for you, because we never have your key. Choose a way back.</p>
    <List label="Ways back">
      <ListRow href="/recover/page" title="Use my recovery page" />
      <Show when={TRUSTED_RECOVERY}>
        <ListRow href="/recover/people" title="Ask my trusted people" />
      </Show>
      <ListRow href="/link-phone" title="Use my other phone" />
    </List>
  </Screen>
)

export const RecoverWithPage = () => {
  const arrived = useArrived()
  const [words, setWords] = createSignal('')
  const [scanning, setScanning] = createSignal(false)
  const [arrival, setArrival] = createSignal<Arrival>()
  const task = useTask()
  const hadAccount = status() !== 'new'

  const open = (kit: () => Promise<RecoveryKit>) =>
    task.run(async () => {
      await init()
      setArrival(await signInWithKit(await kit()))
    })

  const typed = (event: Event) => {
    event.preventDefault()
    const check = checkRecoveryWords(words())
    if (!check.complete) {
      const wrong = check.words.find((word) => word.word === null)
      return task.setProblem(
        wrong
          ? `“${wrong.input}” is not one of the words. Check the spelling.`
          : `There are 24 words. You typed ${check.words.length}.`,
      )
    }
    void open(() => recoveryKitFromWords(words()))
  }

  const scanned = (text: string) => {
    const kind = qrTextKind(text)
    if (kind === 'device-link') {
      setScanning(false)
      return task.setProblem(
        'This is a code for adding a new phone. If someone sent it to you or asked you to scan it, stop.',
      )
    }
    if (kind !== 'recovery-kit') return task.setProblem('That is not the code on a recovery page.')
    setScanning(false)
    void open(async () => recoveryKitFromQrText(text))
  }

  const finish = async (lock: { passkey: true } | { password: string }) => {
    await finishArrival(arrival()!, lock)
    await arrived()
  }

  return (
    <Show when={!hadAccount} fallback={<AlreadyHere />}>
      <Screen title={arrival() ? 'Lock this phone' : 'Use your recovery page'} parent="/recover">
        <Show
          when={arrival()}
          fallback={
            <>
              <Problem text={task.problem()} />
              <Show
                when={scanning()}
                fallback={
                  <Button variant="secondary" onClick={() => setScanning(true)}>
                    Scan the square on the page
                  </Button>
                }
              >
                <Scanner onText={scanned} />
              </Show>
              <form class="task-form" novalidate onSubmit={typed}>
                <TextArea label="Or type the 24 words" onValueChange={setWords} />
                <Button block type="submit" disabled={task.busy()}>
                  Continue
                </Button>
              </form>
              <Working busy={task.busy()} />
            </>
          }
        >
          <ChooseLock
            askLogin={false}
            onPasskey={() => finish({ passkey: true })}
            onPassword={(password) => finish({ password })}
          />
        </Show>
      </Screen>
    </Show>
  )
}
