import { Button as ButtonPart } from '@ui-sdk/solid/button'
import type { JSX } from '@solidjs/web'
import { omit, Show } from 'solid-js'
import { cx } from './cx'

export type IconButtonProps = {
  /** The accessible name. When a caption shows, include the caption's words in it. */
  label: string
  icon: JSX.Element
  /** Short visible words under the icon. Give one unless the icon is a plain ✕. */
  caption?: string
  /** The tooltip, for a button whose caption is hidden. */
  title?: string
  class?: string
  /** Marks the control as still working. */
  busy?: boolean
  onClick?: (event: MouseEvent) => unknown
}

export const IconButton = (props: IconButtonProps) => {
  const rest = omit(props, 'label', 'icon', 'caption', 'class', 'busy')
  return (
    <ButtonPart
      {...rest}
      class={cx('icon-button', props.class)}
      aria-label={props.label}
      data-busy={props.busy ? '' : undefined}
    >
      {props.icon}
      <Show when={props.caption}>
        <span class="icon-button-caption" aria-hidden="true">
          {props.caption}
        </span>
      </Show>
    </ButtonPart>
  )
}
