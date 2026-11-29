import {
  createToaster,
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
} from '@ui-sdk/solid/toast'
import { CloseIcon } from './icons'

/** Undo stays on screen for ten seconds (docs/product/screens.md, rule 4). */
export const UNDO_MS = 10_000

const toaster = createToaster({ duration: UNDO_MS })

export const showToast = (
  message: string,
  options: { action?: { label: string; onAction: () => void }; duration?: number } = {},
): string => toaster(message, options)

export const dismissToast = (id?: string): void => toaster.dismiss(id)

/** Render once, near the app's root. */
export const Toasts = () => (
  <ToastRegion
    class="toasts"
    toaster={toaster}
    side="bottom"
    align="center"
    maxVisible={1}
    aria-label="Messages"
  >
    {() => (
      <Toast class="toast">
        <div class="toast-text">
          <ToastTitle class="toast-title" />
          <ToastDescription class="toast-description" />
        </div>
        <ToastAction class="toast-action" />
        <ToastClose class="toast-close" aria-label="Close this message">
          <CloseIcon />
        </ToastClose>
      </Toast>
    )}
  </ToastRegion>
)
