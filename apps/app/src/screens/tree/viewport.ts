/** Where the chart sits in its window: screen = chart * k + (x, y). */
import type { Box, ChartModel, Scene, SceneHousehold } from '../../chart/types'

export type View = { x: number; y: number; k: number }
export type Size = { width: number; height: number }
/** The edges of the window that a panel covers. */
export type Inset = { right: number; bottom: number }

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

export const hull = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  }
}

type Surroundings = {
  /** The card of the person in focus: always wholly on screen at first. */
  own: Box
  /** The same with a partner standing beside them. */
  focus: Box
  above?: Box
}

/** The person in focus, their partner, and the nearest parent drawn above. */
export const surroundings = (scene: Scene, model: ChartModel, focusId: string): Surroundings => {
  const cards = new Map(scene.cards.map((card) => [card.id, card]))
  const own = cards.get(focusId) ?? scene.cards[0]!
  const [partner] = model.families
    .filter((family) => family.parents.includes(focusId))
    .flatMap((family) => family.parents)
    .flatMap((id) => cards.get(id) ?? [])
    .filter((card) => card !== own && card.y === own.y)
  const focus = partner ? hull([own, partner]) : own
  const [above] = model.families
    .filter((family) => family.children.some((child) => child.id === focusId))
    .flatMap((family) => family.parents)
    .flatMap((id) => cards.get(id) ?? [])
    .filter((card) => card.y < own.y)
    .sort((a, b) => b.y - a.y || Math.abs(a.x - own.x) - Math.abs(b.x - own.x))
  return above ? { own, focus, above } : { own, focus }
}

const EDGE = 8
/** Room above a card for a household's title. */
const TITLE_ROOM = 60

/**
 * The first look at a chart: all of it when it fits at a readable size. Else the person in focus
 * and the parent above them, from the top of the chart when an elder up there would be seen.
 */
export const openingView = (
  scene: Scene,
  size: Size,
  { own, focus, above }: Surroundings,
): View => {
  // A person and partner wider than the window open smaller, so that both are in sight.
  const core = above ? hull([focus, above]) : focus
  const k = Math.min(
    clamp(fitZoom(scene, size), OPENING_ZOOM, 1),
    Math.max(0.6, (size.width - 2 * EDGE) / core.width),
  )
  const along = (length: number, room: number, centre: number, share: number) =>
    length * k <= room
      ? (room - length * k) / 2
      : clamp(room * share - centre * k, room - length * k, 0)
  const fits = core.width * k <= size.width - 2 * EDGE + 0.001
  const middle = fits ? core : focus
  // Never at the cost of cutting the person in focus, nor the mother who heads the house when she
  // fits beside them.
  const left = fits ? Math.min(own.x, core.x) : own.x
  const right = fits ? Math.max(own.x + own.width, core.x + core.width) : own.x + own.width
  const x = clamp(
    along(scene.width, size.width, middle.x + middle.width / 2, 0.5),
    EDGE - left * k,
    size.width - EDGE - right * k,
  )

  const vertical = (): number => {
    const spare = along(scene.height, size.height, focus.y + focus.height / 2, 0.55)
    if (scene.height * k <= size.height) return spare
    const top = Math.min(...scene.cards.map((card) => card.y))
    const elderSeen = scene.cards.some(
      (card) =>
        card.y === top && card.x * k + x >= 0 && (card.x + card.width) * k + x <= size.width,
    )
    if (elderSeen && (focus.y + focus.height) * k <= size.height - 16) return 0
    const from = above ? above.y - TITLE_ROOM : 0
    return above && (focus.y + focus.height - from) * k <= size.height
      ? Math.min(0, -from * k)
      : spare
  }

  return { k, x, y: vertical() }
}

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

/**
 * Puts the new person's place in the middle of the clear part of the window, along with the person
 * they are added to when both fit at a readable size.
 */
export const placeView = (view: View, place: Box, from: Box, size: Size): View => {
  const both = hull([place, from])
  const fit = Math.min((size.width - 2 * EDGE) / both.width, (size.height - 2 * EDGE) / both.height)
  const k = fit >= 0.65 ? Math.min(view.k, fit) : view.k
  const box = fit >= 0.65 ? both : place
  return {
    k,
    x: size.width / 2 - (box.x + box.width / 2) * k,
    y: size.height / 2 - (box.y + box.height / 2) * k,
  }
}

/** One household filling the width of the window, from its label down. */
export const houseView = (house: SceneHousehold, size: Size): View => {
  const k = clamp((size.width - 2 * EDGE) / house.width, MIN_ZOOM, 1)
  const x = house.width * k <= size.width ? (size.width - house.width * k) / 2 : EDGE
  return { k, x: x - house.x * k, y: EDGE - (house.y - 12) * k }
}
