import { createSignal, For, onSettled, Show } from 'solid-js'
import { myPhones, removePhone } from '../../account/account'
import { Screen } from '../../shell/screen'
import { Button } from '../../ui/button'
import { Sheet, SheetClose } from '../../ui/dialog'
import { Problem, Working } from './parts'
import { useTask } from './task'

type Phone = Awaited<ReturnType<typeof myPhones>>[number]

const day = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

const Phones = () => {
  const [phones, setPhones] = createSignal<Phone[]>([])
  const [removing, setRemoving] = createSignal<Phone>()
  const task = useTask()
  const load = () =>
    task.run(async () => {
      setPhones((await myPhones()).filter((phone) => phone.revokedAt === null))
    })
  onSettled(() => void load())

  const remove = () => {
    const phone = removing()!
    setRemoving(undefined)
    void task.run(() => removePhone(phone.deviceId)).then(() => load())
  }

  return (
    <Screen title="My phones" crumbs={['Me']} parent="/me" tab="me">
      <Problem text={task.problem()} />
      <ul class="phones">
        <For each={phones()}>
          {(phone) => (
            <li>
              <p>
                <strong>{phone.current ? 'This phone' : 'Another phone'}</strong>, added{' '}
                {day(phone.createdAt)}
              </p>
              <Show when={!phone.current}>
                <Button variant="danger" onClick={() => setRemoving(phone)}>
                  Remove this phone
                </Button>
              </Show>
            </li>
          )}
        </For>
      </ul>
      <Working busy={task.busy()} />
      <Button variant="secondary" href="/me/add-phone">
        Add a new phone
      </Button>
      <Sheet
        open={removing() !== undefined}
        onOpenChange={(open) => open || setRemoving(undefined)}
        title="Remove that phone?"
        description="It can no longer sign in. What it already has stays on it."
      >
        <Button variant="danger" onClick={remove}>
          Yes, remove it
        </Button>
        <SheetClose>Keep it</SheetClose>
      </Sheet>
    </Screen>
  )
}

export default Phones
