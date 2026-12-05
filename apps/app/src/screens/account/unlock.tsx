/** The locked phone: fingerprint or face first, otherwise the password. Works offline. */
import { createSignal, onSettled, Show } from 'solid-js'
import { accountRow, unlock } from '../../account/account'
import type { AccountRow } from '../../data/db'
import { db } from '../../state/family'
import { Button } from '../../ui/button'
import { Sheet, SheetClose } from '../../ui/dialog'
import { Wordmark } from '../../ui/mark'
import { PasswordField, Problem, Working } from './parts'
import { useTask } from './task'

const Unlock = () => {
  const [row, setRow] = createSignal<AccountRow>()
  const [password, setPassword] = createSignal('')
  const [forgot, setForgot] = createSignal(false)
  const task = useTask()

  onSettled(() => {
    document.title = 'Open Tawi'
    void accountRow().then(setRow)
  })

  const startAgain = async () => {
    await db.delete()
    window.location.assign('/sign-in')
  }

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
      <Button variant="quiet" onClick={() => setForgot(true)}>
        I cannot get in
      </Button>
      <Sheet
        open={forgot()}
        onOpenChange={setForgot}
        title="Start again on this phone?"
        description="This deletes the copy of your family on this phone. Once the header says “Saved everywhere”, your family is also on our servers, locked, and comes back when you sign in again. Do it only if you have your passkey, your password or your recovery page."
      >
        <Button variant="danger" onClick={startAgain}>
          Delete and sign in again
        </Button>
        <SheetClose>Keep everything</SheetClose>
      </Sheet>
    </main>
  )
}

export default Unlock
