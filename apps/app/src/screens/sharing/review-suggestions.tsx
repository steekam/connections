/** What relatives sent through "Ask for their side": an owner or editor adds it, or not. */
import {
  birthDate,
  deathDate,
  displayName,
  heldBack,
  type MediaAsset,
  type FuzzyDate,
  personDetails,
  type PersonId,
  type SamePeople,
  type Suggestion,
  type TreeState,
} from '@tawi/domain'
import { createEffect, createSignal, For, onSettled, Show, untrack } from 'solid-js'
import { findSuggestedTwins, type Twin } from '../../data/duplicates'
import { lifeYears, momentLine } from '../../data/format'
import { nameOf, possessive } from '../../data/words'
import { ask } from '../../finder/client'
import { refusal } from '../../account/api'
import { PHOTOS } from '../../config'
import { portraitOf } from '../../photos/portrait'
import type { Prepared } from '../../photos/prepare'
import { photoUrl } from '../../photos/variants'
import {
  answerSuggestion,
  collectAnswers,
  openSentPhoto,
  type Answers,
  type SentPhoto,
  type WaitingAnswer,
} from '../../sharing/answers'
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

/**
 * "Is this the same person?" about someone in a suggestion who looks like someone in the family.
 * `same` is undefined until the reviewer says.
 */
const SamePerson = (props: {
  name: string
  /** The relative who sent the answer. */
  from: string
  existingId: PersonId
  same: boolean | undefined
  busy: boolean
  onSay: (same: boolean | undefined) => void
}) => {
  const existing = () => nameOf(family()!.state, props.existingId)
  const years = () => lifeYears(personDetails(family()!.state, props.existingId))

  return (
    <div class="check-actions" data-testid="same-person">
      <Show
        when={props.same === undefined}
        fallback={
          <>
            <p>
              {props.same
                ? `${props.name} is the ${existing()} already in the family, and will not be added twice.`
                : `${props.name} will be added as a different person.`}
            </p>
            <Button variant="quiet" disabled={props.busy} onClick={() => props.onSay(undefined)}>
              Change
            </Button>
          </>
        }
      >
        <h2 class="row-title">Is this the same person as {existing()}?</h2>
        <Show when={years()}>
          <p>{years()}</p>
        </Show>
        <p>Someone with this name is already in the family.</p>
        <p>Dates {props.from.split(' ')[0]} gave will not be added.</p>
        <Button variant="secondary" block disabled={props.busy} onClick={() => props.onSay(true)}>
          Same person
        </Button>
        <Button variant="quiet" disabled={props.busy} onClick={() => props.onSay(false)}>
          No, different person
        </Button>
      </Show>
    </div>
  )
}

type Accepted = { personId: PersonId; photo: Prepared }

/** A photo that came with an answer: opened on this phone, then ticked or not. */
const PhotoChoice = (props: {
  photo: SentPhoto
  /** Who it is of. */
  name: string
  /** They have a photo already. */
  replaces: boolean
  ticked: boolean
  busy: boolean
  onTick: (ticked: boolean) => void
  /** Once the photo is here, or cannot be had. */
  onOpened: (photo: Prepared | undefined) => void
}) => {
  const [url, setUrl] = createSignal('')
  const [failed, setFailed] = createSignal<'offline' | 'unusable' | undefined>()
  const [attempt, setAttempt] = createSignal(0)

  createEffect(attempt, () => {
    let gone = false
    let made = ''
    openSentPhoto(untrack(() => props.photo)).then(
      (opened) => {
        if (gone) return
        made = photoUrl(opened.full)
        setUrl(made)
        props.onOpened(opened)
      },
      (error: unknown) => {
        console.warn(error)
        if (gone) return
        const unusable =
          (error as Error)?.message === 'not-a-picture' || refusal(error) === 'NotFound'
        setFailed(unusable ? 'unusable' : 'offline')
        props.onOpened(undefined)
      },
    )
    return () => {
      gone = true
      if (made) URL.revokeObjectURL(made)
      setUrl('')
      setFailed(undefined)
    }
  })

  return (
    <li>
      <Show
        when={url()}
        fallback={
          <Show when={failed()} fallback={<p role="status">Getting the photo of {props.name}…</p>}>
            <Show
              when={failed() === 'offline'}
              fallback={<p>The photo of {props.name} could not be opened.</p>}
            >
              <p>The photo of {props.name} needs internet. If you answer now, it will be lost.</p>
              <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </Button>
            </Show>
          </Show>
        }
      >
        {(src) => (
          <label class="check-row">
            <input
              type="checkbox"
              checked={props.ticked}
              disabled={props.busy}
              onChange={(event) => props.onTick(event.currentTarget.checked)}
            />
            <span>
              <img
                class="photo photo-sent"
                src={src()}
                alt={`Photo of ${props.name}`}
                width="640"
                height="640"
              />
              <span class="row-detail">
                Photo of {props.name}. Everyone in your family will see it.
              </span>
              <Show when={props.replaces}>
                <span class="row-detail">It replaces the photo {props.name} has now.</span>
              </Show>
            </span>
          </label>
        )}
      </Show>
    </li>
  )
}

/** One relative's answer. Each person is ticked or not, and takes their links with them. */
const AnswerCard = (props: {
  suggestion: Suggestion
  photos: SentPhoto[]
  busy: boolean
  onAnswer: (
    accept: number[] | false,
    names: string[],
    same?: SamePeople,
    photos?: Accepted[],
  ) => void
}) => {
  const [unticked, setUnticked] = createSignal<ReadonlySet<PersonId>>(new Set())
  /** Who may be in the family already. Undefined while the names are being searched. */
  const [twins, setTwins] = createSignal<Twin[]>()
  const [said, setSaid] = createSignal<ReadonlyMap<PersonId, boolean>>(new Map())
  onSettled(() => {
    const open = family()!
    void findSuggestedTwins(open.state, props.suggestion, (query) =>
      ask(open, { kind: 'search', query, limit: 8 }),
    ).then(setTwins)
  })
  const twinOf = (id: PersonId) => twins()?.find((twin) => twin.newId === id)
  const say = (id: PersonId, same: boolean | undefined) =>
    setSaid((before) => {
      const next = new Map(before)
      if (same === undefined) next.delete(id)
      else next.set(id, same)
      return next
    })
  const same = (): SamePeople =>
    new Map(
      (twins() ?? []).flatMap((twin) =>
        said().get(twin.newId) ? [[twin.newId, twin.existingId] as const] : [],
      ),
    )
  const people = () => suggested(family()!.state, props.suggestion)
  const held = () => heldBack(props.suggestion.changes, unticked(), same())
  const coming = (id: PersonId) => !unticked().has(id) && !held().has(id)
  const tick = (id: PersonId, ticked: boolean) =>
    setUnticked((before) => {
      const next = new Set(before)
      if (ticked) next.delete(id)
      else next.add(id)
      return next
    })
  /** The photos of people who are in the family, or will be once this is added. */
  const photos = () =>
    props.photos.flatMap((photo) => {
      const added = people().find((person) => person.id === photo.personId)
      if (added && !coming(added.id)) return []
      const personId = same().get(photo.personId) ?? photo.personId
      const state = family()!.state
      const there = state.persons[personId]
      if (!added && (!there || there.removed)) return []
      return [
        {
          photo,
          personId,
          name: added?.name ?? nameOf(state, personId),
          replaces: !!portraitOf(state, personId),
        },
      ]
    })
  const [opened, setOpened] = createSignal<ReadonlyMap<string, Prepared | undefined>>(new Map())
  /** Photos ticked or unticked by hand. One that replaces another starts unticked. */
  const [photoTicks, setPhotoTicks] = createSignal<ReadonlyMap<string, boolean>>(new Map())
  const photoTicked = (each: ReturnType<typeof photos>[number]) =>
    photoTicks().get(each.photo.id) ?? !each.replaces
  const accepted = (): Accepted[] =>
    photos().flatMap((each) => {
      const photo = opened().get(each.photo.id)
      return photo && photoTicked(each) ? [{ personId: each.personId, photo }] : []
    })
  /** Every match needs an answer before anything is added. */
  const unanswered = () =>
    !twins() || twins()!.some((twin) => coming(twin.newId) && !said().has(twin.newId))
  const add = () =>
    props.onAnswer(
      props.suggestion.changes.flatMap((change, index) =>
        change.op === 'addPerson' && unticked().has(change.draft.id) ? [] : [index],
      ),
      people().flatMap((person) =>
        coming(person.id) && !same().has(person.id) ? [person.name] : [],
      ),
      same(),
      accepted(),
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
              <Show when={coming(person.id) && twinOf(person.id)}>
                {(twin) => (
                  <SamePerson
                    name={person.name}
                    from={props.suggestion.evidence!.name!}
                    existingId={twin().existingId}
                    same={said().get(person.id)}
                    busy={props.busy}
                    onSay={(answer) => say(person.id, answer)}
                  />
                )}
              </Show>
            </li>
          )}
        </For>
      </ul>
      <Show when={photos().length}>
        <ul class="check-actions" aria-label="Photos">
          <For each={photos()} keyed={(each) => each.photo.id}>
            {(each) => (
              <PhotoChoice
                photo={each().photo}
                name={each().name}
                replaces={each().replaces}
                ticked={photoTicked(each())}
                busy={props.busy}
                onTick={(ticked) =>
                  setPhotoTicks((before) => new Map(before).set(each().photo.id, ticked))
                }
                onOpened={(photo) =>
                  setOpened((before) => new Map(before).set(each().photo.id, photo))
                }
              />
            )}
          </For>
        </ul>
      </Show>
      <div class="check-actions">
        <Button
          block
          disabled={
            props.busy ||
            unanswered() ||
            photos().some(({ photo }) => !opened().has(photo.id)) ||
            !(people().some((person) => coming(person.id)) || accepted().length)
          }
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
        view: WaitingAnswer,
        accept: number[] | false,
        names: string[],
        same?: SamePeople,
        photos: Accepted[] = [],
      ) =>
        task.run(async () => {
          const message = names.length
            ? `Added ${listed.format(names)} to your family.`
            : 'Added to your family.'
          const portraits = new Map<PersonId, MediaAsset>()
          if (photos.length) {
            const { uploadPhoto } = await import('../../photos/save')
            for (const { personId, photo } of photos) {
              portraits.set(personId, await uploadPhoto(personId, photo))
            }
          }
          const result = await answerSuggestion(view, accept, message, same, portraits)
          if (result === 'refused') showToast('That could not be added. Nothing was changed.')
          else if (result !== 'done') showToast(`${result.reason} Nothing was changed.`)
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
            <Show when={PHOTOS && answers()?.waiting.length && !answers()!.downloaded}>
              <p class="note">
                Tawi could not check for photos. If an answer came with any, connect to the internet
                before you answer it.
              </p>
            </Show>
            <ul class="check-list">
              <For each={answers()?.waiting ?? []}>
                {(view) => (
                  <AnswerCard
                    suggestion={view.suggestion}
                    busy={task.busy()}
                    photos={view.photos}
                    onAnswer={(accept, names, same, photos) =>
                      void answer(view, accept, names, same, photos)
                    }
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
