/**
 * The old phone: the only place that reads a "new phone" code (workflows.md 11). Scan with the
 * camera, hear plainly what it gives away, prove it is you, send.
 */
import { qrTextKind, type ScannedDeviceLink } from '@tawi/crypto'
import { createSignal, Show } from 'solid-js'
import { accountRow, mySafetyCode, readPhoneCode, sendToNewPhone } from '../../account/account'
import type { AccountRow } from '../../data/db'
import { Screen } from '../../shell/screen'
import { Button } from '../../ui/button'
import { PasswordField, Problem, Scanner, Working } from './parts'
import { useTask } from './task'

type Step = 'start' | 'scan' | 'warn' | 'prove' | 'sent'

const AddPhone = () => {
  const [step, setStep] = createSignal<Step>('start')
  const [scanned, setScanned] = createSignal<ScannedDeviceLink>()
  const [row, setRow] = createSignal<AccountRow>()
  const [password, setPassword] = createSignal('')
  const [safety, setSafety] = createSignal('')
  const task = useTask()

  const read = (text: string) => {
    if (qrTextKind(text) !== 'device-link') {
      return task.setProblem('That is not the square a new phone shows.')
    }
    void task.run(async () => {
      setScanned(await readPhoneCode(text))
      setStep('warn')
    })
  }

  const proceed = () =>
    task.run(async () => {
      setRow(await accountRow())
      setStep('prove')
    })

  const send = (typed?: string) =>
    task.run(async () => {
      await sendToNewPhone(scanned()!, typed)
      setSafety(mySafetyCode())
      setStep('sent')
    })

  return (
    <Screen title="Add a new phone" crumbs={['Me']} parent="/me" tab="me">
      <Problem text={task.problem()} />
      <Show when={step() === 'start'}>
        <p>On the new phone, open Tawi and tap:</p>
        <p>
          <strong>I already have an account</strong>, then <strong>I cannot get in</strong>, then{' '}
          <strong>Use my other phone</strong>.
        </p>
        <p>It shows a square. Then use this phone’s camera on it.</p>
        <Button block onClick={() => setStep('scan')}>
          Open the camera
        </Button>
      </Show>
      <Show when={step() === 'scan'}>
        <p>Point the camera at the square on the new phone.</p>
        <Scanner onText={read} />
      </Show>
      <Show when={step() === 'warn'}>
        <p class="warning-text">
          This gives that phone your whole account: every family tree you can see, now and later.
          Continue only if you are holding that phone.
        </p>
        <Button block onClick={proceed}>
          I am holding it
        </Button>
        <Button variant="danger" href="/me">
          Stop
        </Button>
      </Show>
      <Show when={step() === 'prove'}>
        <p>Show that it is you.</p>
        <Show
          when={row()?.password}
          fallback={
            <Button block disabled={task.busy()} onClick={() => send()}>
              Use my fingerprint or face
            </Button>
          }
        >
          <form
            class="task-form"
            novalidate
            onSubmit={(event) => {
              event.preventDefault()
              void send(password())
            }}
          >
            <PasswordField label="Your password" value={password()} onValueChange={setPassword} />
            <Button block type="submit" disabled={task.busy()}>
              Send to the new phone
            </Button>
          </form>
        </Show>
      </Show>
      <Show when={step() === 'sent'}>
        <p>Sent. The new phone asks “Is this you?” and shows numbers.</p>
        <p>They must be the same as these:</p>
        <p class="safety-code">{safety()}</p>
        <p>
          If they are not, tap <strong>No</strong> on the new phone, and remove it under My phones.
        </p>
        <Button block href="/me">
          Done
        </Button>
      </Show>
      <Working busy={task.busy()} />
    </Screen>
  )
}

export default AddPhone
