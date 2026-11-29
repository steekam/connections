import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/solid/field'
import { Textarea } from '@ui-sdk/solid/textarea'
import { Show } from 'solid-js'

export type TextAreaProps = {
  label: string
  hint?: string
  error?: string
  defaultValue?: string
  onValueChange: (value: string) => void
}

export const TextArea = (props: TextAreaProps) => (
  <Field class="field" invalid={props.error ? true : undefined}>
    <FieldLabel class="field-label">{props.label}</FieldLabel>
    <Show when={props.hint}>
      <FieldDescription class="field-hint">{props.hint}</FieldDescription>
    </Show>
    <Textarea
      class="field-input field-area"
      rows={5}
      defaultValue={props.defaultValue}
      onValueChange={(value) => props.onValueChange(value)}
    />
    <Show when={props.error}>
      <FieldError class="field-error" match>
        {props.error}
      </FieldError>
    </Show>
  </Field>
)
