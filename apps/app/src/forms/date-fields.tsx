import type { FuzzyDate } from '@tawi/domain'
import { formatDate } from '../data/format'
import { isEditableDate, type DateForm } from '../data/forms'
import { Disclosure } from '../ui/disclosure'
import { SettingSwitch } from '../ui/switch'
import { TextField } from '../ui/text-field'

export type DateFieldsProps = {
  /** The year box's label, like "Year born". */
  label: string
  value: DateForm
  onChange: (patch: Partial<DateForm>) => void
  /** What is stored now, shown when the boxes cannot hold it ("before 1960"). */
  stored?: FuzzyDate
  error?: string
}

/** A year is enough. "About" for a year nobody is sure of; the day only if asked for. */
export const DateFields = (props: DateFieldsProps) => {
  const hint = () =>
    props.stored && !isEditableDate(props.stored)
      ? `Now saved as “${formatDate(props.stored)}”. Type a year to replace it.`
      : 'Leave empty if you do not know.'
  // The boxes keep what is typed; these are only their starting values.
  const initial = () => props.value

  return (
    <div class="date-fields">
      <TextField
        label={props.label}
        hint={hint()}
        error={props.error}
        inputmode="numeric"
        autocomplete="off"
        defaultValue={initial().year}
        onValueChange={(year) => props.onChange({ year })}
      />
      <SettingSwitch
        label="About that year"
        hint="Turn on if you are not sure."
        checked={props.value.about}
        onCheckedChange={(about) => props.onChange({ about })}
      />
      <Disclosure label="Month and day" open={initial().month !== ''}>
        <TextField
          label="Month"
          hint="Like March, or 3."
          autocomplete="off"
          defaultValue={initial().month}
          onValueChange={(month) => props.onChange({ month })}
        />
        <TextField
          label="Day"
          inputmode="numeric"
          autocomplete="off"
          defaultValue={initial().day}
          onValueChange={(day) => props.onChange({ day })}
        />
      </Disclosure>
    </div>
  )
}
