import { useSearchParams } from '@solidjs/router'
import { Show } from 'solid-js'
import { Screen } from '../shell/screen'
import { Button } from '../ui/button'
import { SearchField } from '../ui/search-field'

export const Search = () => {
  const [params, setParams] = useSearchParams()
  const query = () => (typeof params.q === 'string' ? params.q : '')

  return (
    <Screen
      title="Find a relative"
      parent="/"
      tab="search"
      actions={
        <Button block href="/family/add">
          Add someone
        </Button>
      }
    >
      <SearchField
        label="Find a relative"
        placeholder="Type a name"
        defaultValue={query()}
        onSearch={(q) => setParams({ q }, { replace: true })}
      />
      <Show when={query()} fallback={<p>Search by any name: first, family or clan.</p>}>
        <p>You searched for “{query()}”.</p>
      </Show>
      <p class="note">This page is still being built. Search does not look anything up yet.</p>
    </Screen>
  )
}
