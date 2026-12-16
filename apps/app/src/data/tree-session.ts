import type { RuleViolation, Step, Tombstone, TreeState } from '@tawi/domain'
import { readTree, writeTreeChange, type TreeDocs, type WriteError } from '@tawi/sync'
import { Result } from 'effect'

/** Everything that can stop a change: a domain rule, a write the documents refuse, or access. */
export type Refusal = RuleViolation | WriteError | { code: 'view-only' }

export type Commit = Result.Result<{ undo: () => void }, Refusal[]>

/**
 * Dated long ago, so that "Recently removed" (which lists the last 30 days) does not offer an
 * undone add. Tombstones have no field for a reason, and another phone reads this one as it is.
 */
const UNDONE_AT = '1970-01-01T00:00:00.000Z'

/**
 * `before`, plus a tombstone on every record the change added: records are marked removed,
 * never deleted, so a link made elsewhere in the meantime does not dangle (data-schema.md 2.2).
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
  let target = docs
  let state = readTree(target).state

  const refresh = (): void => {
    state = readTree(target).state
    changed(state)
  }

  return {
    get state(): TreeState {
      return state
    },
    /**
     * Re-reads after another tab or device changed the document. Nothing needs saving. False when
     * the tree reads the same, so that the screens are not drawn again for nothing.
     */
    reload(): boolean {
      const next = readTree(target).state
      if (JSON.stringify(next) === JSON.stringify(state)) return false
      state = next
      return true
    },
    /**
     * Carries on in other documents holding the same family, so that what was done before can
     * still be undone.
     */
    moveTo(next: TreeDocs): void {
      target = next
      state = readTree(target).state
    },
    commit(change: Step): Commit {
      const before = state
      const result = change(before)
      if (Result.isFailure(result)) return Result.fail(result.failure)
      const after = result.success
      const written = writeTreeChange(target, before, after)
      if (Result.isFailure(written)) return Result.fail([written.failure])
      refresh()
      return Result.succeed({
        undo: () => {
          writeTreeChange(target, after, reverted(before, after, { ...tombstone(), at: UNDONE_AT }))
          refresh()
        },
      })
    },
  }
}

export type TreeSession = ReturnType<typeof createTreeSession>
