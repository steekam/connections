import { chain, personDetails, type PersonId, type TreeState } from '@tawi/domain'
import { Result } from 'effect'
import { createSignal } from 'solid-js'
import { draftOf, editsOf, type DraftErrors } from '../data/person-draft'
import { explain, nameOf, shortName } from '../data/words'
import { useChecks } from '../forms/checks'
import { FORM_ID, TaskForm } from '../forms/task-form'
import { PersonFields } from '../forms/person-fields'
import { useReturn } from '../shell/history'
import { Screen } from '../shell/screen'
import { change, currentState, type Family } from '../state/family'
import { Button } from '../ui/button'
import { WithPerson } from './guards'

const EditScreen = (props: { id: PersonId; family: Family }) => {
  const done = useReturn()
  const [draft, setDraft] = createSignal(draftOf(currentState(), props.id))
  const [errors, setErrors] = createSignal<DraftErrors>({})
  const [problem, setProblem] = createSignal('')
  const person = () => `/family/person/${props.id}`
  const ages = useChecks()

  const save = () => {
    const state = currentState()
    const edit = editsOf(state, props.id, draft())
    setErrors(Result.isFailure(edit) ? edit.failure : {})
    if (Result.isFailure(edit)) return
    if (edit.success.steps.length === 0) return done(person())
    const step = (s: TreeState) => chain(s, edit.success.steps)
    ages.guard(step, () => {
      const result = change(`Changed ${nameOf(state, props.id)}’s details.`, step)
      if (Result.isSuccess(result)) done(person())
      else setProblem(explain(state, result.failure))
    })
  }

  return (
    <Screen
      title={`Change ${shortName(props.family.state, props.id)}’s details`}
      crumbs={[props.family.state.meta.title]}
      parent={person()}
      tab="family"
      actions={
        <Button block type="submit" form={FORM_ID}>
          Save
        </Button>
      }
    >
      <TaskForm onSave={save} problem={problem()} notice={ages.card()}>
        <PersonFields
          draft={draft()}
          onChange={setDraft}
          errors={errors()}
          stored={personDetails(currentState(), props.id)}
          self={props.family.device.meId === props.id}
        />
      </TaskForm>
    </Screen>
  )
}

export const EditPerson = () => (
  <WithPerson>{(id, family) => <EditScreen id={id} family={family()} />}</WithPerson>
)
