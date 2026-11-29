import { displayName, valuesOf, type PersonId } from '@tawi/domain'
import { createMemo, createSignal, For, Show } from 'solid-js'
import { nameOf } from '../data/words'
import type { Family } from '../state/family'
import { SearchField } from '../ui/search-field'

const MOST_SHOWN = 20

const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}|['’]/gu, '')
    .toLocaleLowerCase()

/** The people whose name holds every typed word, the people looked at lately first. */
export const matchPeople = (
  family: Family,
  query: string,
  without: PersonId[] = [],
): PersonId[] => {
  const words = plain(query).split(/\s+/).filter(Boolean)
  const recent = family.device.recent
  const order = (id: PersonId) => {
    const at = recent.indexOf(id)
    return at === -1 ? recent.length : at
  }
  return valuesOf(family.state.persons)
    .filter((person) => !person.removed && !without.includes(person.id))
    .filter((person) => {
      const names = plain(
        [
          displayName(person),
          ...Object.values(person.names).flatMap((n) => n.parts.map((p) => p.value)),
        ].join(' '),
      )
      return words.every((word) => names.includes(word))
    })
    .map((person) => person.id)
    .sort(
      (a, b) =>
        order(a) - order(b) || nameOf(family.state, a).localeCompare(nameOf(family.state, b)),
    )
}

export type PickerProps = {
  family: Family
  without?: PersonId[]
  children: (ids: PersonId[]) => import('@solidjs/web').JSX.Element
}

/** A box to type a name, and the matches below it, drawn by `children`. */
export const PersonFinder = (props: PickerProps) => {
  const [query, setQuery] = createSignal('')
  const matches = createMemo(() => matchPeople(props.family, query(), props.without))

  return (
    <div class="section">
      <SearchField label="Find by name" placeholder="Type a name" onValueChange={setQuery} />
      <Show when={matches().length > 0} fallback={<p>No one by that name yet.</p>}>
        {props.children(matches().slice(0, MOST_SHOWN))}
      </Show>
      <Show when={matches().length > MOST_SHOWN}>
        <p class="note">
          <For each={[matches().length - MOST_SHOWN]}>
            {(more) => `${more} more. Type more of the name to find them.`}
          </For>
        </p>
      </Show>
    </div>
  )
}
