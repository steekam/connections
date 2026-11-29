import { Show } from 'solid-js'
import { settings } from '../state/settings'
import { Placeholder } from './placeholder'
import { family } from '../data/sample'
import { screens } from './registry'

const tree = screens.find((screen) => screen.path === '/family/tree')!

/** The Family tab opens the tree, or the simple list in simple mode (screens.md). */
export const FamilyTab = () => (
  <Show when={settings().simpleMode} fallback={<Placeholder spec={tree} />}>
    <FamilyList />
  </Show>
)

export const FamilyList = () => (
  <Placeholder
    spec={{
      spec: '6',
      path: '/family/list',
      title: 'Your family',
      crumbs: [family.name],
      parent: '/',
      tab: 'family',
      purpose: 'Tap a person to see their parents, partners and children.',
      links: [
        { href: '/family/person/njoroge', title: 'Njoroge', detail: 'your father' },
        { href: '/family/person/wanjiku', title: 'Wanjiku', detail: 'your mother' },
        { href: '/family/person/nyokabi', title: 'Nyokabi', detail: 'your sister' },
      ],
      primary: { label: 'Add someone', href: '/family/add' },
      secondary: settings().simpleMode
        ? undefined
        : { label: 'Show the tree', href: '/family/tree' },
    }}
  />
)
