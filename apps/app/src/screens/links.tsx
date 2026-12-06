/** Change or remove how one person is linked to others. */
import { useParams } from '@solidjs/router'
import {
  activeUnions,
  chain,
  editParentLink,
  editUnion,
  moveUnion,
  otherPartner,
  removeRecord,
  tombstone,
  unionDetails,
  type ParentLink,
  type ParentLinkType,
  type PersonId,
  type Step,
  type TreeState,
  type Union,
  type UnionKind,
  type UnionStatus,
} from '@tawi/domain'
import { Result } from 'effect'
import { createSignal, For, Match, Show, Switch } from 'solid-js'
import { dateFormOf, parseDate, type DateForm } from '../data/forms'
import { childRole, parentRole } from '../data/relatives'
import {
  explain,
  LINK_TYPES,
  nameOf,
  ordinal,
  partnerTitle,
  possessive,
  shortName,
  UNION_KINDS,
  UNION_STATUSES,
} from '../data/words'
import { DateFields } from '../forms/date-fields'
import { useAgeCheck } from '../forms/checks'
import { FORM_ID, TaskForm } from '../forms/task-form'
import { useReturn } from '../shell/history'
import { Screen } from '../shell/screen'
import { change, currentState, stamp, type Family } from '../state/family'
import { Button } from '../ui/button'
import { ChoiceGroup } from '../ui/choice-group'
import { List, ListRow } from '../ui/list'
import { WithPerson } from './guards'

type Props = { id: PersonId; family: Family }

const LinksScreen = (props: Props) => {
  const base = () => `/family/person/${props.id}`
  const state = () => props.family.state
  const name = () => shortName(state(), props.id)
  const rows = () => {
    const { index } = props.family
    const unions = activeUnions(state(), props.id).map((union) => ({
      id: union.id as string,
      title: nameOf(state(), otherPartner(union, props.id)),
      detail: `${possessive(name())} ${partnerTitle(state(), props.id, union)}`,
    }))
    const parents = index.linksOfChild(props.id).map((link) => ({
      id: link.id as string,
      title: nameOf(state(), link.parentId),
      detail: `${possessive(name())} ${parentRole(state().persons[link.parentId]!, link.type)}`,
    }))
    const children = index.linksOfParent(props.id).map((link) => ({
      id: link.id as string,
      title: nameOf(state(), link.childId),
      detail: `${possessive(name())} ${childRole(state().persons[link.childId]!, link.type)}`,
    }))
    return [...parents, ...unions, ...children]
  }

  return (
    <Screen
      title={`${possessive(name())} family links`}
      crumbs={[state().meta.title]}
      parent={base()}
      tab="family"
      actions={
        <Button block href={base()}>
          Done
        </Button>
      }
    >
      <Show when={rows().length > 0} fallback={<p>{name()} is not linked to anyone yet.</p>}>
        <p>Tap a link to change it or remove it.</p>
        <List>
          <For each={rows()}>
            {(row) => (
              <ListRow href={`${base()}/links/${row.id}`} title={row.title} detail={row.detail} />
            )}
          </For>
        </List>
      </Show>
      <Button variant="secondary" block href={`${base()}/relationship`}>
        Link to someone already here
      </Button>
    </Screen>
  )
}

export const Links = () => (
  <WithPerson>{(id, family) => <LinksScreen id={id} family={family()} />}</WithPerson>
)

const useLinkSave = (id: PersonId) => {
  const done = useReturn()
  const [problem, setProblem] = createSignal('')
  const fallback = `/family/person/${id}`
  const ages = useAgeCheck()

  return {
    problem,
    setProblem,
    apply(message: string, steps: Step[]) {
      if (steps.length === 0) return done(fallback)
      const before = currentState()
      const step = (state: TreeState) => chain(state, steps)
      ages.guard(step, () => {
        const result = change(message, step)
        if (Result.isSuccess(result)) done(fallback)
        else setProblem(explain(before, result.failure))
      })
    },
    notice: ages.card,
  }
}

type FormProps = Props & {
  title: string
  onSave: () => void
  onRemove: () => void
  problem: string
  notice: import('@solidjs/web').JSX.Element
  children: import('@solidjs/web').JSX.Element
}

const LinkForm = (props: FormProps) => (
  <Screen
    title={props.title}
    crumbs={[props.family.state.meta.title]}
    parent={`/family/person/${props.id}/links`}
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
    <Button variant="secondary" block onClick={() => props.onRemove()}>
      Remove this link
    </Button>
  </Screen>
)

const UnionEdit = (props: Props & { union: Union }) => {
  const initial = currentState()
  const union = initial.unions[props.union.id]!
  const stored = unionDetails(initial, union.id)
  const other = otherPartner(union, props.id)
  const pair = `${shortName(initial, props.id)} and ${shortName(initial, other)}`
  const unions = activeUnions(initial, props.id)
  const place = unions.findIndex((u) => u.id === union.id) + 1
  const save = useLinkSave(props.id)
  const [kind, setKind] = createSignal<UnionKind>(union.kind)
  const [status, setStatus] = createSignal<UnionStatus>(union.status)
  const [start, setStart] = createSignal<DateForm>(dateFormOf(stored.start))
  const [end, setEnd] = createSignal<DateForm>(dateFormOf(stored.end))
  const [rank, setRank] = createSignal(place)
  const [errors, setErrors] = createSignal<{ start?: string; end?: string }>({})

  const onSave = () => {
    const began = parseDate(start(), stored.start)
    const ended = parseDate(end(), stored.end)
    setErrors({
      ...(Result.isFailure(began) ? { start: began.failure } : {}),
      ...(Result.isFailure(ended) ? { end: ended.failure } : {}),
    })
    if (Result.isFailure(began) || Result.isFailure(ended)) return
    const patch = {
      ...(kind() === union.kind ? {} : { kind: kind() }),
      ...(status() === union.status ? {} : { status: status() }),
      ...(began.success === undefined ? {} : { start: began.success }),
      ...(ended.success === undefined ? {} : { end: ended.success }),
    }
    const steps: Step[] = []
    if (Object.keys(patch).length > 0) steps.push((s) => editUnion(s, union.id, patch))
    if (rank() !== place) steps.push((s) => moveUnion(s, union.id, props.id, rank()))
    save.apply(`Changed how ${pair} are linked.`, steps)
  }

  const remove = () => {
    const { createdBy, createdAt } = stamp()
    save.apply(`Removed the link between ${pair}.`, [
      (s) => removeRecord(s, 'union', union.id, tombstone(createdBy, createdAt)),
    ])
  }

  return (
    <LinkForm
      {...props}
      title={pair}
      onSave={onSave}
      onRemove={remove}
      problem={save.problem()}
      notice={save.notice()}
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
      <ChoiceGroup<UnionStatus>
        legend="And now?"
        value={status()}
        onValueChange={setStatus}
        choices={Object.entries(UNION_STATUSES).map(([value, label]) => ({
          value: value as UnionStatus,
          label,
        }))}
      />
      <Show when={unions.length > 1}>
        <ChoiceGroup<string>
          legend={`Order among ${possessive(shortName(initial, props.id))} partners`}
          value={String(rank())}
          onValueChange={(value) => setRank(Number(value))}
          choices={unions.map((_, i) => ({
            value: String(i + 1),
            label: ordinal(i + 1).replace(/^./, (c) => c.toUpperCase()),
          }))}
        />
      </Show>
      <DateFields
        label="Year they came together"
        value={start()}
        stored={stored.start}
        error={errors().start}
        onChange={(patch) => setStart((d) => ({ ...d, ...patch }))}
      />
      <DateFields
        label="Year it ended, if it did"
        value={end()}
        stored={stored.end}
        error={errors().end}
        onChange={(patch) => setEnd((d) => ({ ...d, ...patch }))}
      />
    </LinkForm>
  )
}

const ParentLinkEdit = (props: Props & { link: ParentLink }) => {
  const initial = currentState()
  const link = initial.parentLinks[props.link.id]!
  const child = shortName(initial, link.childId)
  const parent = shortName(initial, link.parentId)
  const save = useLinkSave(props.id)
  const [type, setType] = createSignal<ParentLinkType>(link.type)

  const remove = () => {
    const { createdBy, createdAt } = stamp()
    save.apply(`Removed ${parent} as a parent of ${child}.`, [
      (s) => removeRecord(s, 'parentLink', link.id, tombstone(createdBy, createdAt)),
    ])
  }

  return (
    <LinkForm
      {...props}
      title={`${parent} and ${child}`}
      onSave={() =>
        save.apply(
          `Changed how ${child} is ${possessive(parent)} child.`,
          type() === link.type ? [] : [(s) => editParentLink(s, link.id, { type: type() })],
        )
      }
      onRemove={remove}
      problem={save.problem()}
      notice={save.notice()}
    >
      <ChoiceGroup<ParentLinkType>
        legend={`How is ${child} ${possessive(parent)} child?`}
        value={type()}
        onValueChange={setType}
        choices={Object.entries(LINK_TYPES).map(([value, label]) => ({
          value: value as ParentLinkType,
          label,
        }))}
      />
    </LinkForm>
  )
}

export const LinkEdit = () => {
  const params = useParams()

  return (
    <WithPerson>
      {(id, family) => {
        const union = () => activeUnions(family().state, id).find((u) => u.id === params.linkId)
        const link = () =>
          [...family().index.linksOfChild(id), ...family().index.linksOfParent(id)].find(
            (l) => l.id === params.linkId,
          )
        return (
          <Switch fallback={<LinksScreen id={id} family={family()} />}>
            <Match when={union()?.id} keyed>
              {() => <UnionEdit id={id} family={family()} union={union()!} />}
            </Match>
            <Match when={link()?.id} keyed>
              {() => <ParentLinkEdit id={id} family={family()} link={link()!} />}
            </Match>
          </Switch>
        )
      }}
    </WithPerson>
  )
}
