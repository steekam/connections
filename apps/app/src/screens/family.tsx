import { lazy, Show } from 'solid-js'
import { settings } from '../state/settings'
import { WithFamily } from './guards'
import { ListScreen, startingPerson } from './list'

/** The tree view and its layout library load only when they are first opened. */
export const TreeScreen = lazy(() => import('./tree/tree-screen'))

/** The Family tab opens the tree, or the simple list in simple mode (screens.md). */
export const FamilyTab = () => (
  <Show when={settings().simpleMode} fallback={<TreeScreen />}>
    <WithFamily>
      {(family) => <ListScreen id={startingPerson(family())} family={family()} />}
    </WithFamily>
  </Show>
)
