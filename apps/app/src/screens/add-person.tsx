/** Adding someone who is not yet linked to anyone: yourself first, or a relative to link later. */
import { useNavigate } from '@solidjs/router'
import { addPerson, chain, type TreeState } from '@tawi/domain'
import { createSignal, onSettled, Show } from 'solid-js'
import { draftOf, newPerson, type DraftErrors } from '../data/person-draft'
import { explain } from '../data/words'
import { FORM_ID, TaskForm } from '../forms/task-form'
import { PersonFields } from '../forms/person-fields'
import { useReturn } from '../shell/history'
import { Screen } from '../shell/screen'
import {
  change,
  currentState,
  deviceRecord,
  family,
  setMe,
  stamp,
  startFamily,
  status,
} from '../state/family'
import { Button } from '../ui/button'

const NewPersonScreen = (props: { me: boolean }) => {
  const navigate = useNavigate()
  const done = useReturn()
  const empty = draftOf(undefined)
  const given = props.me ? (deviceRecord()?.name ?? '') : ''
  const [draft, setDraft] = createSignal({ ...empty, name: { ...empty.name, given } })
  const [errors, setErrors] = createSignal<DraftErrors>({})
  const [problem, setProblem] = createSignal('')

  const save = () => {
    const entry = newPerson(draft(), stamp())
    setErrors(entry.ok ? {} : entry.errors)
    if (!entry.ok) return
    const { person, details } = entry
    const given = draft().name.given!.trim()
    if (!family()) startFamily(`${given}’s family`)
    const root = (state: TreeState) =>
      props.me
        ? {
            ok: true as const,
            value: { ...state, meta: { ...state.meta, rootPersonId: person.id } },
          }
        : { ok: true as const, value: state }
    const result = change(`Added ${given} to the family.`, (state) =>
      chain(state, [(s) => addPerson(s, person), ...details, root]),
    )
    if (!result.ok) return setProblem(explain(currentState(), result.violations))
    if (!props.me) return done(`/family/person/${person.id}`)
    setMe(person.id)
    navigate(`/family/person/${person.id}`, { replace: true })
  }

  return (
    <Screen
      title={props.me ? 'Let’s start with you' : 'Add someone'}
      parent={props.me ? '/' : '/family/add'}
      tab="family"
      actions={
        <Button block type="submit" form={FORM_ID}>
          Save
        </Button>
      }
    >
      <p>
        {props.me
          ? 'What is your name? Only the first name is needed.'
          : 'A first name is enough. Everything else can come later.'}
      </p>
      <TaskForm onSave={save} problem={problem()}>
        <PersonFields draft={draft()} onChange={setDraft} errors={errors()} />
      </TaskForm>
    </Screen>
  )
}

export const FirstPerson = () => {
  // Decided once: saving fills the family, and the screen must not change under the person.
  const empty = !Object.values(family()?.state.persons ?? {}).some((p) => !p.removed)
  const navigate = useNavigate()
  onSettled(() => {
    // Nothing can be kept before there is an account to lock it with.
    if (status() === 'new') navigate('/welcome', { replace: true })
  })
  return (
    <Show when={status() === 'ready'}>
      <NewPersonScreen me={empty} />
    </Show>
  )
}

export const AddUnlinked = () => (
  <Show when={family()} fallback={<FirstPerson />}>
    <NewPersonScreen me={false} />
  </Show>
)
