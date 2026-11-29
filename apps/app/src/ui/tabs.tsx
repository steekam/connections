import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/solid/tabs'
import type { JSX } from '@solidjs/web'
import { For } from 'solid-js'

export type TabItem = { value: string; label: string; content: () => JSX.Element }

export type SwitcherTabsProps = {
  label: string
  items: TabItem[]
  defaultValue?: string
  value?: string
  onValueChange?: (value: string) => void
}

/** Two or three views of the same thing, like "List | Tree". */
export const SwitcherTabs = (props: SwitcherTabsProps) => (
  <Tabs
    class="tabs"
    defaultValue={props.defaultValue}
    value={props.value}
    onValueChange={(value) => typeof value === 'string' && props.onValueChange?.(value)}
  >
    <TabsList class="tabs-list" aria-label={props.label}>
      <For each={props.items}>
        {(item) => (
          <TabsTab class="tabs-tab" value={item.value}>
            {item.label}
          </TabsTab>
        )}
      </For>
    </TabsList>
    <For each={props.items}>
      {(item) => (
        <TabsPanel class="tabs-panel" value={item.value}>
          {item.content()}
        </TabsPanel>
      )}
    </For>
  </Tabs>
)
