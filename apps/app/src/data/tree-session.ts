import type { RuleViolation, Step, Tombstone, TreeState } from '@tawi/domain'
import { readTree, writeTreeChange, type TreeDocs } from '@tawi/sync'

export type Refusal =
  | RuleViolation
  | { code: 'newer-schema' }
  | { code: 'needs-details' }
  | { code: 'view-only' }

export type Commit = { ok: true; undo: () => void } | { ok: false; violations: Refusal[] }

/**
 * `before`, plus a tombstone on every record the change added: records are marked removed,
 * never deleted, so a link made elsewhere in the meantime does not dangle (data-schema.md 2.2).
 * "Recently removed" can then bring an undone addition back.
 */
const reverted = (before: TreeState, after: TreeState, removed: Tombstone): TreeState => {
  const keep = <T extends object>(old: Record<string, T>, next: Record<string, T>) => ({
    ...old,
    ...Object.fromEntries(
      Object.entries(next)
        .filter(([id]) => !(id in old))
        .map(([id, record]) => [id, { ...record, removed }]),
    ),
  })
  return {
    ...before,
    persons: keep(before.persons, after.persons),
    unions: keep(before.unions, after.unions),
    parentLinks: keep(before.parentLinks, after.parentLinks),
  }
}

/**
 * The open tree: runs a change against the current state, writes the difference into the
 * documents, and can write the opposite difference back. Undoing touches only the fields that
 * change touched, so later edits elsewhere stay.
 */
export const createTreeSession = (
  docs: TreeDocs,
  changed: (state: TreeState) => void,
  tombstone: () => Tombstone,
) => {
  let state = readTree(docs).state

  const refresh = (): void => {
    state = readTree(docs).state
    changed(state)
  }

  return {
    get state(): TreeState {
      return state
    },
    /** Re-reads after another tab or device changed the document. Nothing needs saving. */
    reload(): void {
      state = readTree(docs).state
    },
    commit(change: Step): Commit {
      const before = state
      const result = change(before)
      if (!result.ok) return { ok: false, violations: result.error }
      const after = result.value
      const written = writeTreeChange(docs, before, after)
      if (!written.ok) return { ok: false, violations: [{ code: written.error.code }] }
      refresh()
      return {
        ok: true,
        undo: () => {
          writeTreeChange(docs, after, reverted(before, after, tombstone()))
          refresh()
        },
      }
    },
  }
}

export type TreeSession = ReturnType<typeof createTreeSession>
