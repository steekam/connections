import { Avatar, AvatarFallback, AvatarImage } from '@ui-sdk/solid/avatar'
import { Show } from 'solid-js'
import { cx } from './cx'
import { initials } from './initials'

export type PersonAvatarProps = {
  name: string
  src?: string
  tone?: 'saffron' | 'mist' | 'leaf'
  large?: boolean
}

/** A photo in a thick frame, or the person's initials. The name is always in text nearby. */
export const PersonAvatar = (props: PersonAvatarProps) => (
  <Avatar
    class={cx('avatar', `avatar-${props.tone ?? 'mist'}`, props.large && 'avatar-large')}
    aria-hidden="true"
  >
    <Show when={props.src}>
      <AvatarImage class="avatar-image" src={props.src} alt="" />
    </Show>
    <AvatarFallback class="avatar-fallback">{initials(props.name)}</AvatarFallback>
  </Avatar>
)
