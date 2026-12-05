/** The Connections tab: the two checks, and the families shared with this one. */
import { Show } from 'solid-js'
import { hasOtherFamilies, matchList } from '../cross/state'
import { Screen } from '../shell/screen'
import { List, ListRow } from '../ui/list'

export const Connections = () => (
  <Screen title="Connections" parent="/" tab="connections">
    <p>Choose what you want to know.</p>
    <List>
      <ListRow
        href="/connections/finder"
        title="How are we related?"
        detail="Name the link between two people, and the family they share"
      />
      <ListRow
        href="/connections/couple"
        title="Couple check"
        detail="Before a marriage: are we related?"
      />
      <Show when={hasOtherFamilies()}>
        <ListRow
          href="/connections/families"
          title="Other families"
          detail={
            matchList().length > 0
              ? `${matchList().length} possible matches to look at`
              : 'Families shared with you, and people in both'
          }
        />
      </Show>
    </List>
  </Screen>
)
