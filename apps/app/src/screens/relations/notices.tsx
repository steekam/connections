import type { PersonId } from '@tawi/domain'
import { Show } from 'solid-js'
import { nameOf } from '../../data/words'
import { listNames } from '../../finder/sentences'
import type { Family } from '../../state/family'

/** What the search could not settle: limits it hit, and records that contradict each other. */
export const Notices = (props: { family: Family; truncated: boolean; conflicts: PersonId[] }) => (
  <>
    <Show when={props.truncated}>
      <p class="note">There may be other, more distant connections that are not shown.</p>
    </Show>
    <Show when={props.conflicts.length > 0}>
      <p class="note">
        {listNames(props.conflicts.map((id) => nameOf(props.family.state, id)))}{' '}
        {props.conflicts.length === 1 ? 'has' : 'have'} more than two birth parents recorded. Please
        check, because this changes the answer.
      </p>
    </Show>
  </>
)
