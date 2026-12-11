/** The people from one person to the other, each tie said in words. Blood lines fork in two. */
import { personDetails, type PersonId, type Route } from '@tawi/domain'
import { For, Show } from 'solid-js'
import { lifeYears } from '../../data/format'
import { nameOf } from '../../data/words'
import { stepWords } from '../../finder/sentences'
import type { Family } from '../../state/family'

export const Chain = (props: { family: Family; route: Route; label: string }) => {
  const state = () => props.family.state
  /** Where the route turns from going up to going down, when it is only parents and children. */
  const apex = () => {
    const steps = props.route.path.slice(1).map((step) => step.step)
    const up = steps.indexOf('child')
    const blood =
      up > 0 &&
      steps.slice(0, up).every((step) => step === 'parent') &&
      steps.slice(up).every((step) => step === 'child')
    return blood ? up : 0
  }
  /** Only a blood line has a relative both share: a step-mother's husband is not one. */
  const shared = (id: PersonId, at: number) =>
    at > 0 && at === apex() && props.route.ancestors.includes(id)
  /** The shared relative on top; each side runs down its own column to the person asked about. */
  const place = (at: number) => {
    const top = apex()
    if (!top || at === top) return undefined
    return {
      'grid-column': at < top ? '1' : '2',
      'grid-row': String(Math.abs(top - at) + 1),
    }
  }

  return (
    <ol class={apex() ? 'chain chain-fork' : 'chain'} aria-label={props.label}>
      <For each={props.route.path}>
        {(step, at) => (
          <li class={apex() && at() === apex() ? 'chain-apex' : undefined} style={place(at())}>
            <a class="chain-person" href={`/family/person/${step.personId}`}>
              <span>
                {nameOf(state(), step.personId)}
                {step.personId === props.family.device.meId ? ' (you)' : ''}
              </span>
              <span class="chain-years">{lifeYears(personDetails(state(), step.personId))}</span>
            </a>
            <Show when={at() > 0}>
              <p class="chain-tie">
                {stepWords(
                  state(),
                  props.family.device.meId,
                  props.route.path[at() - 1]!.personId,
                  step,
                )}
                {shared(step.personId, at()) ? ', shared by both' : ''}
              </p>
            </Show>
          </li>
        )}
      </For>
    </ol>
  )
}
