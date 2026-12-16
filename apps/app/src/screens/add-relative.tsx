/**
 * "Add a relative": choose what kind, then one form. Polygamy is the normal case here: several
 * partners, each in order, and children placed under their mother.
 */
import { useParams } from '@solidjs/router'
import type { JSX } from '@solidjs/web'
import {
  activeUnions,
  addChildOf,
  addParentOf,
  addPartnership,
  addPerson,
  addSiblingOf,
  chain,
  createPlaceholder,
  newId,
  otherPartner,
  parentsOf,
  randomIds,
  type ParentLinkType,
  type PersonId,
  type Sex,
  type Step,
  type TreeState,
  type UnionKind,
  type UnionStatus,
} from '@tawi/domain'
import { Result } from 'effect'
import { createSignal, Match, Show, Switch, untrack } from 'solid-js'
import { parseDate, emptyDate, type DateForm } from '../data/forms'
import { draftOf, newPerson, type DraftErrors, type PersonDraft } from '../data/person-draft'
import { childRole, newParentType, parentRole, siblingRole } from '../data/relatives'
import {
  explain,
  nameOf,
  ordinal,
  partnerTitle,
  partnerWord,
  possessive,
  shortName,
  UNION_KINDS,
  UNION_STATUSES,
} from '../data/words'
import { useChecks } from '../forms/checks'
import { YearField } from '../forms/date-fields'
import { FORM_ID, TaskForm } from '../forms/task-form'
import { PersonFields } from '../forms/person-fields'
import { useReturn } from '../shell/history'
import { Screen } from '../shell/screen'
import { change, currentState, stamp, type Family } from '../state/family'
import { Button } from '../ui/button'
import { ChoiceGroup } from '../ui/choice-group'
import { Disclosure } from '../ui/disclosure'
import { SettingSwitch } from '../ui/switch'
import { TextField } from '../ui/text-field'
import { WithPerson } from './guards'
import { RelativeChoices } from './relative-choices'

export type Relative = 'parent' | 'sibling' | 'child' | 'partner'

export type FormShellProps = {
  title: string
  onSave: () => void
  problem: string
  notice: JSX.Element
  children: JSX.Element
}

/** An add form shown over the tree instead of on a page of its own. */
export type AddPanel = {
  Shell: (props: FormShellProps) => JSX.Element
  /** The other parent of a child, already answered by where the keeper tapped. */
  otherParent?: PersonId
  onAdded: (added: PersonId, otherParent?: PersonId) => void
}

type Props = {
  id: PersonId
  family: Family
  panel?: AddPanel
  /** The other parent chosen for the last child, offered again after "Save and add another". */
  chosen?: PersonId
  /** On a page of its own: saved, and the same form is wanted again, empty. */
  onAnother?: (otherParent?: PersonId) => void
}

const ChooserScreen = (props: Props) => {
  const base = () => `/family/person/${props.id}`
  const name = () => shortName(props.family.state, props.id)

  return (
    <Screen
      title={`Add a relative of ${name()}`}
      crumbs={[props.family.state.meta.title]}
      parent={base()}
      tab="family"
    >
      <RelativeChoices id={props.id} />
    </Screen>
  )
}

export const AddRelativeChooser = () => (
  <WithPerson>{(id, family) => <ChooserScreen id={id} family={family()} />}</WithPerson>
)

/** The state every "add" form shares: a new person's boxes, errors and the return home. */
const useNewRelative = (props: Props, initial: Partial<PersonDraft> = {}) => {
  const done = useReturn()
  const [draft, setDraft] = createSignal<PersonDraft>({ ...draftOf(undefined), ...initial })
  const [errors, setErrors] = createSignal<DraftErrors>({})
  const [problem, setProblem] = createSignal('')
  const ages = useChecks()
  const wanted = { another: false }

  return {
    wanted,
    draft,
    setDraft,
    errors,
    setErrors,
    problem,
    setProblem,
    /** Runs the steps as one change, then goes back to where the person started. */
    finish(message: string, steps: Step[], added: PersonId, otherParent?: PersonId) {
      const before = currentState()
      const step = (state: TreeState) => chain(state, steps)
      ages.guard(step, () => {
        const result = change(message, step)
        if (Result.isFailure(result)) setProblem(explain(before, result.failure))
        else if (props.panel) props.panel.onAdded(added, otherParent)
        else if (wanted.another) props.onAnother!(otherParent)
        else done(`/family/person/${props.id}`)
      })
    },
    notice: ages.card,
  }
}

/** Which of the two buttons sent the form, on a page of its own. */
type Wanted = { wanted: { another: boolean } }

const FormShell = (props: Props & FormShellProps & Wanted) => (
  <Show
    when={props.panel}
    fallback={
      <Screen
        title={props.title}
        crumbs={[props.family.state.meta.title, nameOf(props.family.state, props.id)]}
        parent={`/family/person/${props.id}/add-relative`}
        tab="family"
        actions={
          <>
            <Button
              block
              type="submit"
              form={FORM_ID}
              onClick={() => (props.wanted.another = false)}
            >
              Save
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                props.wanted.another = true
                ;(document.getElementById(FORM_ID) as HTMLFormElement).requestSubmit()
              }}
            >
              Save and add another
            </Button>
          </>
        }
      >
        <TaskForm onSave={props.onSave} problem={props.problem} notice={props.notice}>
          {props.children}
        </TaskForm>
      </Screen>
    }
  >
    {(panel) => {
      const Shell = untrack(() => panel().Shell)
      return (
        <Shell
          title={props.title}
          onSave={props.onSave}
          problem={props.problem}
          notice={props.notice}
        >
          {props.children}
        </Shell>
      )
    }}
  </Show>
)

const sexChoices = (female: string, male: string, other: string) =>
  [
    { value: 'female', label: female },
    { value: 'male', label: male },
    { value: 'unknown', label: other },
  ] as { value: Sex; label: string }[]

const linkChoices = (name: string): { value: ParentLinkType; label: string; detail?: string }[] => [
  { value: 'biological', label: 'Born to them' },
  { value: 'adopted', label: 'Adopted' },
  { value: 'step', label: 'Step-child', detail: `Not born to ${name}` },
  { value: 'foster', label: 'Foster child' },
  { value: 'guardian', label: `${name} is their guardian` },
  { value: 'unknown', label: 'Not sure' },
]

const OTHER = 'other'
const UNKNOWN = 'unknown'

const ChildForm = (props: Props) => {
  const form = useNewRelative(props)
  const state = props.family.state
  const name = shortName(state, props.id)
  const unions = activeUnions(state, props.id)
  const partners = unions.map((union) => ({
    id: otherPartner(union, props.id),
    title: partnerTitle(state, props.id, union),
  }))
  const tapped = props.panel?.otherParent
  const only = tapped ?? (partners.length === 1 ? partners[0]!.id : undefined)
  // With several partners nobody is guessed: the person has to say whose child it is.
  const [other, setOther] = createSignal<string>(
    only ?? props.chosen ?? (partners.length === 0 ? UNKNOWN : ''),
  )
  const [otherName, setOtherName] = createSignal('')
  const [type, setType] = createSignal<ParentLinkType>('biological')
  const [otherError, setOtherError] = createSignal('')
  const [nameError, setNameError] = createSignal('')

  const save = () => {
    const entry = newPerson(form.draft(), stamp())
    form.setErrors(Result.isFailure(entry) ? entry.failure : {})
    setOtherError(other() === '' ? 'Choose the other parent, or “Not known”.' : '')
    setNameError(other() === OTHER && !otherName().trim() ? 'Type their name.' : '')
    if (Result.isFailure(entry) || other() === '' || (other() === OTHER && !otherName().trim()))
      return

    const myself = state.persons[props.id]!
    const someone =
      other() === OTHER
        ? newPerson(
            {
              ...draftOf(undefined),
              name: { given: otherName().trim() },
              sex: myself.sex === 'male' ? 'female' : myself.sex === 'female' ? 'male' : 'unknown',
            },
            stamp(),
          )
        : undefined
    const otherPerson = someone && Result.isSuccess(someone) ? someone.success.person : undefined
    const otherParentId = otherPerson
      ? otherPerson.id
      : other() === UNKNOWN || other() === OTHER
        ? undefined
        : (other() as PersonId)

    const given = form.draft().name.given!.trim()
    form.finish(
      `Added ${given} as ${possessive(name)} ${childRole(entry.success.person, type())}.`,
      [
        ...(otherPerson ? [(s: TreeState) => addPerson(s, otherPerson)] : []),
        (s) =>
          addChildOf(
            s,
            props.id,
            {
              child: entry.success.person,
              type: type(),
              ...(otherParentId ? { otherParentId } : {}),
            },
            randomIds,
          ),
        ...entry.success.details,
      ],
      entry.success.person.id,
      otherParentId,
    )
  }

  return (
    <FormShell
      {...props}
      wanted={form.wanted}
      title={
        tapped ? `Add a child of ${name} and ${shortName(state, tapped)}` : `Add a child of ${name}`
      }
      onSave={save}
      problem={form.problem()}
      notice={form.notice()}
    >
      <PersonFields draft={form.draft()} onChange={form.setDraft} errors={form.errors()} short />
      <Show when={!tapped}>
        <ChoiceGroup<string>
          legend="Who is the other parent?"
          error={otherError()}
          value={other()}
          onValueChange={(value) => {
            setOther(value)
            setOtherError('')
          }}
          choices={[
            ...partners.map((p) => ({
              value: p.id as string,
              label: nameOf(state, p.id),
              detail: `${possessive(name)} ${p.title}`,
            })),
            { value: OTHER, label: 'Someone else' },
            { value: UNKNOWN, label: 'Not known' },
          ]}
        />
      </Show>
      <Show when={other() === OTHER}>
        <TextField
          label="The other parent’s first name"
          error={nameError()}
          autocomplete="off"
          onValueChange={setOtherName}
        />
      </Show>
      <Disclosure label="Adopted, step or foster child?" open={type() !== 'biological'}>
        <ChoiceGroup<ParentLinkType>
          legend={`How is this child ${possessive(name)}?`}
          value={type()}
          onValueChange={setType}
          choices={linkChoices(name)}
        />
      </Disclosure>
    </FormShell>
  )
}

const PartnerForm = (props: Props) => {
  const state = props.family.state
  const me = state.persons[props.id]!
  const name = shortName(state, props.id)
  const existing = activeUnions(state, props.id).length
  const guess: Sex = me.sex === 'male' ? 'female' : me.sex === 'female' ? 'male' : 'unknown'
  const form = useNewRelative(props, { sex: guess })
  const [kind, setKind] = createSignal<UnionKind>('marriage-customary')
  // Nothing about how things stand now is recorded unless someone says.
  const [status, setStatus] = createSignal<UnionStatus>('unknown')
  const [start, setStart] = createSignal<DateForm>(emptyDate)
  const [startError, setStartError] = createSignal('')
  const [rank, setRank] = createSignal(existing + 1)

  const word = () => partnerWord({ ...me, sex: form.draft().sex }, { kind: kind() })
  const title = () => {
    const which = existing > 0 ? `${ordinal(rank())} ` : ''
    return `Add ${possessive(name)} ${which}${word()}`
  }

  const save = () => {
    const entry = newPerson(form.draft(), stamp())
    const began = parseDate(start())
    form.setErrors(Result.isFailure(entry) ? entry.failure : {})
    setStartError(Result.isSuccess(began) ? '' : began.failure)
    if (Result.isFailure(entry) || Result.isFailure(began)) return
    form.finish(
      `Added ${form.draft().name.given!.trim()} as ${possessive(name)} ${existing > 0 ? `${ordinal(rank())} ` : ''}${word()}.`,
      [
        (s) =>
          addPartnership(
            s,
            props.id,
            entry.success.person,
            {
              id: newId('union'),
              kind: kind(),
              status: status(),
              ...(began.success ? { start: began.success } : {}),
            },
            rank(),
          ),
        ...entry.success.details,
      ],
      entry.success.person.id,
    )
  }

  return (
    <FormShell
      {...props}
      wanted={form.wanted}
      title={title()}
      onSave={save}
      problem={form.problem()}
      notice={form.notice()}
    >
      <PersonFields draft={form.draft()} onChange={form.setDraft} errors={form.errors()} short />
      <Show when={existing > 0}>
        <ChoiceGroup<string>
          legend={`Which ${word()} is this?`}
          value={String(rank())}
          onValueChange={(value) => setRank(Number(value))}
          choices={Array.from({ length: existing + 1 }, (_, i) => ({
            value: String(i + 1),
            label: `${ordinal(i + 1).replace(/^./, (c) => c.toUpperCase())} ${word()}`,
          }))}
        />
      </Show>
      <Disclosure label="How they are together" open={startError() !== ''}>
        <ChoiceGroup<UnionKind>
          legend="How are they together?"
          value={kind()}
          onValueChange={setKind}
          choices={Object.entries(UNION_KINDS).map(([value, label]) => ({
            value: value as UnionKind,
            label,
          }))}
        />
        <ChoiceGroup<UnionStatus>
          legend="And now?"
          value={status()}
          onValueChange={setStatus}
          choices={Object.entries(UNION_STATUSES)
            .filter(([value]) => value !== 'annulled')
            .map(([value, label]) => ({ value: value as UnionStatus, label }))}
        />
        <YearField
          label="Year they came together"
          value={start()}
          error={startError()}
          onChange={(patch) => setStart((d) => ({ ...d, ...patch }))}
        />
      </Disclosure>
    </FormShell>
  )
}

const ParentForm = (props: Props) => {
  const state = props.family.state
  const name = shortName(state, props.id)
  const parents = parentsOf(props.family.index, props.id)
  const has = (sex: Sex) => parents.some((p) => p.parent.sex === sex)
  const form = useNewRelative(props, {
    sex: has('female') && !has('male') ? 'male' : 'female',
  })
  const [unnamed, setUnnamed] = createSignal(false)
  const [type, setType] = createSignal<ParentLinkType>(newParentType(props.family, props.id))
  const [couple, setCouple] = createSignal(UNKNOWN)
  const others = parents.slice(0, 2)

  const word = () =>
    parentRole({ ...state.persons[props.id]!, sex: form.draft().sex }, 'biological')

  const who = () => (
    <ChoiceGroup<Sex>
      legend="Who are you adding?"
      value={form.draft().sex}
      onValueChange={(sex) => form.setDraft((d) => ({ ...d, sex }))}
      choices={sexChoices('Mother', 'Father', 'Parent')}
    />
  )

  const save = () => {
    const entry = unnamed() ? undefined : newPerson(form.draft(), stamp())
    form.setErrors(entry && Result.isFailure(entry) ? entry.failure : {})
    if (entry && Result.isFailure(entry)) return
    const parent =
      entry && Result.isSuccess(entry)
        ? entry.success.person
        : createPlaceholder({ ...stamp(), sex: form.draft().sex })
    const coupleWith = couple() !== UNKNOWN ? (couple() as PersonId) : undefined
    const added = entry ? form.draft().name.given!.trim() : `an unknown ${word()}`
    form.finish(
      `Added ${added} as ${possessive(name)} ${word()}.`,
      [
        (s) =>
          addParentOf(
            s,
            props.id,
            { parent, type: type(), ...(coupleWith ? { coupleWith } : {}) },
            randomIds,
          ),
        ...(entry && Result.isSuccess(entry) ? entry.success.details : []),
      ],
      parent.id,
    )
  }

  return (
    <FormShell
      {...props}
      wanted={form.wanted}
      title={`Add ${possessive(name)} ${word()}`}
      onSave={save}
      problem={form.problem()}
      notice={form.notice()}
    >
      <Show
        when={!unnamed()}
        fallback={
          <>
            {who()}
            <SettingSwitch
              label="I do not know their name"
              checked={unnamed()}
              onCheckedChange={setUnnamed}
            />
          </>
        }
      >
        <PersonFields
          draft={form.draft()}
          onChange={form.setDraft}
          errors={form.errors()}
          askSex={false}
          short
        >
          {who()}
        </PersonFields>
        <SettingSwitch
          label="I do not know their name"
          checked={unnamed()}
          onCheckedChange={setUnnamed}
        />
      </Show>
      <Show when={newParentType(props.family, props.id) !== 'biological'}>
        <p class="hint-card">
          {name} already has two birth parents, so this person is added another way.
        </p>
      </Show>
      <Disclosure
        label="Adopted, step or foster parent?"
        open={type() !== 'biological' || newParentType(props.family, props.id) !== 'biological'}
      >
        <ChoiceGroup<ParentLinkType>
          legend={`How is ${name} their child?`}
          value={type()}
          onValueChange={setType}
          choices={linkChoices('them').map((c) =>
            c.value === 'guardian'
              ? { value: c.value, label: 'They are the guardian' }
              : c.value === 'step'
                ? { value: c.value, label: 'Step-parent', detail: 'Not born to them' }
                : c,
          )}
        />
      </Disclosure>
      <Show when={others.length > 0}>
        <ChoiceGroup<string>
          legend="Are they a couple with a parent already here?"
          value={couple()}
          onValueChange={setCouple}
          choices={[
            ...others.map((p) => ({
              value: p.parent.id as string,
              label: `Yes, with ${nameOf(state, p.parent.id)}`,
            })),
            { value: UNKNOWN, label: 'No, or not sure' },
          ]}
        />
      </Show>
    </FormShell>
  )
}

const ALL = 'all'
const NONE: PersonId[] = []

const SiblingForm = (props: Props) => {
  const state = props.family.state
  const name = shortName(state, props.id)
  const parents = parentsOf(props.family.index, props.id).map((p) => p.parent.id)
  const form = useNewRelative(props)
  const [shared, setShared] = createSignal<string>(ALL)

  const save = () => {
    const entry = newPerson(form.draft(), stamp())
    form.setErrors(Result.isFailure(entry) ? entry.failure : {})
    if (Result.isFailure(entry)) return
    const with_ = parents.length === 0 ? NONE : shared() === ALL ? parents : [shared() as PersonId]
    form.finish(
      `Added ${form.draft().name.given!.trim()} as ${possessive(name)} ${siblingRole(entry.success.person, 'full')}.`,
      [
        (s) => addSiblingOf(s, props.id, entry.success.person, with_, stamp(), randomIds),
        ...entry.success.details,
      ],
      entry.success.person.id,
    )
  }

  return (
    <FormShell
      {...props}
      wanted={form.wanted}
      title={`Add a brother or sister of ${name}`}
      onSave={save}
      problem={form.problem()}
      notice={form.notice()}
    >
      <PersonFields draft={form.draft()} onChange={form.setDraft} errors={form.errors()} short />
      <Show
        when={parents.length > 0}
        fallback={
          <p class="hint-card">
            We do not know {possessive(name)} parents yet, so we will note one unnamed parent that
            they share. You can add the name later.
          </p>
        }
      >
        <Show when={parents.length > 1}>
          <ChoiceGroup<string>
            legend="Which parents do they share?"
            value={shared()}
            onValueChange={setShared}
            choices={[
              {
                value: ALL,
                label: parents.map((id) => shortName(state, id)).join(' and '),
              },
              ...parents.map((id) => ({
                value: id as string,
                label: `Only ${shortName(state, id)}`,
              })),
            ]}
          />
        </Show>
      </Show>
    </FormShell>
  )
}

/** The form for one kind of relative; `fallback` when the kind is not one of the four. */
export const RelativeForm = (props: Props & { relative: string; fallback?: JSX.Element }) => (
  <Switch fallback={props.fallback}>
    <Match when={props.relative === 'child'}>
      <ChildForm {...props} />
    </Match>
    <Match when={props.relative === 'partner'}>
      <PartnerForm {...props} />
    </Match>
    <Match when={props.relative === 'parent'}>
      <ParentForm {...props} />
    </Match>
    <Match when={props.relative === 'sibling'}>
      <SiblingForm {...props} />
    </Match>
  </Switch>
)

export const AddRelative = () => {
  const params = useParams()
  /** A new object for each "Save and add another", so that the form starts empty. */
  const [round, setRound] = createSignal<{ chosen?: PersonId }>({})

  return (
    <WithPerson>
      {(id, family) => (
        <Show when={params.relative as string} keyed>
          {(relative) => (
            <Show when={round()} keyed>
              {(again) => (
                <RelativeForm
                  id={id}
                  family={family()}
                  relative={relative}
                  chosen={again.chosen}
                  onAnother={(chosen) => setRound({ chosen })}
                  fallback={<ChooserScreen id={id} family={family()} />}
                />
              )}
            </Show>
          )}
        </Show>
      )}
    </WithPerson>
  )
}
