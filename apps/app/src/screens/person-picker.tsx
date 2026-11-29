import { valuesOf, type PersonId } from '@tawi/domain'
import { createMemo, createSignal, Show } from 'solid-js'
import { nameOf } from '../data/words'
import { useAnswer } from '../finder/client'
import type { Family } from '../state/family'
import { SearchField } from '../ui/search-field'

const MOST_SHOWN = 20

/** Everyone, the people looked at lately first, for before a name is typed. */
const everyone = (family: Family): PersonId[] => {
  const recent = family.device.recent
  const order = (id: PersonId) => {
    const at = recent.indexOf(id)
    return at === -1 ? recent.length : at
  }
  return valuesOf(family.state.persons)
    .filter((person) => !person.removed)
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
  const typed = () => query().trim()
  const found = useAnswer(
    () => props.family,
    () =>
      typed() ? { kind: 'search' as const, query: typed(), limit: MOST_SHOWN * 3 } : undefined,
  )
  /** Undefined while the first answer is on its way. */
  const matches = createMemo((): PersonId[] | undefined => {
    const ids = typed() ? found()?.answer.map((hit) => hit.personId) : everyone(props.family)
    return ids?.filter((id) => !props.without?.includes(id) && props.family.index.person(id))
  })

  return (
    <div class="section">
      <SearchField label="Find by name" placeholder="Type a name" onValueChange={setQuery} />
      <Show when={matches()?.length}>{props.children(matches()!.slice(0, MOST_SHOWN))}</Show>
      <Show when={matches()?.length === 0}>
        <p>No one by that name yet.</p>
      </Show>
      <Show when={(matches()?.length ?? 0) > MOST_SHOWN}>
        <p class="note">There are more people. Type more of the name to find them.</p>
      </Show>
    </div>
  )
}
