import { descentParentIds } from './graph'
import type { PersonId, TreeId } from './ids'
import { refKey, type PersonRef } from './sameAs'
import type { TreeIndex } from './tree'

export type JoinCheck = 'ok' | 'same' | 'cycle' | 'chain'

export interface LinkClasses {
  /** Key of the class a person belongs to. A person on their own is their own class. */
  rootOf: (ref: PersonRef) => string
  same: (a: PersonRef, b: PersonRef) => boolean
  membersOf: (ref: PersonRef) => readonly PersonRef[]
  /**
   * Whether joining the two people's classes is allowed. 'same': already one class. 'chain':
   * the class would hold two different people of one tree. 'cycle': someone would become their
   * own ancestor in the merged graph.
   */
  check: (a: PersonRef, b: PersonRef) => JoinCheck
  /** Joins without checking; call `check` first. */
  join: (a: PersonRef, b: PersonRef) => void
}

/**
 * Same-person classes over several trees, as a union-find. Rules follow
 * search-and-matching §3.2: a class never holds two people of one tree, and never makes a
 * person their own ancestor.
 */
export const createLinkClasses = (
  trees: ReadonlyMap<TreeId, TreeIndex>,
  pairs: readonly (readonly [PersonRef, PersonRef])[] = [],
): LinkClasses => {
  const parent = new Map<string, string>()
  const members = new Map<string, PersonRef[]>()

  const find = (key: string): string => {
    let root = key
    for (let next = parent.get(root); next !== undefined; next = parent.get(root)) root = next
    for (let node = key; node !== root;) {
      const next = parent.get(node)!
      parent.set(node, root)
      node = next
    }
    return root
  }
  const membersOfRoot = (root: string, ref: PersonRef): PersonRef[] => members.get(root) ?? [ref]

  const parentsOfRef = (ref: PersonRef): PersonRef[] => {
    const index = trees.get(ref.treeId)
    if (!index) return []
    return descentParentIds(index, ref.personId).map((personId: PersonId) => ({
      treeId: ref.treeId,
      personId,
    }))
  }

  /** Classes reachable upward from a class, through any member's parents. */
  const upward = (ref: PersonRef): Set<string> => {
    const start = find(refKey(ref))
    const seen = new Set<string>()
    const queue = [...membersOfRoot(start, ref)]
    for (let ref = queue.pop(); ref; ref = queue.pop()) {
      for (const up of parentsOfRef(ref)) {
        const root = find(refKey(up))
        if (seen.has(root)) continue
        seen.add(root)
        queue.push(...membersOfRoot(root, up))
      }
    }
    return seen
  }

  const classes: LinkClasses = {
    rootOf: (ref) => find(refKey(ref)),
    same: (a, b) => find(refKey(a)) === find(refKey(b)),
    membersOf: (ref) => membersOfRoot(find(refKey(ref)), ref),
    check: (a, b) => {
      const ra = find(refKey(a))
      const rb = find(refKey(b))
      if (ra === rb) return 'same'
      const ma = membersOfRoot(ra, a)
      const mb = membersOfRoot(rb, b)
      if (ma.some((m) => mb.some((n) => n.treeId === m.treeId))) return 'chain'
      // With nothing linked yet, people of different trees cannot be each other's ancestors.
      if (members.size === 0) return 'ok'
      return upward(a).has(rb) || upward(b).has(ra) ? 'cycle' : 'ok'
    },
    join: (a, b) => {
      const ra = find(refKey(a))
      const rb = find(refKey(b))
      if (ra === rb) return
      const merged = [...membersOfRoot(ra, a), ...membersOfRoot(rb, b)]
      parent.set(rb, ra)
      members.set(ra, merged)
      members.delete(rb)
    },
  }
  for (const [a, b] of pairs) if (classes.check(a, b) === 'ok') classes.join(a, b)
  return classes
}
