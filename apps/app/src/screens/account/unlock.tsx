/** The locked phone: fingerprint or face first, otherwise the password. Works offline. */
import { createSignal, onSettled, Show } from 'solid-js'
import { accountRow, unlock } from '../../account/account'
import type { AccountRow } from '../../data/db'
import { Button } from '../../ui/button'
import { Wordmark } from '../../ui/mark'
import { PasswordField, Problem, Working } from './parts'
import { useTask } from './task'

const Unlock = () => {
  const [row, setRow] = createSignal<AccountRow>()
  const [password, setPassword] = createSignal('')
  const task = useTask()

  onSettled(() => {
    document.title = 'Open Tawi'
    void accountRow().then(setRow)
  })

  return (
    <main class="unlock">
      <Wordmark />
      <h1>Open Tawi</h1>
      <p>Your family is locked.</p>
      <Problem text={task.problem()} />
      <Show when={row()?.passkey}>
        <Button block disabled={task.busy()} onClick={() => task.run(() => unlock())}>
          Use my fingerprint or face
        </Button>
      </Show>
      <Show when={row()?.password}>
        <form
          class="task-form"
          novalidate
          onSubmit={(event) => {
            event.preventDefault()
            void task.run(() => unlock(password()))
          }}
        >
          <PasswordField label="Your password" value={password()} onValueChange={setPassword} />
          <Button block type="submit" disabled={task.busy()}>
            Open
          </Button>
        </form>
      </Show>
      <Working busy={task.busy()} text="Opening…" />
      <Button variant="quiet" href="/recover">
        I cannot get in
      </Button>
    </main>
  )
}

export default Unlock
