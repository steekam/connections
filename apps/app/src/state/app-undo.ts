import { createSignal } from 'solid-js'
import { dismissToast, showToast } from '../ui/toast'
import { createUndoStack } from './undo'

const [undoable, setUndoable] = createSignal(0)
export { undoable }

const stack = createUndoStack({
  notify: (message, onUndo) => {
    // Only the newest change shows its button, so Undo always walks back in order.
    dismissToast()
    const id = showToast(message, { action: { label: 'Undo', onAction: onUndo } })
    return () => {
      dismissToast(id)
      setUndoable(stack.size)
    }
  },
})

export const undoStack = {
  push: (entry: Parameters<typeof stack.push>[0]): void => {
    stack.push(entry)
    setUndoable(stack.size)
  },
  undoLast: async (): Promise<void> => {
    if (await stack.undoLast()) showToast('Undone.')
  },
}
