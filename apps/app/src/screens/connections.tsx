/** The Connections tab: the two checks, and the families shared with this one. */
import { lazy } from 'solid-js'
import { Screen } from '../shell/screen'
import { List, ListRow } from '../ui/list'

const OtherFamiliesRow = lazy(() => import('./cross/connections-row'))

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
      <OtherFamiliesRow />
    </List>
  </Screen>
)
