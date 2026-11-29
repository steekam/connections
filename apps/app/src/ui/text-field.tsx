import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/solid/field'
import { Input } from '@ui-sdk/solid/input'
import { Show } from 'solid-js'

export type TextFieldProps = {
  label: string
  name?: string
  hint?: string
  /** Say what is wrong and how to fix it. Setting it marks the field invalid. */
  error?: string
  type?: 'text' | 'email' | 'tel' | 'password'
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  autocomplete?: string
  inputmode?: 'text' | 'email' | 'tel' | 'numeric'
  required?: boolean
}

export const TextField = (props: TextFieldProps) => (
  <Field class="field" name={props.name} invalid={props.error ? true : undefined}>
    <FieldLabel class="field-label">{props.label}</FieldLabel>
    <Show when={props.hint}>
      <FieldDescription class="field-hint">{props.hint}</FieldDescription>
    </Show>
    <Input
      class="field-input"
      type={props.type ?? 'text'}
      value={props.value}
      defaultValue={props.defaultValue}
      onValueChange={(value) => props.onValueChange?.(value)}
      autocomplete={props.autocomplete}
      inputmode={props.inputmode}
      required={props.required}
    />
    <Show when={props.error}>
      <FieldError class="field-error" match>
        {props.error}
      </FieldError>
    </Show>
  </Field>
)
