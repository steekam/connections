import type { JSX } from '@solidjs/web'
import { For } from 'solid-js'
import { settings } from '../state/settings'
import { FamilyIcon, PersonIcon, SearchIcon } from '../ui/icons'
import { ForkIcon, Wordmark } from '../ui/mark'

export type TabId = 'family' | 'search' | 'connections' | 'me'

type Tab = { id: TabId; label: string; href: string; icon: () => JSX.Element }

const tabs: Tab[] = [
  { id: 'family', label: 'Family', href: '/family', icon: FamilyIcon },
  { id: 'search', label: 'Search', href: '/search', icon: SearchIcon },
  { id: 'connections', label: 'Connections', href: '/connections', icon: ForkIcon },
  { id: 'me', label: 'Me', href: '/me', icon: PersonIcon },
]

// Simple mode keeps two tabs; Home has the search field and "How are we related?" instead.
const simpleTabs = tabs.filter((tab) => tab.id === 'family' || tab.id === 'me')

/** Whether the bar has this tab, which Simple mode shortens. */
export const inTabBar = (id: TabId) =>
  !settings().simpleMode || simpleTabs.some((tab) => tab.id === id)

/** Icon plus words, never an icon alone. A bar at the bottom; a rail on wide screens. */
export const TabBar = (props: { current?: TabId }) => (
  <nav class="tabbar" aria-label="Main">
    <a class="tabbar-home" href="/" aria-label="tawi, home">
      <Wordmark />
    </a>
    <For each={settings().simpleMode ? simpleTabs : tabs}>
      {(tab) => (
        <a
          class="tab"
          href={tab.href}
          data-current={props.current === tab.id ? '' : undefined}
          aria-current={props.current === tab.id ? 'true' : undefined}
        >
          <span class="tab-icon">{tab.icon()}</span>
          <span class="tab-label">{tab.label}</span>
        </a>
      )}
    </For>
  </nav>
)
