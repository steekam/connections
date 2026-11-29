import { Listbox, ListboxItem, ListboxItemIndicator } from '@ui-sdk/solid/listbox'
import { For, Show } from 'solid-js'
import { CheckIcon } from './icons'

export type Choice = { value: string; label: string; detail?: string }

export type ChoiceListProps = {
  label: string
  choices: Choice[]
  value?: string | null
  defaultValue?: string
  onValueChange?: (value: string) => void
}

/** Pick one from a list that stays visible, like "Who is the other parent?". */
export const ChoiceList = (props: ChoiceListProps) => (
  <Listbox
    class="listbox"
    aria-label={props.label}
    activation="manual"
    value={props.value}
    defaultValue={props.defaultValue}
    onValueChange={(value) => typeof value === 'string' && props.onValueChange?.(value)}
  >
    <For each={props.choices}>
      {(choice) => (
        <ListboxItem class="listbox-item" value={choice.value}>
          <span class="listbox-item-text">
            <span>{choice.label}</span>
            <Show when={choice.detail}>
              <span class="row-detail">{choice.detail}</span>
            </Show>
          </span>
          <ListboxItemIndicator class="listbox-check">
            <CheckIcon />
          </ListboxItemIndicator>
        </ListboxItem>
      )}
    </For>
  </Listbox>
)
