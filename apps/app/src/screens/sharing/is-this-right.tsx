/** The answer shown back to the relative as a small tree, drawn from exactly what will be sent. */
import { ANCHOR_KEY, type FormAnswer } from '@tawi/domain'
import { For, onSettled, Show } from 'solid-js'
import { possessive } from '../../data/words'
import { Button } from '../../ui/button'
import { WHO_SEES, type PhotoToSend } from './their-photos'

type Family = { parents: readonly string[]; children: string[] }

/** One entry for each set of parents: a marriage, or the parents some child was given. */
const familiesIn = ({ unions = [], children = [] }: FormAnswer): Family[] => {
  const families = new Map<string, Family>()
  const family = (parents: readonly string[]) => {
    const key = [...parents].sort().join(' ')
    const found = families.get(key) ?? { parents, children: [] }
    families.set(key, found)
    return found
  }
  for (const { partners } of unions) family(partners)
  for (const { child, parents } of children) family(parents).children.push(child)
  return [...families.values()]
}

/** What someone in the answer is to the person asked about: "Mercy’s father". */
const tieTo = (firstName: string, { people = [], unions = [], children = [] }: FormAnswer) => {
  const parentsOf = (key: string) => children.find((each) => each.child === key)?.parents ?? []
  const parents = parentsOf(ANCHOR_KEY)
  const sex = (key: string) => people.find((each) => each.key === key)?.sex
  const married = (a: string, b: string) =>
    unions.some(({ partners }) => partners.includes(a) && partners.includes(b))
  return (key: string): string => {
    const whose = possessive(firstName)
    if (key === ANCHOR_KEY) return ''
    if (parents.includes(key)) return `${whose} ${sex(key) === 'male' ? 'father' : 'mother'}`
    if (married(key, ANCHOR_KEY)) return `${whose} ${sex(key) === 'male' ? 'husband' : 'wife'}`
    if (parentsOf(key).includes(ANCHOR_KEY)) return `${whose} child`
    if (parentsOf(key).some((parent) => parents.includes(parent))) {
      return `${whose} brother or sister`
    }
    // What is left is another wife of the father.
    const father = people.find((each) => parents.includes(each.key) && married(key, each.key))
    return father ? `Wife of ${father.name}` : ''
  }
}

export const IsThisRight = (props: {
  firstName: string
  answer: FormAnswer
  photos: PhotoToSend[]
  busy: boolean
  onSend: () => void
  onChange: () => void
}) => {
  let heading: HTMLHeadingElement | undefined
  onSettled(() => heading?.focus())

  const families = () => familiesIn(props.answer)
  /** The families the person asked about is a parent in, and the ones a generation up. */
  const own = () => families().filter((each) => each.parents.includes(ANCHOR_KEY))
  const above = () => families().filter((each) => !each.parents.includes(ANCHOR_KEY))

  const person = (key: string) => props.answer.people?.find((each) => each.key === key)
  const tie = (key: string) => tieTo(props.firstName, props.answer)(key)
  const Name = (name: { of: string }) => (
    <>
      <span class="row-title">
        {name.of === ANCHOR_KEY ? props.firstName : person(name.of)?.name}
      </span>
      <Show when={tie(name.of)}>{(words) => <span class="row-detail">{words()}</span>}</Show>
      <Show when={person(name.of)?.born}>
        {(born) => <span class="row-detail">Born {born()}</span>}
      </Show>
      <Show when={person(name.of)?.died}>
        {(died) => <span class="row-detail">Died {died()}</span>}
      </Show>
    </>
  )

  const Families = (list: { of: Family[] }) => (
    <For each={list.of}>
      {(family) => (
        <li>
          <div class="mini-parents">
            <For each={family.parents}>
              {(key) => (
                <div>
                  <Name of={key} />
                </div>
              )}
            </For>
          </div>
          <Show when={family.children.length}>
            <ul class="mini-tree" aria-label="Their children">
              <For each={family.children}>
                {(key) => (
                  <Show
                    when={key === ANCHOR_KEY && own().length}
                    fallback={
                      <li>
                        <Name of={key} />
                      </li>
                    }
                  >
                    <Families of={own()} />
                  </Show>
                )}
              </For>
            </ul>
          </Show>
        </li>
      )}
    </For>
  )

  return (
    <div class="task-form their-side">
      <h2 ref={(el) => (heading = el)} tabindex="-1">
        Is this right?
      </h2>
      <Show
        when={props.answer.people?.length}
        fallback={
          <p>
            You have not named anyone else. This will ask to add you, {props.answer.from}, to the
            family.
          </p>
        }
      >
        <ul class="mini-tree" aria-label="Your answers">
          <Families of={above().length ? above() : own()} />
        </ul>
      </Show>
      <Show when={props.answer.note}>
        {(note) => (
          <section class="section" aria-label="Your note">
            <h3>Your note</h3>
            <p class="plain-note">{note()}</p>
          </section>
        )}
      </Show>
      <Show when={props.photos.length}>
        <section class="section" aria-label="Your photos">
          <h3>Your photos</h3>
          <For each={props.photos}>
            {(photo) => (
              <div>
                <img
                  class="photo photo-sent"
                  src={photo.url}
                  alt={`Photo of ${photo.name}`}
                  width="640"
                  height="640"
                />
                <p>{photo.name}</p>
              </div>
            )}
          </For>
          <p>{WHO_SEES}</p>
        </section>
      </Show>
      <Button block type="button" disabled={props.busy} onClick={props.onSend}>
        Send
      </Button>
      <Button
        variant="secondary"
        block
        type="button"
        disabled={props.busy}
        onClick={props.onChange}
      >
        Change something
      </Button>
    </div>
  )
}
