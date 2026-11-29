import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/solid/collapsible'
import { createEffect, createSignal, untrack, type ParentProps } from 'solid-js'
import { ChevronIcon } from './icons'

/** Optional things, folded away until asked for, or until one of them needs fixing. */
export const Disclosure = (props: ParentProps<{ label: string; open?: boolean }>) => {
  const [open, setOpen] = createSignal(untrack(() => props.open === true))
  createEffect(
    () => props.open,
    (needed) => {
      if (needed) setOpen(true)
    },
  )

  return (
    <Collapsible class="disclosure" open={open()} onOpenChange={(next) => setOpen(next)}>
      <CollapsibleTrigger class="disclosure-trigger">
        <span>{props.label}</span>
        <ChevronIcon />
      </CollapsibleTrigger>
      <CollapsiblePanel class="disclosure-panel">{props.children}</CollapsiblePanel>
    </Collapsible>
  )
}
