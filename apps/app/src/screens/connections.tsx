/**
 * The Connections tab: the two checks that work inside one family. Cross-family matching, groups
 * and shared trees are not built, so they are not offered here.
 */
import { Screen } from '../shell/screen'
import { List, ListRow } from '../ui/list'

export const Connections = () => (
  <Screen title="Connections" parent="/" tab="connections">
    <p>Choose what you want to know. Both checks use only the people recorded in this family.</p>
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
    </List>
  </Screen>
)
