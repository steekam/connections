/** The people from one person to the other, top to bottom, each tie said in words. */
import { personDetails, type PersonId, type Route } from '@tawi/domain'
import { For, Show } from 'solid-js'
import { lifeYears } from '../../data/format'
import { nameOf } from '../../data/words'
import { stepWords } from '../../finder/sentences'
import type { Family } from '../../state/family'
import { toneOf } from '../person-row'
import { PersonAvatar } from '../../ui/avatar'

export const Chain = (props: { family: Family; route: Route; label: string }) => {
  const state = () => props.family.state
  const shared = (id: PersonId) => props.route.ancestors.includes(id) && props.route.path.length > 2

  return (
    <ol class="chain" aria-label={props.label}>
      <For each={props.route.path}>
        {(step, at) => (
          <li>
            <Show when={at() > 0}>
              <p class="chain-tie">
                {stepWords(
                  state(),
                  props.family.device.meId,
                  props.route.path[at() - 1]!.personId,
                  step,
                )}
              </p>
            </Show>
            <a
              class={shared(step.personId) ? 'chain-person chain-shared' : 'chain-person'}
              href={`/family/person/${step.personId}`}
            >
              <PersonAvatar
                name={nameOf(state(), step.personId)}
                tone={toneOf(props.family, step.personId)}
              />
              <span class="row-text">
                <span class="row-title">
                  {nameOf(state(), step.personId)}
                  {step.personId === props.family.device.meId ? ' (you)' : ''}
                </span>
                <span class="row-detail">{lifeYears(personDetails(state(), step.personId))}</span>
              </span>
            </a>
          </li>
        )}
      </For>
    </ol>
  )
}
