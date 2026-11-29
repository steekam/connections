import { Button as ButtonPart } from '@ui-sdk/solid/button'
import type { JSX } from '@solidjs/web'
import { omit, Show, type ParentProps } from 'solid-js'
import { cx } from './cx'

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger'

export type ButtonProps = ParentProps<{
  variant?: ButtonVariant
  /** Renders a link that looks like a button. */
  href?: string
  icon?: JSX.Element
  block?: boolean
  class?: string
  type?: 'button' | 'submit' | 'reset'
  /** The id of the form this button submits, when it sits outside it. */
  form?: string
  disabled?: boolean
  onClick?: (event: MouseEvent) => unknown
  'aria-describedby'?: string
  'aria-label'?: string
}>

export const Button = (props: ButtonProps) => {
  const rest = omit(props, 'variant', 'href', 'icon', 'block', 'class', 'children')
  const className = () =>
    cx('button', `button-${props.variant ?? 'primary'}`, props.block && 'button-block', props.class)
  const content = () => (
    <>
      <Show when={props.icon}>{props.icon}</Show>
      <span class="button-label">{props.children}</span>
    </>
  )

  // `href` never changes for a given button, so choosing the element once is safe.
  return (
    <Show
      when={props.href !== undefined}
      fallback={
        <ButtonPart {...rest} class={className()}>
          {content()}
        </ButtonPart>
      }
    >
      <a class={className()} href={props.href} onClick={(event) => props.onClick?.(event)}>
        {content()}
      </a>
    </Show>
  )
}
