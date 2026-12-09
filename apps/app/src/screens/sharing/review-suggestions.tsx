/** What relatives sent through "Ask for their side": an owner or editor adds it, or not. */
import {
  birthDate,
  deathDate,
  displayName,
  heldBack,
  type FuzzyDate,
  type PersonId,
  type Suggestion,
  type TreeState,
} from '@tawi/domain'
import { createSignal, For, onSettled, Show } from 'solid-js'
import { momentLine } from '../../data/format'
import { nameOf, possessive } from '../../data/words'
import { answerSuggestion, collectAnswers, type Answers } from '../../sharing/answers'
import { Screen } from '../../shell/screen'
import { family, mayChange } from '../../state/family'
import { Button } from '../../ui/button'
import { EmptyState } from '../../ui/empty-state'
import { showToast } from '../../ui/toast'
import { Problem, Working } from '../account/parts'
import { useTask } from '../account/task'
import { WithFamily } from '../guards'
import { explainSharing } from './explain'

const listed = new Intl.ListFormat('en-GB')

/** "Born about 1975", or the relative's own words when they are not a date Tawi can read. */
const dated = (verb: 'Born' | 'Died', date: FuzzyDate | undefined) => {
  if (!date) return []
  const unread = date.kind === 'unknown'
  const text = unread
    ? `${verb}: “${date.text}”. Tawi could not read this as a date.`
    : momentLine(verb, { date })
  return [{ text, unread }]
}

/**
 * The people a suggestion would add, each with what it says about them in plain sentences:
 * "Aunt Mary says Joseph’s partner is Wanjiru". A parent link goes with the child, a partnership
 * with the new partner.
 */
const suggested = (state: TreeState, { proposedBy, createdAt, changes, evidence }: Suggestion) => {
  const from = evidence?.name ?? 'A relative'
  const people = new Map(
    changes.flatMap((change) => {
      if (change.op !== 'addPerson') return []
      const person = { ...change.draft, createdBy: proposedBy, createdAt }
      const name = displayName(person, state.meta.settings.nameOrder)
      const dates = [...dated('Born', birthDate(person)), ...dated('Died', deathDate(person))]
      return [[person.id, { id: person.id, name, dates, says: [] as string[] }] as const]
    }),
  )
  const named = (id: PersonId) => people.get(id)?.name ?? nameOf(state, id)
  const about = (first: PersonId, second: PersonId, sentence: string) =>
    (people.get(first) ?? people.get(second))?.says.push(sentence)
  for (const change of changes) {
    if (change.op === 'addUnion') {
      const { partnerA, partnerB } = change.draft
      about(
        partnerB,
        partnerA,
        `${from} says ${possessive(named(partnerA))} partner is ${named(partnerB)}`,
      )
    }
    if (change.op === 'addParentLink') {
      const { parentId, childId } = change.draft
      about(
        childId,
        parentId,
        `${from} says ${possessive(named(childId))} parent is ${named(parentId)}`,
      )
    }
  }
  return [...people.values()].map((person) => ({
    ...person,
    says: person.says.length
      ? person.says
      : [
          person.name === from
            ? `${from} asks to be added to the family`
            : `${from} says to add ${person.name}`,
        ],
  }))
}

/** One relative's answer. Each person is ticked or not, and takes their links with them. */
const AnswerCard = (props: {
  suggestion: Suggestion
  busy: boolean
  onAnswer: (accept: number[] | false, names: string[]) => void
}) => {
  const [unticked, setUnticked] = createSignal<ReadonlySet<PersonId>>(new Set())
  const people = () => suggested(family()!.state, props.suggestion)
  const held = () => heldBack(props.suggestion.changes, unticked())
  const coming = (id: PersonId) => !unticked().has(id) && !held().has(id)
  const tick = (id: PersonId, ticked: boolean) =>
    setUnticked((before) => {
      const next = new Set(before)
      if (ticked) next.delete(id)
      else next.add(id)
      return next
    })
  const add = () =>
    props.onAnswer(
      props.suggestion.changes.flatMap((change, index) =>
        change.op === 'addPerson' && unticked().has(change.draft.id) ? [] : [index],
      ),
      people().flatMap((person) => (coming(person.id) ? [person.name] : [])),
    )

  return (
    <li class="check-card">
      <Show when={props.suggestion.evidence?.text}>
        {(note) => (
          <p class="plain-note">
            {props.suggestion.evidence?.name ?? 'A relative'} wrote: “{note()}”
          </p>
        )}
      </Show>
      <ul class="check-actions">
        <For each={people()}>
          {(person) => (
            <li>
              <label class="check-row">
                <input
                  type="checkbox"
                  checked={coming(person.id)}
                  disabled={props.busy || held().has(person.id)}
                  onChange={(event) => tick(person.id, event.currentTarget.checked)}
                />
                <span>
                  <span class="row-title">{person.name}</span>
                  <For each={person.dates}>
                    {(date) => (
                      <span class={date.unread ? 'row-detail unread-date' : 'row-detail'}>
                        {date.text}
                      </span>
                    )}
                  </For>
                  <For each={person.says}>
                    {(sentence) => <span class="row-detail">{sentence}</span>}
                  </For>
                  <Show when={held().get(person.id)}>
                    {(parent) => (
                      <span class="row-detail">
                        Left out too, because you left out{' '}
                        {people().find((each) => each.id === parent())?.name}.
                      </span>
                    )}
                  </Show>
                </span>
              </label>
            </li>
          )}
        </For>
      </ul>
      <div class="check-actions">
        <Button
          block
          disabled={props.busy || !people().some((person) => coming(person.id))}
          onClick={add}
        >
          Add to the family
        </Button>
        <Button
          block
          variant="secondary"
          disabled={props.busy}
          onClick={() => props.onAnswer(false, [])}
        >
          Do not add
        </Button>
      </div>
    </li>
  )
}

const ReviewSuggestions = () => (
  <WithFamily>
    {() => {
      const [answers, setAnswers] = createSignal<Answers>()
      const task = useTask(explainSharing)
      const reload = async () => setAnswers(await collectAnswers())
      onSettled(() => {
        if (mayChange()) void task.run(reload)
      })
      const answer = (
        view: Answers['waiting'][number],
        accept: number[] | false,
        names: string[],
      ) =>
        task.run(async () => {
          const message = `Added ${listed.format(names)} to your family.`
          const result = await answerSuggestion(view, accept, message)
          if (result === 'refused') showToast('That could not be added. Nothing was changed.')
          else if (!accept) showToast('Not added. Your family is as it was.')
          await reload()
        })

      return (
        <Screen title="Review suggestions" parent="/" tab="family">
          <Show
            when={mayChange()}
            fallback={<p class="note">Only an owner or editor of this family can review.</p>}
          >
            <Show when={answers()?.locked.length}>
              <p class="note">To review, ask an owner to let you see family details.</p>
            </Show>
            <Show when={answers() && !answers()!.waiting.length && !answers()!.locked.length}>
              <EmptyState illustration="empty-family" title="Nothing to review">
                <p>When a relative answers your link, you will see it here.</p>
              </EmptyState>
            </Show>
            <ul class="check-list">
              <For each={answers()?.waiting ?? []}>
                {(view) => (
                  <AnswerCard
                    suggestion={view.suggestion}
                    busy={task.busy()}
                    onAnswer={(accept, names) => void answer(view, accept, names)}
                  />
                )}
              </For>
            </ul>
          </Show>
          <Working busy={task.busy()} />
          <Problem text={task.problem()} />
        </Screen>
      )
    }}
  </WithFamily>
)

export default ReviewSuggestions
