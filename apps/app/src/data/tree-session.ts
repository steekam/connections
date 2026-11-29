import type { RuleViolation, Step, TreeState } from '@tawi/domain'
import { readTree, writeTreeChange, type TreeDoc } from '@tawi/sync'

export type Refusal = RuleViolation | { code: 'newer-schema' }

export type Commit = { ok: true; undo: () => void } | { ok: false; violations: Refusal[] }

/**
 * The open tree: runs a change against the current state, writes the difference into the
 * document, and can write the opposite difference back. Undoing touches only the fields that
 * change touched, so later edits elsewhere stay.
 */
export const createTreeSession = (doc: TreeDoc, changed: (state: TreeState) => void) => {
  let state = readTree(doc).state

  const refresh = (): void => {
    state = readTree(doc).state
    changed(state)
  }

  return {
    get state(): TreeState {
      return state
    },
    /** Re-reads after another tab or device changed the document. Nothing needs saving. */
    reload(): void {
      state = readTree(doc).state
    },
    commit(change: Step): Commit {
      const before = state
      const result = change(before)
      if (!result.ok) return { ok: false, violations: result.error }
      const after = result.value
      const written = writeTreeChange(doc, before, after)
      if (!written.ok) return { ok: false, violations: [{ code: 'newer-schema' }] }
      refresh()
      return {
        ok: true,
        undo: () => {
          writeTreeChange(doc, after, before)
          refresh()
        },
      }
    },
  }
}

export type TreeSession = ReturnType<typeof createTreeSession>
