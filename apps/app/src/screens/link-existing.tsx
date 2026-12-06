/** Screen 9: link two people who are already in the family. */
import {
  addChildOf,
  addParentOf,
  addPartnership,
  newId,
  randomIds,
  type ParentLinkType,
  type PersonId,
  type Step,
  type UnionKind,
} from '@tawi/domain'
import { Result } from 'effect'
import { createSignal, Show } from 'solid-js'
import { explain, LINK_TYPES, nameOf, possessive, shortName, UNION_KINDS } from '../data/words'
import { FORM_ID, TaskForm } from '../forms/task-form'
import { useAgeCheck } from '../forms/checks'
import { useReturn } from '../shell/history'
import { Screen } from '../shell/screen'
import { change, currentState, type Family } from '../state/family'
import { Button } from '../ui/button'
import { ChoiceGroup } from '../ui/choice-group'
import { ChoiceList } from '../ui/listbox'
import { WithPerson } from './guards'
import { PersonFinder } from './person-picker'
import { personLine } from './person-row'

type Tie = 'partner' | 'parent' | 'child'

const LinkScreen = (props: { id: PersonId; family: Family }) => {
  const done = useReturn()
  const name = () => shortName(props.family.state, props.id)
  const [tie, setTie] = createSignal<Tie>('partner')
  const [other, setOther] = createSignal<PersonId>()
  const [kind, setKind] = createSignal<UnionKind>('marriage-customary')
  const [type, setType] = createSignal<ParentLinkType>('biological')
  const [problem, setProblem] = createSignal('')
  const ages = useAgeCheck()

  const save = () => {
    const chosen = other()
    if (!chosen) return setProblem('Choose a person first.')
    const state = currentState()
    const mine = shortName(state, props.id)
    const theirs = shortName(state, chosen)
    const steps: Record<Tie, [string, Step]> = {
      partner: [
        `Linked ${mine} and ${theirs} as partners.`,
        (s) => addPartnership(s, props.id, chosen, { id: newId('union'), kind: kind() }),
      ],
      parent: [
        `Linked ${theirs} as a parent of ${mine}.`,
        (s) => addParentOf(s, props.id, { parent: chosen, type: type() }, randomIds),
      ],
      child: [
        `Linked ${theirs} as a child of ${mine}.`,
        (s) => addChildOf(s, props.id, { child: chosen, type: type() }, randomIds),
      ],
    }
    const [message, step] = steps[tie()]
    ages.guard(step, () => {
      const result = change(message, step)
      if (Result.isSuccess(result)) done(`/family/person/${props.id}`)
      else setProblem(explain(state, result.failure))
    })
  }

  return (
    <Screen
      title="Link two people"
      crumbs={[props.family.state.meta.title, nameOf(props.family.state, props.id)]}
      parent={`/family/person/${props.id}`}
      tab="family"
      actions={
        <Button block type="submit" form={FORM_ID}>
          Link them
        </Button>
      }
    >
      <ChoiceGroup<Tie>
        legend={`Who are they to ${name()}?`}
        value={tie()}
        onValueChange={(value) => {
          setTie(value)
          setProblem('')
        }}
        choices={[
          { value: 'partner', label: 'Husband, wife or partner' },
          { value: 'parent', label: `${possessive(name())} parent` },
          { value: 'child', label: `${possessive(name())} child` },
        ]}
      />
      <h2>Which person?</h2>
      <PersonFinder family={props.family} without={[props.id]}>
        {(ids) => (
          <ChoiceList
            label="Which person?"
            value={other() ?? null}
            onValueChange={(value) => {
              setOther(value as PersonId)
              setProblem('')
            }}
            choices={ids.map((id) => ({
              value: id,
              label: nameOf(props.family.state, id),
              detail: personLine(props.family, id) || undefined,
            }))}
          />
        )}
      </PersonFinder>
      <TaskForm onSave={save} problem={problem()} notice={ages.card()}>
        <Show
          when={tie() === 'partner'}
          fallback={
            <ChoiceGroup<ParentLinkType>
              legend="How are they parent and child?"
              value={type()}
              onValueChange={setType}
              choices={Object.entries(LINK_TYPES).map(([value, label]) => ({
                value: value as ParentLinkType,
                label,
              }))}
            />
          }
        >
          <ChoiceGroup<UnionKind>
            legend="How are they together?"
            value={kind()}
            onValueChange={setKind}
            choices={Object.entries(UNION_KINDS).map(([value, label]) => ({
              value: value as UnionKind,
              label,
            }))}
          />
        </Show>
      </TaskForm>
    </Screen>
  )
}

export const LinkExisting = () => (
  <WithPerson>{(id, family) => <LinkScreen id={id} family={family()} />}</WithPerson>
)
