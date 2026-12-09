/**
 * Where the add buttons go around the selected card, in screen pixels. A button is drawn only where
 * it lies on no other card and no house label, its words under or beside its dot. One that fits
 * nowhere is offered in the panel instead.
 */
import type { Box } from '../../chart/types'
import type { Adding } from './adding'

export type Side = 'top' | 'bottom' | 'left' | 'right'

export type Point = {
  key: Adding['relative'] | 'couple-child'
  adding: Adding
  x: number
  y: number
  side: Side
  /** The words of an upper or lower button, put beside its dot where they do not fit past it. */
  beside?: boolean
  caption: string
  label: string
}

/** From a card's edge to the middle of its button: a 16px gap and half of a 32px dot. */
const OFF = 32

export const pointsAround = (
  card: Box,
  /** The bottom of the card, or of the "more relatives" button under it. */
  foot: number,
  id: Adding['id'],
  name: string,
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
  return [
    point('parent', cx, card.y - OFF, 'top', 'Parent', `Add a parent of ${name}`),
    point('partner', card.x + card.width + OFF, cy, 'right', 'Partner', `Add a partner of ${name}`),
    point('sibling', card.x - OFF, cy, 'left', 'Sibling', `Add a brother or sister of ${name}`),
    point('child', cx, foot + OFF, 'bottom', 'Child', `Add a child of ${name}`),
  ]
}

/** Sorts the buttons into those with a clear place on the chart and those without one. */
export const place = (points: Point[], taken: Box[], narrow: boolean) => {
  const drawn: Point[] = []
  const crowded: Point[] = []
  const used = [...taken]
  const free = (point: Point) =>
    !coveredBoxes(point, narrow).some((box) => used.some((other) => overlap(box, other)))
  for (const point of points) {
    const upright = point.side === 'top' || point.side === 'bottom'
    const fits = [point, ...(upright ? [{ ...point, beside: true }] : [])].find(free)
    if (!fits) {
      crowded.push(point)
      continue
    }
    drawn.push(fits)
    used.push(...coveredBoxes(fits, narrow))
  }
  return { drawn, crowded }
}

/** The dot and the words of a button. */
export const coveredBoxes = ({ x, y, side, beside, caption }: Point, narrow: boolean): Box[] => {
  const width = caption.length * 9 + 16
  const below = narrow && (side === 'left' || side === 'right')
  const words = beside
    ? { x: x + 20, y: y - 12 }
    : side === 'top'
      ? { x: x - width / 2, y: y - 44 }
      : side === 'bottom' || below
        ? { x: x - width / 2, y: y + 20 }
        : side === 'left'
          ? { x: x - 20 - width, y: y - 12 }
          : { x: x + 20, y: y - 12 }
  return [
    { x: x - 16, y: y - 16, width: 32, height: 32 },
    { ...words, width, height: 24 },
  ]
}

export const overlap = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
