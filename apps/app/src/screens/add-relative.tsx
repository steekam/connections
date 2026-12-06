/**
 * "Add a relative": choose what kind, then one form. Polygamy is the normal case here: several
 * partners, each in order, and children placed under their mother.
 */
import { useParams } from '@solidjs/router'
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
import { createSignal, Match, Show, Switch } from 'solid-js'
import { parseDate, emptyDate, type DateForm } from '../data/forms'
import { draftOf, newPerson, type DraftErrors, type PersonDraft } from '../data/person-draft'
import { childRole, parentRole, siblingRole } from '../data/relatives'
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
import { useAgeCheck } from '../forms/checks'
import { DateFields } from '../forms/date-fields'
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
import { List, ListRow } from '../ui/list'
import { WithPerson } from './guards'

type Props = { id: PersonId; family: Family }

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
      <p>Who would you like to add?</p>
      <List>
        <ListRow href={`${base()}/add/parent`} title="A parent" detail="Mother or father" />
        <ListRow href={`${base()}/add/partner`} title="A husband, wife or partner" />
        <ListRow href={`${base()}/add/child`} title="A child" />
        <ListRow href={`${base()}/add/sibling`} title="A brother or sister" />
        <ListRow
          href={`${base()}/relationship`}
          title="Someone already in the family"
          detail="Link two people"
        />
      </List>
    </Screen>
  )
}

export const AddRelativeChooser = () => (
  <WithPerson>{(id, family) => <ChooserScreen id={id} family={family()} />}</WithPerson>
)

/** The state every "add" form shares: a new person's boxes, errors and the return home. */
const useNewRelative = (id: PersonId, initial: Partial<PersonDraft> = {}) => {
  const done = useReturn()
  const [draft, setDraft] = createSignal<PersonDraft>({ ...draftOf(undefined), ...initial })
  const [errors, setErrors] = createSignal<DraftErrors>({})
  const [problem, setProblem] = createSignal('')
  const ages = useAgeCheck()

  return {
    draft,
    setDraft,
    errors,
    setErrors,
    problem,
    setProblem,
    /** Runs the steps as one change, then goes back to where the person started. */
    finish(message: string, steps: Step[]) {
      const before = currentState()
      const step = (state: TreeState) => chain(state, steps)
      ages.guard(step, () => {
        const result = change(message, step)
        if (Result.isSuccess(result)) done(`/family/person/${id}`)
        else setProblem(explain(before, result.failure))
      })
    },
    notice: ages.card,
  }
}

type FormShellProps = Props & {
  title: string
  onSave: () => void
  problem: string
  notice: import('@solidjs/web').JSX.Element
  children: import('@solidjs/web').JSX.Element
}

const FormShell = (props: FormShellProps) => (
  <Screen
    title={props.title}
    crumbs={[props.family.state.meta.title, nameOf(props.family.state, props.id)]}
    parent={`/family/person/${props.id}/add-relative`}
    tab="family"
    actions={
      <Button block type="submit" form={FORM_ID}>
        Save
      </Button>
    }
  >
    <TaskForm onSave={props.onSave} problem={props.problem} notice={props.notice}>
      {props.children}
    </TaskForm>
  </Screen>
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
  const form = useNewRelative(props.id)
  const state = props.family.state
  const name = shortName(state, props.id)
  const unions = activeUnions(state, props.id)
  const partners = unions.map((union) => ({
    id: otherPartner(union, props.id),
    title: partnerTitle(state, props.id, union),
  }))
  const only = partners.length === 1 ? partners[0]!.id : undefined
  // With several partners nobody is guessed: the person has to say whose child it is.
  const [other, setOther] = createSignal<string>(only ?? (partners.length === 0 ? UNKNOWN : ''))
  const [otherName, setOtherName] = createSignal('')
  const [type, setType] = createSignal<ParentLinkType>('biological')
  const [otherError, setOtherError] = createSignal('')
  const [nameError, setNameError] = createSignal('')

  const twin = () => {
    const given = form.draft().name.given?.trim().toLocaleLowerCase()
    if (!given) return undefined
    return Object.values(state.parentLinks).find(
      (l) =>
        !l.removed &&
        l.parentId === props.id &&
        props.family.index.person(l.childId) &&
        shortName(state, l.childId).toLocaleLowerCase() === given,
    )?.childId
  }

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
    )
  }

  return (
    <FormShell
      {...props}
      title={`Add a child of ${name}`}
      onSave={save}
      problem={form.problem()}
      notice={form.notice()}
    >
      <PersonFields draft={form.draft()} onChange={form.setDraft} errors={form.errors()} fold />
      <Show when={twin()}>
        <p class="hint-card">
          {name} already has a child with this first name. If it is the same person, go back and do
          not add them again.
        </p>
      </Show>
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
      <Show when={other() === OTHER}>
        <TextField
          label="The other parent’s first name"
          error={nameError()}
          autocomplete="off"
          onValueChange={setOtherName}
        />
      </Show>
      <ChoiceGroup<ParentLinkType>
        legend={`How is this child ${possessive(name)}?`}
        value={type()}
        onValueChange={setType}
        choices={linkChoices(name)}
      />
    </FormShell>
  )
}

const PartnerForm = (props: Props) => {
  const state = props.family.state
  const me = state.persons[props.id]!
  const name = shortName(state, props.id)
  const existing = activeUnions(state, props.id).length
  const guess: Sex = me.sex === 'male' ? 'female' : me.sex === 'female' ? 'male' : 'unknown'
  const form = useNewRelative(props.id, { sex: guess })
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
    )
  }

  return (
    <FormShell
      {...props}
      title={title()}
      onSave={save}
      problem={form.problem()}
      notice={form.notice()}
    >
      <ChoiceGroup<Sex>
        legend="Who are you adding?"
        value={form.draft().sex}
        onValueChange={(sex) => form.setDraft((d) => ({ ...d, sex }))}
        choices={sexChoices('A woman', 'A man', 'Not said')}
      />
      <PersonFields
        draft={form.draft()}
        onChange={form.setDraft}
        errors={form.errors()}
        askSex={false}
        fold
      />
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
      <ChoiceGroup<UnionKind>
        legend="How are they together?"
        value={kind()}
        onValueChange={setKind}
        choices={Object.entries(UNION_KINDS).map(([value, label]) => ({
          value: value as UnionKind,
          label,
        }))}
      />
      <Disclosure label="More about them together" open={startError() !== ''}>
        <ChoiceGroup<UnionStatus>
          legend="And now?"
          value={status()}
          onValueChange={setStatus}
          choices={Object.entries(UNION_STATUSES)
            .filter(([value]) => value !== 'annulled')
            .map(([value, label]) => ({ value: value as UnionStatus, label }))}
        />
        <DateFields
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
  const form = useNewRelative(props.id, {
    sex: has('female') && !has('male') ? 'male' : 'female',
  })
  const [unnamed, setUnnamed] = createSignal(false)
  const [type, setType] = createSignal<ParentLinkType>('biological')
  const [couple, setCouple] = createSignal('')
  const [coupleError, setCoupleError] = createSignal('')
  const others = parents.slice(0, 2)

  const word = () =>
    parentRole({ ...state.persons[props.id]!, sex: form.draft().sex }, 'biological')

  const save = () => {
    const entry = unnamed() ? undefined : newPerson(form.draft(), stamp())
    form.setErrors(entry && Result.isFailure(entry) ? entry.failure : {})
    const ask = others.length > 0 && couple() === ''
    setCoupleError(ask ? 'Choose one, or “No, or not sure”.' : '')
    if ((entry && Result.isFailure(entry)) || ask) return
    const parent =
      entry && Result.isSuccess(entry)
        ? entry.success.person
        : createPlaceholder({ ...stamp(), sex: form.draft().sex })
    const coupleWith = couple() && couple() !== UNKNOWN ? (couple() as PersonId) : undefined
    const added = entry ? form.draft().name.given!.trim() : `an unknown ${word()}`
    form.finish(`Added ${added} as ${possessive(name)} ${word()}.`, [
      (s) =>
        addParentOf(
          s,
          props.id,
          { parent, type: type(), ...(coupleWith ? { coupleWith } : {}) },
          randomIds,
        ),
      ...(entry && Result.isSuccess(entry) ? entry.success.details : []),
    ])
  }

  return (
    <FormShell
      {...props}
      title={`Add ${possessive(name)} ${word()}`}
      onSave={save}
      problem={form.problem()}
      notice={form.notice()}
    >
      <ChoiceGroup<Sex>
        legend="Who are you adding?"
        value={form.draft().sex}
        onValueChange={(sex) => form.setDraft((d) => ({ ...d, sex }))}
        choices={sexChoices('Mother', 'Father', 'Parent')}
      />
      <SettingSwitch
        label="I do not know their name"
        checked={unnamed()}
        onCheckedChange={setUnnamed}
      />
      <Show when={!unnamed()}>
        <PersonFields
          draft={form.draft()}
          onChange={form.setDraft}
          errors={form.errors()}
          askSex={false}
          fold
        />
      </Show>
      <ChoiceGroup<ParentLinkType>
        legend={`How is ${name} their child?`}
        value={type()}
        onValueChange={setType}
        choices={linkChoices('them').map((c) =>
          c.value === 'guardian'
            ? { value: c.value, label: 'They are the guardian' }
            : c.value === 'step'
              ? { value: c.value, label: c.label, detail: 'Not born to them' }
              : c,
        )}
      />
      <Show when={others.length > 0}>
        <ChoiceGroup<string>
          legend="Are they a couple with a parent already here?"
          error={coupleError()}
          value={couple()}
          onValueChange={(value) => {
            setCouple(value)
            setCoupleError('')
          }}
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
  const form = useNewRelative(props.id)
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
    )
  }

  return (
    <FormShell
      {...props}
      title={`Add a brother or sister of ${name}`}
      onSave={save}
      problem={form.problem()}
      notice={form.notice()}
    >
      <PersonFields draft={form.draft()} onChange={form.setDraft} errors={form.errors()} fold />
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

export const AddRelative = () => {
  const params = useParams()

  return (
    <WithPerson>
      {(id, family) => (
        <Show when={params.relative as string} keyed>
          {(relative) => (
            <Switch fallback={<ChooserScreen id={id} family={family()} />}>
              <Match when={relative === 'child'}>
                <ChildForm id={id} family={family()} />
              </Match>
              <Match when={relative === 'partner'}>
                <PartnerForm id={id} family={family()} />
              </Match>
              <Match when={relative === 'parent'}>
                <ParentForm id={id} family={family()} />
              </Match>
              <Match when={relative === 'sibling'}>
                <SiblingForm id={id} family={family()} />
              </Match>
            </Switch>
          )}
        </Show>
      )}
    </WithPerson>
  )
}
