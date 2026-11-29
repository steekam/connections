import type { JSX } from '@solidjs/web'
import './illustration.css'

export interface IllustrationProps {
  /** Width in CSS pixels, or any SVG length. Height follows the 6:5 shape. Default 320. */
  size?: number | string
  /** `auto` follows the app's tokens and `data-theme`; the others force a palette. */
  theme?: 'auto' | 'light' | 'dark'
  /** `once` plays on mount, `loop` repeats, `off` shows the final frame. */
  motion?: 'once' | 'loop' | 'off'
  /** Names the picture for screen readers. Without it the picture is hidden from them. */
  title?: string
  /** Adds a saffron kanga border around the picture. */
  framed?: boolean
  class?: string
}

export function Illustration(
  props: IllustrationProps & { name: string; state?: string; children: JSX.Element },
) {
  return (
    <svg
      viewBox="0 0 288 240"
      width={props.size ?? 320}
      class={['tw-il', props.framed && 'tw-il--framed', props.class].filter(Boolean).join(' ')}
      data-name={props.name}
      data-theme={props.theme === 'auto' ? undefined : props.theme}
      data-motion={props.motion ?? 'once'}
      data-state={props.state}
      role={props.title ? 'img' : undefined}
      aria-label={props.title}
      aria-hidden={props.title ? undefined : 'true'}
    >
      {props.children}
    </svg>
  )
}
