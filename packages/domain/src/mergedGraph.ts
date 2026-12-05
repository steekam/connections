import type { ParentLinkId, PersonId, TreeId, UnionId } from './ids'
import { createLinkClasses } from './linkClasses'
import { byStrength, isUsed, standingOf, type LinkRecord, type LinkStanding } from './links'
import type { ParentLink, Person, TreeState, Union } from './records'
import { refKey, type PersonRef } from './sameAs'
import { emptyTree, indexTree, valuesOf, type TreeIndex } from './tree'

export interface MergedTree {
  treeId: TreeId
  state: TreeState
}

export type SkipReason = 'cycle' | 'chain' | 'missing' | 'placeholder'

export interface UsedLink {
  a: PersonRef
  b: PersonRef
  standing: LinkStanding
}

export interface SkippedLink extends UsedLink {
  reason: SkipReason
}

/** A link that would join two different people of one tree: raised as "possible duplicate". */
export interface PossibleDuplicate {
  treeId: TreeId
  personIds: [PersonId, PersonId]
  via: UsedLink
}

export interface ParentConflict {
  node: PersonId
  parents: PersonId[]
}

export interface MergedGraph {
  /** One person per same-person class, ready for the relationship finder. */
  state: TreeState
  nodeOf: (ref: PersonRef) => PersonId | undefined
  membersOf: (node: PersonId) => readonly PersonRef[]
  used: readonly UsedLink[]
  skipped: readonly SkippedLink[]
  duplicates: readonly PossibleDuplicate[]
  /** Nodes with more biological parents than two, or two of one sex. They are kept, flagged. */
  conflicts: readonly ParentConflict[]
  /** The least certain link inside a person's class, or undefined for a person on their own. */
  weakestLink: (node: PersonId) => LinkStanding | undefined
}

const STRENGTH_ORDER: LinkStanding[] = [
  'confirmed',
  'one-family',
  'disputed',
  'waiting',
  'declined',
]

const activePersons = (index: TreeIndex): Person[] =>
  valuesOf(index.state.persons).filter((p) => index.person(p.id))

/**
 * The people of every readable tree as one graph (domain-model §5.3). Links are applied
 * strongest first; one that would put two people of one tree into one class, or make someone
 * their own ancestor, is left out and reported.
 */
export const buildMergedGraph = (
  trees: readonly MergedTree[],
  links: readonly LinkRecord[],
): MergedGraph => {
  const indexes = new Map<TreeId, TreeIndex>(trees.map((t) => [t.treeId, indexTree(t.state)]))
  const classes = createLinkClasses(indexes)
  const used: UsedLink[] = []
  const skipped: SkippedLink[] = []
  const duplicates: PossibleDuplicate[] = []
  const order = new Map(trees.map((t, i) => [t.treeId, i]))

  const find = (ref: PersonRef): Person | undefined => indexes.get(ref.treeId)?.person(ref.personId)

  for (const record of links.filter(isUsed).sort(byStrength)) {
    const { a, b } = record
    const link: UsedLink = { a, b, standing: standingOf(record.sides) }
    const pa = find(a)
    const pb = find(b)
    if (!pa || !pb) {
      skipped.push({ ...link, reason: 'missing' })
      continue
    }
    if (pa.isPlaceholder || pb.isPlaceholder) {
      skipped.push({ ...link, reason: 'placeholder' })
      continue
    }
    const verdict = classes.check(a, b)
    if (verdict === 'same') continue
    if (verdict === 'ok') {
      classes.join(a, b)
      used.push(link)
      continue
    }
    skipped.push({ ...link, reason: verdict })
    if (verdict === 'chain') {
      const shared = classes
        .membersOf(a)
        .find((m) => classes.membersOf(b).some((n) => n.treeId === m.treeId))
      const other = shared && classes.membersOf(b).find((n) => n.treeId === shared.treeId)
      if (shared && other) {
        duplicates.push({
          treeId: shared.treeId,
          personIds: [shared.personId, other.personId],
          via: link,
        })
      }
    }
  }

  // One node per class: its first member by tree order (then id) stands for it.
  const nodes = new Map<string, PersonId>()
  const memberLists = new Map<PersonId, PersonRef[]>()
  const refs: PersonRef[] = trees.flatMap((t) =>
    activePersons(indexes.get(t.treeId)!).map((p) => ({ treeId: t.treeId, personId: p.id })),
  )
  const rank = (r: PersonRef) => `${String(order.get(r.treeId)).padStart(4, '0')}${r.personId}`
  for (const ref of refs.sort((x, y) => rank(x).localeCompare(rank(y)))) {
    const root = classes.rootOf(ref)
    if (!nodes.has(root)) nodes.set(root, ref.personId)
    const node = nodes.get(root)!
    const list = memberLists.get(node)
    if (list) list.push(ref)
    else memberLists.set(node, [ref])
  }
  const nodeOf = (ref: PersonRef): PersonId | undefined =>
    find(ref) ? nodes.get(classes.rootOf(ref)) : undefined

  const persons: Record<PersonId, Person> = {}
  for (const [node, members] of memberLists) {
    const people = members.map((m) => find(m)!)
    const [first, ...rest] = people as [Person, ...Person[]]
    const names = { ...first.names }
    const seen = new Set(Object.values(names).map((n) => JSON.stringify([n.kind, n.parts])))
    for (const person of rest) {
      for (const [id, name] of Object.entries(person.names)) {
        const signature = JSON.stringify([name.kind, name.parts])
        if (seen.has(signature) || id in names) continue
        seen.add(signature)
        names[id as keyof typeof names] = name
      }
    }
    const sex =
      first.sex === 'unknown'
        ? (rest.find((p) => p.sex !== 'unknown')?.sex ?? 'unknown')
        : first.sex
    persons[node] = { ...first, id: node, names, sex }
  }

  const unions: Record<UnionId, Union> = {}
  const unionOf = new Map<UnionId, UnionId>()
  const unionByPair = new Map<string, UnionId>()
  const parentLinks: Record<ParentLinkId, ParentLink> = {}
  const linkSeen = new Set<string>()
  for (const { treeId } of trees) {
    const index = indexes.get(treeId)!
    for (const union of valuesOf(index.state.unions)) {
      if (!index.union(union.id)) continue
      const pa = nodeOf({ treeId, personId: union.partnerA })
      const pb = nodeOf({ treeId, personId: union.partnerB })
      if (!pa || !pb || pa === pb) continue
      const key = [pa, pb].sort().join('|')
      const kept = unionByPair.get(key)
      if (kept) {
        unionOf.set(union.id, kept)
        continue
      }
      unionByPair.set(key, union.id)
      unionOf.set(union.id, union.id)
      unions[union.id] = { ...union, partnerA: pa, partnerB: pb }
    }
    for (const link of valuesOf(index.state.parentLinks)) {
      if (!index.link(link.id) || !index.person(link.childId) || !index.person(link.parentId))
        continue
      const child = nodeOf({ treeId, personId: link.childId })
      const parent = nodeOf({ treeId, personId: link.parentId })
      if (!child || !parent || child === parent) continue
      const key = `${child}|${parent}|${link.type}`
      if (linkSeen.has(key)) continue
      linkSeen.add(key)
      const unionId = link.unionId ? unionOf.get(link.unionId) : undefined
      const { unionId: _dropped, ...rest } = link
      parentLinks[link.id] = {
        ...rest,
        childId: child,
        parentId: parent,
        ...(unionId ? { unionId } : {}),
      }
    }
  }

  const state: TreeState = {
    ...(trees[0]?.state ?? emptyTree('')),
    persons,
    unions,
    parentLinks,
    places: {},
    sources: {},
    notes: {},
    media: {},
    sameAsLinks: {},
    profiles: {},
  }

  const conflicts: ParentConflict[] = []
  const byChild = new Map<PersonId, ParentLink[]>()
  for (const link of Object.values(parentLinks)) {
    if (link.type !== 'biological') continue
    byChild.set(link.childId, [...(byChild.get(link.childId) ?? []), link])
  }
  for (const [node, list] of byChild) {
    const sexes = list.map((l) => persons[l.parentId]?.sex)
    const dup = (s: string) => sexes.filter((x) => x === s).length > 1
    if (list.length > 2 || dup('male') || dup('female')) {
      conflicts.push({ node, parents: list.map((l) => l.parentId) })
    }
  }

  const weakestLink = (node: PersonId): LinkStanding | undefined => {
    const members = memberLists.get(node)
    if (!members || members.length < 2) return undefined
    const keys = new Set(members.map(refKey))
    const inside = used.filter((u) => keys.has(refKey(u.a)) && keys.has(refKey(u.b)))
    return inside
      .map((u) => u.standing)
      .sort((x, y) => STRENGTH_ORDER.indexOf(y) - STRENGTH_ORDER.indexOf(x))[0]
  }

  return {
    state,
    nodeOf,
    membersOf: (node) => memberLists.get(node) ?? [],
    used,
    skipped,
    duplicates,
    conflicts,
    weakestLink,
  }
}
