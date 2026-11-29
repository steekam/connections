import { Field, FieldDescription, FieldLabel } from '@ui-sdk/solid/field'
import { Switch, SwitchThumb } from '@ui-sdk/solid/switch'
import { Show } from 'solid-js'

export type SettingSwitchProps = {
  label: string
  hint?: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
}

export const SettingSwitch = (props: SettingSwitchProps) => (
  <Field class="setting-switch">
    <div class="setting-switch-text">
      <FieldLabel class="field-label">{props.label}</FieldLabel>
      <Show when={props.hint}>
        <FieldDescription class="field-hint">{props.hint}</FieldDescription>
      </Show>
    </div>
    <Switch
      class="switch"
      checked={props.checked}
      onCheckedChange={(checked) => props.onCheckedChange(checked)}
    >
      <SwitchThumb class="switch-thumb" />
    </Switch>
  </Field>
)
