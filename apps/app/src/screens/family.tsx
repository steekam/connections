import { Show } from 'solid-js'
import { settings } from '../state/settings'
import { WithFamily } from './guards'
import { ListScreen, startingPerson } from './list'
import { Placeholder } from './placeholder'
import { screens } from './registry'

const tree = screens.find((screen) => screen.path === '/family/tree')!

/** The Family tab opens the tree, or the simple list in simple mode (screens.md). */
export const FamilyTab = () => (
  <WithFamily>
    {(family) => (
      <Show when={settings().simpleMode} fallback={<Placeholder spec={tree} />}>
        <ListScreen id={startingPerson(family())} family={family()} />
      </Show>
    )}
  </WithFamily>
)
