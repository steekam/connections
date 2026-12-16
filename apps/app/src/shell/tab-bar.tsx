import type { JSX } from '@solidjs/web'
import { For } from 'solid-js'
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

/** Icon plus words, never an icon alone. A bar at the bottom; a rail on wide screens. */
export const TabBar = (props: { current?: TabId }) => (
  <nav class="tabbar" aria-label="Main">
    <a class="tabbar-home" href="/" aria-label="tawi, home">
      <Wordmark />
    </a>
    <For each={tabs}>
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
