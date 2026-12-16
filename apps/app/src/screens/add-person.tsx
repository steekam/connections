/** Adding someone who is not yet linked to anyone: yourself first, or a relative to link later. */
import { useNavigate } from '@solidjs/router'
import { addPerson, chain, type TreeState } from '@tawi/domain'
import { Result } from 'effect'
import { createSignal, onSettled, Show } from 'solid-js'
import { draftOf, newPerson, type DraftErrors } from '../data/person-draft'
import { explain } from '../data/words'
import { FORM_ID, TaskForm } from '../forms/task-form'
import { PersonFields } from '../forms/person-fields'
import { useChecks } from '../forms/checks'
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
  updateDevice,
} from '../state/family'
import { settings, updateSettings } from '../state/settings'
import { Button } from '../ui/button'
import { SettingSwitch } from '../ui/switch'

const NewPersonScreen = (props: { me: boolean }) => {
  const navigate = useNavigate()
  const done = useReturn()
  const empty = draftOf(undefined)
  const given = props.me ? (deviceRecord()?.name ?? '') : ''
  const [draft, setDraft] = createSignal({
    ...empty,
    // Nobody is asked whether they are alive.
    ...(props.me ? { lifeStatus: 'living' as const } : {}),
    name: { ...empty.name, given },
  })
  const [errors, setErrors] = createSignal<DraftErrors>({})
  const [problem, setProblem] = createSignal('')
  const checks = useChecks()

  const save = () => {
    const entry = newPerson(draft(), stamp())
    setErrors(Result.isFailure(entry) ? entry.failure : {})
    if (Result.isFailure(entry)) return
    const { person, details } = entry.success
    const given = draft().name.given!.trim()
    if (!family()) startFamily(`${given}’s family`)
    const root = (state: TreeState) =>
      props.me
        ? Result.succeed({ ...state, meta: { ...state.meta, rootPersonId: person.id } })
        : Result.succeed(state)
    const step = (state: TreeState) => chain(state, [(s) => addPerson(s, person), ...details, root])
    const write = () => {
      const result = change(`Added ${given} to the family.`, step)
      if (Result.isFailure(result)) return setProblem(explain(currentState(), result.failure))
      if (!props.me) return done(`/family/person/${person.id}`)
      setMe(person.id)
      updateDevice({ guide: true })
      // Simple mode has no tree: its person page has the big button to add a relative.
      const next = settings().simpleMode ? `/family/person/${person.id}` : '/family/tree'
      navigate(next, { replace: true })
    }
    // Your own name starts the family: there is nobody to compare with yet.
    if (props.me) write()
    else checks.guard(step, write)
  }

  return (
    <Screen
      title={props.me ? 'Add your name' : 'Add someone'}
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
          ? 'Only your first name is needed.'
          : 'A first name is enough. Everything else can come later.'}
      </p>
      <TaskForm onSave={save} problem={problem()} notice={checks.card()}>
        <PersonFields
          draft={draft()}
          onChange={setDraft}
          errors={errors()}
          self={props.me}
          fold={props.me}
        >
          <Show when={props.me}>
            <section class="notice" aria-labelledby="simple-title">
              <h2 id="simple-title">Will someone older use this phone?</h2>
              <SettingSwitch
                label="Simple mode"
                hint="Larger writing and buttons, words under every button, and your family as a list. You can change it later in Me."
                checked={settings().simpleMode}
                onCheckedChange={(simpleMode) => updateSettings({ simpleMode })}
              />
            </section>
          </Show>
        </PersonFields>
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
