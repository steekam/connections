import type { JSX } from '@solidjs/web'
import { Show, type ParentProps } from 'solid-js'
import { ChevronIcon } from './icons'

export const List = (props: ParentProps<{ label?: string }>) => (
  <ul class="list" aria-label={props.label}>
    {props.children}
  </ul>
)

export type ListRowProps = {
  href: string
  title: string
  detail?: string
  /** An icon tile before the text. */
  leading?: JSX.Element
  /** Shown after the text, such as a person's photo. */
  trailing?: JSX.Element
}

/** A row that goes somewhere: a person, an action, a settings page. At least --row-min tall. */
export const ListRow = (props: ListRowProps) => (
  <li>
    <a class="row" href={props.href}>
      <Show when={props.leading}>{props.leading}</Show>
      <span class="row-text">
        <span class="row-title">{props.title}</span>
        <Show when={props.detail}>
          <span class="row-detail">{props.detail}</span>
        </Show>
      </span>
      {props.trailing}
      <ChevronIcon />
    </a>
  </li>
)
