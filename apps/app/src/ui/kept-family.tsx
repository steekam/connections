import { KEPT_PATHS, KEPT_VIEW_BOX } from '@tawi/illustrations/kept'
import { For } from 'solid-js'

export const KeptFamily = (props: { size: number }) => (
  <svg viewBox={KEPT_VIEW_BOX} width={props.size} aria-hidden="true">
    <For each={KEPT_PATHS}>{(path) => <path {...path} />}</For>
  </svg>
)
