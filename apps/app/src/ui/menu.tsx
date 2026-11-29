import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/solid/menu'
import type { JSX } from '@solidjs/web'
import { For, Show } from 'solid-js'

export type MenuAction = {
  label: string
  icon?: () => JSX.Element
  /** A link item. Give `href` or `onSelect`, not both. */
  href?: string
  onSelect?: () => void
}

export type ActionMenuProps = {
  /** The trigger's accessible name; `caption` is the short visible text. */
  label: string
  caption: string
  icon: JSX.Element
  actions: MenuAction[]
}

export const ActionMenu = (props: ActionMenuProps) => (
  <Menu presentation="auto">
    <MenuTrigger class="icon-button" aria-label={props.label}>
      {props.icon}
      <span class="icon-button-caption" aria-hidden="true">
        {props.caption}
      </span>
    </MenuTrigger>
    <MenuContent class="menu" aria-label={props.label}>
      {/* Keyed by label: a change elsewhere must not rebuild an item under someone's finger. */}
      <For each={props.actions} keyed={(action) => action.label}>
        {(action) => (
          <MenuItem
            class="menu-item"
            value={action().label}
            onSelect={() => action().onSelect?.()}
            render={
              action().href === undefined
                ? undefined
                : (itemProps) => <a {...itemProps} href={action().href} />
            }
          >
            <Show when={action().icon}>{(icon) => icon()()}</Show>
            {action().label}
          </MenuItem>
        )}
      </For>
    </MenuContent>
  </Menu>
)
