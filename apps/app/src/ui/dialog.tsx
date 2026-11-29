import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/solid/dialog'
import { Show, type ParentProps } from 'solid-js'
import { CloseIcon } from './icons'

export type SheetProps = ParentProps<{
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  /** `auto` (default) is a bottom sheet on small touch screens and a dialog elsewhere. */
  presentation?: 'auto' | 'dialog' | 'sheet'
}>

/** A focused task over the page. Open it from state: `<Sheet open={x()} onOpenChange={setX}>`. */
export const Sheet = (props: SheetProps) => (
  <Dialog
    open={props.open}
    onOpenChange={(open) => props.onOpenChange(open)}
    presentation={props.presentation ?? 'auto'}
  >
    <DialogBackdrop class="backdrop" />
    <DialogContent class="dialog">
      <div class="dialog-head">
        <DialogTitle class="dialog-title">{props.title}</DialogTitle>
        <DialogClose class="icon-button" aria-label="Close">
          <CloseIcon />
        </DialogClose>
      </div>
      <Show when={props.description}>
        <DialogDescription class="dialog-description">{props.description}</DialogDescription>
      </Show>
      {props.children}
    </DialogContent>
  </Dialog>
)

export const SheetClose = (props: ParentProps) => (
  <DialogClose class="button button-primary button-block">{props.children}</DialogClose>
)
