/** Where the chart sits in its window: screen = chart * k + (x, y). */
import type { Box, Scene } from '../../chart/types'

export type View = { x: number; y: number; k: number }
export type Size = { width: number; height: number }

export const MAX_ZOOM = 2
const MIN_ZOOM = 0.4
/** The smallest zoom a chart opens at: names stay near their full size. */
const OPENING_ZOOM = 0.85

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export const fitZoom = (scene: Scene, size: Size): number =>
  Math.min(size.width / scene.width, size.height / scene.height)

/** Zooms by `factor`, keeping the point (px, py) of the window where it is. */
export const zoomAt = (
  view: View,
  factor: number,
  px: number,
  py: number,
  scene: Scene,
  size: Size,
): View => {
  // Far enough out to see everything, however large the chart is.
  const low = Math.min(MIN_ZOOM, fitZoom(scene, size))
  const k = clamp(view.k * factor, low, MAX_ZOOM)
  const ratio = k / view.k
  return { k, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio }
}

/**
 * The first look at a chart: all of it when it fits at a readable size, else the person in
 * focus, a little above the middle so that more of the younger generations shows.
 */
export const openingView = (scene: Scene, size: Size, focus: Box): View => {
  const k = clamp(fitZoom(scene, size), OPENING_ZOOM, 1)
  const along = (length: number, room: number, centre: number, share: number) =>
    length * k <= room
      ? (room - length * k) / 2
      : clamp(room * share - centre * k, room - length * k, 0)
  return {
    k,
    x: along(scene.width, size.width, focus.x + focus.width / 2, 0.5),
    y: along(scene.height, size.height, focus.y + focus.height / 2, 0.4),
  }
}

export const centredOn = (box: Box, size: Size, k: number): View => ({
  k,
  x: size.width / 2 - (box.x + box.width / 2) * k,
  y: size.height / 2 - (box.y + box.height / 2) * k,
})

/** Moves just enough to bring the whole box, and a margin, into the window. */
export const reveal = (view: View, box: Box, size: Size, margin = 16): View => {
  const along = (offset: number, start: number, length: number, room: number) => {
    const low = offset + start * view.k
    const high = low + length * view.k
    if (low < margin) return offset + margin - low
    if (high > room - margin) return offset - Math.min(high - room + margin, low - margin)
    return offset
  }
  return {
    k: view.k,
    x: along(view.x, box.x, box.width, size.width),
    y: along(view.y, box.y, box.height, size.height),
  }
}
