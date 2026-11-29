import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/solid/collapsible'
import type { ParentProps } from 'solid-js'
import { ChevronIcon } from './icons'

/** Optional things, folded away until asked for. */
export const Disclosure = (props: ParentProps<{ label: string; open?: boolean }>) => (
  <Collapsible class="disclosure" defaultOpen={props.open}>
    <CollapsibleTrigger class="disclosure-trigger">
      <span>{props.label}</span>
      <ChevronIcon />
    </CollapsibleTrigger>
    <CollapsiblePanel class="disclosure-panel">{props.children}</CollapsiblePanel>
  </Collapsible>
)
