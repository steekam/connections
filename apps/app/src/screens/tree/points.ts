/**
 * Where the add buttons go around the selected card, in screen pixels. They never move to dodge
 * other cards: what they cover is faded instead. A "Child with Akoth" button whose marriage is off
 * the screen waits at that edge, and no two buttons sit on each other, so that every wife's button
 * is in sight.
 */
import type { Box } from '../../chart/types'
import type { Adding } from './adding'

export type Side = 'top' | 'bottom' | 'left' | 'right' | 'edge-left' | 'edge-right'

export type Point = {
  key: string
  adding: Adding
  x: number
  y: number
  side: Side
  caption: string
  label: string
}

/** From a card's edge to the middle of its button: a 16px gap and half of a 32px dot. */
const OFF = 32
/** Half of the largest target, so a pinned button stays whole. */
const EDGE = 28
/** How finely a free spot is looked for. */
const STEP = 8
/** From the bottom of the window, for a button with its words under it. */
const FLOOR = 48

type Around = {
  card: Box
  /** The bottom of the card, or of the "more relatives" button under it. */
  foot: number
  /** The part of the window not under a panel. */
  window: { width: number; height: number }
}

export type Marriage = { partner: Adding['id']; name: string; at?: { x: number; y: number } }

export const pointsAround = (
  { card, foot, window }: Around,
  id: Adding['id'],
  name: string,
  /** One for each partner. With several, a child is added at the marriage it belongs to. */
  marriages: Marriage[],
  narrow: boolean,
): Point[] => {
  const cx = card.x + card.width / 2
  const cy = card.y + card.height / 2
  const point = (
    relative: Adding['relative'],
    x: number,
    y: number,
    side: Side,
    caption: string,
    label: string,
  ): Point => ({ key: relative, adding: { relative, id }, x, y, side, caption, label })
  const points = [
    point('parent', cx, card.y - OFF, 'top', 'Parent', `Add a parent of ${name}`),
    point('partner', card.x + card.width + OFF, cy, 'right', 'Partner', `Add a partner of ${name}`),
    point('sibling', card.x - OFF, cy, 'left', 'Sibling', `Add a brother or sister of ${name}`),
  ]
  if (marriages.length < 2 || marriages.some((marriage) => !marriage.at)) {
    return [...points, point('child', cx, foot + OFF, 'bottom', 'Child', `Add a child of ${name}`)]
  }

  const floor = Math.max(EDGE, window.height - FLOOR)
  const children = marriages.map(({ partner, name: other, at }): Point => {
    const side: Side =
      at!.x < EDGE ? 'edge-left' : at!.x > window.width - EDGE ? 'edge-right' : 'bottom'
    return {
      key: `child-${partner}`,
      adding: { relative: 'child', id, otherParent: partner },
      x: Math.min(window.width - EDGE, Math.max(EDGE, at!.x)),
      y: Math.min(floor, Math.max(EDGE, at!.y)),
      side,
      caption: `Child with ${other}`,
      label: `Add a child of ${name} and ${other}`,
    }
  })
  const taken = [card, ...points.flatMap((p) => coveredBoxes(p, narrow))]
  // Those on screen stay at their diamonds; the ones waiting at an edge make way for them.
  const waiting = (p: Point) => Number(p.side !== 'bottom')
  const free = (point: Point) =>
    !coveredBoxes(point, narrow).some((box) => taken.some((other) => overlap(box, other)))
  for (const child of [...children].sort((a, b) => waiting(a) - waiting(b))) {
    const from = child.y
    // The nearest free spot below or above, inside the window.
    for (let off = 0; off <= window.height && !free(child); off += STEP) {
      const spot = [from + off, from - off].find(
        (y) => y >= EDGE && y <= floor && free({ ...child, y }),
      )
      child.y = spot ?? from
    }
    taken.push(...coveredBoxes(child, narrow))
  }
  return [...points, ...children]
}

/** The dot and the words of a button, to tell which cards are under it. */
export const coveredBoxes = ({ x, y, side, caption }: Point, narrow: boolean): Box[] => {
  const width = caption.length * 9 + 16
  const below = narrow && (side === 'left' || side === 'right')
  const words =
    side === 'top'
      ? { x: x - width / 2, y: y - 44 }
      : side === 'bottom' || below
        ? { x: x - width / 2, y: y + 20 }
        : side === 'left' || side === 'edge-right'
          ? { x: x - 20 - width, y: y - 12 }
          : { x: x + 20, y: y - 12 }
  return [
    { x: x - 16, y: y - 16, width: 32, height: 32 },
    { ...words, width, height: 24 },
  ]
}

export const overlap = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
