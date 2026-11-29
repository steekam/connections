import { dismissToast, showToast } from '../ui/toast'
import { createUndoStack } from './undo'

export const undoStack = createUndoStack({
  notify: (message, onUndo) => {
    const id = showToast(message, { action: { label: 'Undo', onAction: onUndo } })
    return () => dismissToast(id)
  },
})
