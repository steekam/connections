/** Choosing the two people to compare. The choice lives in the address, so Back undoes it. */
import { useSearchParams } from '@solidjs/router'
import { personDetails, type PersonId } from '@tawi/domain'
import { createSignal, For, Show } from 'solid-js'
import { lifeYears } from '../../data/format'
import { nameOf } from '../../data/words'
import { familyWords } from '../../finder/sentences'
import type { Family } from '../../state/family'
import { PersonAvatar } from '../../ui/avatar'
import { Button } from '../../ui/button'
import { List, ListRow } from '../../ui/list'
import { PersonFinder } from '../person-picker'
import { toneOf } from '../person-row'

export type Pair = { a: PersonId | undefined; b: PersonId | undefined }

/** The two chosen people. The first starts as the person holding the phone. */
export const usePair = (family: () => Family) => {
  const [params] = useSearchParams()
  const known = (value: unknown): PersonId | undefined => {
    const id = value as PersonId
    return typeof value === 'string' && family().index.person(id) ? id : undefined
  }
  return (): Pair => ({
    a: known(params.a) ?? known(family().device.meId),
    b: known(params.b),
  })
}

export const pairQuery = ({ a, b }: Pair): string =>
  `?${new URLSearchParams({ ...(a ? { a } : {}), ...(b ? { b } : {}) })}`

const Slot = (props: {
  family: Family
  label: string
  id: PersonId | undefined
  open: boolean
  onOpen: () => void
  hrefFor: (id: PersonId) => string
  without: PersonId[]
  onPicked: () => void
}) => {
  const line = (id: PersonId) =>
    [
      lifeYears(personDetails(props.family.state, id)),
      familyWords(props.family.state, props.family.index, id),
    ]
      .filter(Boolean)
      .join(' · ')
  const face = (id: PersonId) => (
    <PersonAvatar name={nameOf(props.family.state, id)} tone={toneOf(props.family, id)} />
  )

  return (
    <section class="pair-slot" aria-label={props.label}>
      <h2>{props.label}</h2>
      <Show
        when={!props.open && props.id}
        fallback={
          <Show
            when={props.open}
            fallback={
              <Button variant="secondary" block onClick={() => props.onOpen()}>
                Choose a person
              </Button>
            }
          >
            <PersonFinder family={props.family} without={props.without}>
              {(ids) => (
                // The rows are links; the click is only watched, to close the list.
                <div onClick={() => props.onPicked()}>
                  <List>
                    <For each={ids}>
                      {(id) => (
                        <ListRow
                          href={props.hrefFor(id)}
                          title={nameOf(props.family.state, id)}
                          detail={line(id) || undefined}
                          leading={face(id)}
                        />
                      )}
                    </For>
                  </List>
                </div>
              )}
            </PersonFinder>
          </Show>
        }
      >
        {(id) => (
          <div class="pair-chosen">
            {face(id())}
            <span class="row-text">
              <span class="row-title">
                {nameOf(props.family.state, id())}
                {id() === props.family.device.meId ? ' (you)' : ''}
              </span>
              <span class="row-detail">{line(id())}</span>
            </span>
            <Button
              variant="quiet"
              aria-label={`Change ${props.label.toLowerCase()}`}
              onClick={() => props.onOpen()}
            >
              Change
            </Button>
          </div>
        )}
      </Show>
    </section>
  )
}

export const PairPicker = (props: { family: Family; pair: Pair; path: string }) => {
  const [changing, setChanging] = createSignal<'a' | 'b' | undefined>()
  /** One list at a time: the one asked for, or the first person still missing. */
  const open = () => changing() ?? (!props.pair.a ? 'a' : !props.pair.b ? 'b' : undefined)
  const slot = (key: 'a' | 'b', label: string) => (
    <Slot
      family={props.family}
      label={label}
      id={props.pair[key]}
      open={open() === key}
      onOpen={() => setChanging(key)}
      onPicked={() => setChanging(undefined)}
      hrefFor={(id) => `${props.path}${pairQuery({ ...props.pair, [key]: id })}`}
      without={[props.pair[key === 'a' ? 'b' : 'a']].filter((id) => id !== undefined)}
    />
  )

  return (
    <div class="pair">
      {slot('a', 'First person')}
      {slot('b', 'Second person')}
    </div>
  )
}
