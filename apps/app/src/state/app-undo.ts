import { createSignal } from 'solid-js'
import { dismissToast, showToast } from '../ui/toast'
import { createUndoStack } from './undo'

const [undoable, setUndoable] = createSignal(0)
export { undoable }

let shown: string | undefined

const stack = createUndoStack({
  notify: (message, onUndo) => {
    const id = showToast(message, { action: { label: 'Undo', onAction: onUndo } })
    // Only the newest change keeps its button, so Undo always walks back in order.
    if (shown) dismissToast(shown)
    shown = id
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
  clear: (): void => {
    stack.clear()
    setUndoable(0)
  },
  undoLast: async (): Promise<void> => {
    if (await stack.undoLast()) showToast('Undone.')
  },
}
