/**
 * Where the arrow keys go. Up and down follow the family (parent, eldest child), or walk a column
 * of brothers and sisters; left and right walk along the row.
 */
import type { ChartModel, Scene, SceneCard } from './types'

export type Direction = 'up' | 'down' | 'left' | 'right'

const sameRow = (a: SceneCard, b: SceneCard) => Math.abs(a.y - b.y) < 8

export const neighbour = (
  model: ChartModel,
  scene: Scene,
  fromId: string,
  direction: Direction,
): string | undefined => {
  const cards = new Map(scene.cards.filter((card) => card.id).map((card) => [card.id, card]))
  const from = cards.get(fromId)
  if (!from) return undefined

  if (direction === 'left' || direction === 'right') {
    const way = direction === 'right' ? 1 : -1
    return [...cards.values()]
      .filter((card) => sameRow(card, from) && (card.x - from.x) * way > 0)
      .sort((a, b) => (a.x - b.x) * way)[0]?.id
  }

  const born = model.families.find((family) => family.children.some((c) => c.id === fromId))
  /** The card above or below in the same column of brothers and sisters. */
  const column = (way: 1 | -1): string | undefined =>
    born?.children
      .map((child) => cards.get(child.id)!)
      .filter((card) => card && card.x === from.x && (card.y - from.y) * way > 0)
      .sort((a, b) => (a.y - b.y) * way)[0]?.id

  /** The hub of the household this card heads. */
  const hubOfHead = model.families.find(
    (family) =>
      family.hub !== undefined &&
      family.hub !== fromId &&
      family.parents.includes(fromId) &&
      scene.households.some((h) => h.familyId === family.id),
  )?.hub

  if (direction === 'up') {
    const sibling = column(-1)
    if (sibling) return sibling
    if (hubOfHead) return hubOfHead
    if (!born) return undefined
    // The parent whose household this is, so that up from a child reaches the mother.
    const [parent] = [...born.parents].sort(
      (a, b) => Number(a === born.hub) - Number(b === born.hub),
    )
    return parent && cards.has(parent) ? parent : undefined
  }

  for (const family of model.families) {
    if (!family.parents.includes(fromId)) continue
    if (family.hub === fromId) {
      const partner = family.parents.find((id) => id !== fromId)
      if (partner && cards.has(partner) && cards.get(partner)!.y > from.y) return partner
    }
    const child = family.children.find((c) => cards.has(c.id))
    if (child) return child.id
  }
  const next = column(1)
  if (next) return next
  // Past the last of a person's own family: on to the next of their brothers and sisters, or of
  // their parent's.
  let at = fromId
  for (;;) {
    const family = model.families.find((f) => f.children.some((c) => c.id === at))
    if (!family) return undefined
    const left = cards.get(at)!
    const below = family.children
      .map((child) => cards.get(child.id)!)
      .filter((card) => card && card.x === left.x && card.y > left.y)
      .sort((p, q) => p.y - q.y)[0]
    if (below) return below.id
    const [parent] = family.parents
      .filter((id) => cards.has(id))
      .sort((p, q) => cards.get(p)!.x - cards.get(q)!.x)
    if (!parent || parent === at) return undefined
    at = parent
  }
}
