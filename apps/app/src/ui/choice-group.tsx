import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/solid/radio'
import { createUniqueId, For, Show } from 'solid-js'
import type { Choice } from './listbox'

export type ChoiceGroupProps<T extends string> = {
  legend: string
  choices: (Choice & { value: T })[]
  value: T
  onValueChange: (value: T) => void
}

/** A few choices, all in view, exactly one chosen. */
export const ChoiceGroup = <T extends string>(props: ChoiceGroupProps<T>) => {
  const id = createUniqueId()
  return (
    <div class="choice-group">
      <h2 id={id}>{props.legend}</h2>
      <RadioGroup
        class="choice-group-list"
        aria-labelledby={id}
        value={props.value}
        onValueChange={(value) => value && props.onValueChange(value as T)}
      >
        <For each={props.choices}>
          {(choice) => (
            <label class="choice">
              <Radio class="radio" value={choice.value}>
                <RadioIndicator class="radio-dot" />
              </Radio>
              <span class="choice-text">
                <span class="row-title">{choice.label}</span>
                <Show when={choice.detail}>
                  <span class="row-detail">{choice.detail}</span>
                </Show>
              </span>
            </label>
          )}
        </For>
      </RadioGroup>
    </div>
  )
}
