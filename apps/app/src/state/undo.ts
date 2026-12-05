export type UndoEntry = {
  /** What just happened, in plain words: "Added Njeri as Kamau's daughter." */
  message: string
  undo: () => void | Promise<void>
}

export type UndoStackOptions = {
  /** Shows the entry with an Undo button, and returns a way to take it down. */
  notify: (message: string, onUndo: () => void) => () => void
  limit?: number
}

/** Every add, edit, delete and link pushes one entry here (docs/product/screens.md, rule 4). */
export const createUndoStack = ({ notify, limit = 50 }: UndoStackOptions) => {
  const entries: { entry: UndoEntry; hide: () => void }[] = []

  const run = async (item: (typeof entries)[number]): Promise<void> => {
    const index = entries.indexOf(item)
    // Already undone, or dropped because the stack is full.
    if (index === -1) return
    entries.splice(index, 1)
    item.hide()
    await item.entry.undo()
  }

  return {
    push(entry: UndoEntry): void {
      const item = { entry, hide: () => {} }
      entries.push(item)
      if (entries.length > limit) entries.shift()
      item.hide = notify(entry.message, () => void run(item))
    },
    async undoLast(): Promise<boolean> {
      const last = entries.at(-1)
      if (!last) return false
      await run(last)
      return true
    },
    /** Forgets every entry and takes its button down: what it would undo is no longer open. */
    clear(): void {
      for (const { hide } of entries.splice(0)) hide()
    },
    get size(): number {
      return entries.length
    },
  }
}
