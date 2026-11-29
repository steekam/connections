import { Input, InputClear, InputGroup } from '@ui-sdk/solid/input'
import { CloseIcon, SearchIcon } from './icons'

export type SearchFieldProps = {
  label: string
  placeholder?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  /** Runs when Enter or the keyboard's search key is pressed. */
  onSearch?: (value: string) => void
}

export const SearchField = (props: SearchFieldProps) => (
  <form
    class="search-field"
    role="search"
    onSubmit={(event) => {
      event.preventDefault()
      const value = new FormData(event.currentTarget).get('q')
      props.onSearch?.(typeof value === 'string' ? value : '')
    }}
  >
    <InputGroup class="search-field-group">
      <SearchIcon />
      <Input
        class="search-field-input"
        type="search"
        name="q"
        aria-label={props.label}
        placeholder={props.placeholder ?? props.label}
        defaultValue={props.defaultValue}
        onValueChange={(value) => props.onValueChange?.(value)}
        enterkeyhint="search"
        autocomplete="off"
      />
      <InputClear class="search-field-clear" aria-label="Clear the search">
        <CloseIcon />
      </InputClear>
    </InputGroup>
  </form>
)
