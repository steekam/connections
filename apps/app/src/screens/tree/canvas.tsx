/**
 * The window onto the chart: drag to move, two fingers or the wheel with Ctrl to zoom, arrow keys
 * to go from relative to relative. Moving changes one transform; nothing is redrawn by hand.
 * Over the chart sit the buttons that add relatives: around the selected card, and on the
 * marriage diamonds.
 */
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  onSettled,
  Show,
  untrack,
} from 'solid-js'
import { neighbour, type Direction } from '../../chart/keys'
import type { Box, ChartModel, Scene, SceneCard } from '../../chart/types'
import type { PhotoFile } from '../../photos/load'
import { PlusIcon } from '../../ui/icons'
import type { Adding } from './adding'
import {
  GhostCard,
  Household,
  houseLabelBox,
  Knot,
  Line,
  NewCard,
  Note,
  noteBox,
  PersonCard,
  UnknownCard,
} from './cards'
import { coveredBoxes, overlap, place, pointsAround, type Point } from './points'
import { hull, reveal, zoomAt, type Inset, type Size, type View } from './viewport'

export type CanvasProps = {
  model: ChartModel
  scene: Scene
  scale: number
  /** The thumbnail on someone's card, if they have one. */
  photoOf: (id: string) => PhotoFile | undefined
  view: View
  size: Size
  /** What the panel of the selected person covers. */
  inset: Inset
  selected: string | undefined
  /** The family of the chosen marriage diamond. */
  knot: string | undefined
  /** The card standing in for the person being added. */
  standIn: string | undefined
  /** Narrow screens write the captions of the side buttons under them. */
  narrow: boolean
  mayAdd: boolean
  adding: boolean
  /** The add buttons with no clear place on the chart, for the panel to offer. */
  onCrowded: (points: Point[]) => void
  onView: (change: (view: View) => View) => void
  onSize: (size: Size) => void
  /** A card was tapped, or the background (`undefined`). */
  onSelect: (id: string | undefined) => void
  onKnot: (familyId: string) => void
  onExpand: (id: string) => void
  onAdd: (adding: Adding) => void
  onEscape: () => void
  onHome: () => void
}

/** A finger that moved this far is dragging, not tapping. */
const DRAG = 8

const ARROWS: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

const LETTERS: Record<string, Adding['relative']> = {
  p: 'parent',
  c: 'child',
  s: 'sibling',
  r: 'partner',
}

/** Below this zoom the add buttons would bury the chart. */
const BUTTONS_FROM = 0.6

export const Canvas = (props: CanvasProps) => {
  const help = createUniqueId()
  let frame!: HTMLDivElement
  const [chosen, setChosen] = createSignal<string | undefined>()
  const people = () => new Map(props.model.people.map((person) => [person.id, person]))
  /** The card Tab reaches: the selected one, the last one visited, else the person in focus. */
  const active = () => {
    const id = props.selected ?? chosen()
    return id && people().has(id) ? id : props.model.focusId
  }

  const screen = (box: Box): Box => ({
    x: box.x * props.view.k + props.view.x,
    y: box.y * props.view.k + props.view.y,
    width: box.width * props.view.k,
    height: box.height * props.view.k,
  })
  const at = (point: { x: number; y: number }) => screen({ ...point, width: 0, height: 0 })
  const clear = (): Size => ({
    width: props.size.width - props.inset.right,
    height: props.size.height - props.inset.bottom,
  })
  const buttons = () => props.mayAdd && !props.adding && props.view.k >= BUTTONS_FROM
  const parentsOf = (familyId: string) =>
    props.model.families.find((family) => family.id === familyId)?.parents ?? []
  const couple = (familyId: string) =>
    parentsOf(familyId)
      .map((id) => people().get(id)?.given)
      .join(' and ')

  /** What a button must not lie on: the other cards and the house labels. */
  const occupied = (): Box[] => {
    const seen = -props.view.x / props.view.k
    const edge = 8 * props.scale
    return [
      ...props.scene.cards
        .filter((card) => card.id !== props.selected || !card.id)
        // A card's own margin may be touched, never what is written on it.
        .map((card) => ({
          x: card.x + edge,
          y: card.y + edge,
          width: card.width - 2 * edge,
          height: card.height - 2 * edge,
        })),
      ...props.scene.cards.flatMap((card) => card.moreBox ?? []),
      ...props.scene.households.map((house) => houseLabelBox(house, props.scale, seen)),
    ].map(screen)
  }

  const wanted = (): Point[] => {
    if (!buttons()) return []
    const id = props.selected
    const card = id && props.scene.cards.find((c) => c.id === id)
    if (card) {
      const foot = screen(card.moreBox ?? card)
      // The empty places drawn around the person in focus already add those relatives.
      const ghosts =
        card.id === props.model.focusId
          ? props.scene.cards.flatMap((other) => other.ghost ?? [])
          : []
      return pointsAround(
        screen(card),
        foot.y + foot.height,
        card.id as Adding['id'],
        people().get(card.id)?.given ?? '',
      ).filter((point) => !(ghosts as string[]).includes(point.key))
    }
    const knot = props.scene.knots.find((k) => k.familyId === props.knot)
    if (!knot) return []
    const [a, b] = parentsOf(knot.familyId) as Adding['id'][]
    const spot = at(knot)
    return [
      {
        key: 'couple-child',
        adding: { relative: 'child', id: a!, otherParent: b! },
        x: spot.x,
        y: spot.y + 36,
        side: 'bottom',
        caption: 'Child',
        label: `Add a child of ${couple(knot.familyId)}`,
      },
    ]
  }
  const placed = createMemo(() => place(wanted(), occupied(), props.narrow))
  const points = () => placed().drawn

  createEffect(
    () =>
      placed()
        .crowded.map((point) => point.label)
        .join('|'),
    () => {
      props.onCrowded(untrack(() => placed().crowded))
    },
  )

  /** The buttons, and the selected card with the room up to those above and below it. */
  const taken = createMemo((): Box[] => {
    const card = props.scene.cards.find((c) => c.id === props.selected)
    const boxes = (list: Point[]) => list.flatMap((point) => coveredBoxes(point, props.narrow))
    const stacked = (point: Point) => point.key === 'parent' || point.key === 'child'
    const column = card ? [hull([screen(card), ...boxes(points().filter(stacked))])] : []
    return [...column, ...boxes(points())]
  })

  /** A generation's name is written whole and clear of the buttons, or not at all. */
  const hidden = (label: Scene['labels'][number]) => {
    const box = screen(noteBox(label, props.scale))
    const { width, height } = clear()
    return (
      box.x < 0 ||
      box.y < 0 ||
      box.x + box.width > width ||
      box.y + box.height > height ||
      taken().some((other) => overlap(box, other))
    )
  }

  /** The selected person with their parents, partners, children, brothers and sisters. */
  const kin = createMemo(() => {
    const id = props.selected
    if (!id) return undefined
    const { families } = props.model
    const parents = families
      .filter((f) => f.children.some((child) => child.id === id))
      .flatMap((f) => f.parents)
    return new Set([
      id,
      ...parents,
      ...families.flatMap((f) => {
        const own = f.parents.includes(id)
        if (!own && !f.parents.some((parent) => parents.includes(parent))) return []
        return [...(own ? f.parents : []), ...f.children.map((child) => child.id)]
      }),
    ])
  })

  /** The families of the selected person or couple, whose lines stand out. */
  const touched = createMemo(() => {
    const id = props.selected
    if (id) {
      return new Set(
        props.model.families
          .filter((f) => f.parents.includes(id) || f.children.some((child) => child.id === id))
          .map((f) => f.id),
      )
    }
    return props.knot ? new Set([props.knot]) : undefined
  })

  const zoom = (factor: number, px = props.size.width / 2, py = props.size.height / 2) =>
    props.onView((view) => zoomAt(view, factor, px, py, props.scene, props.size))
  const pan = (dx: number, dy: number) =>
    props.onView((view) => ({ ...view, x: view.x + dx, y: view.y + dy }))

  const show = (id: string) => {
    const card = props.scene.cards.find((c) => c.id === id)
    if (card) props.onView((view) => reveal(view, card, clear()))
  }
  /** A diamond reached with the keyboard off the screen is brought onto it. */
  const seek = (el: Element, at: { x: number; y: number }) => {
    if (!el.matches(':focus-visible')) return
    props.onView((view) => {
      const half = 28 / view.k
      const box = { x: at.x - half, y: at.y - half, width: 2 * half, height: 2 * half }
      return reveal(view, box, clear(), 0)
    })
  }
  const element = (id: string) => frame.querySelector<SVGElement>(`[data-person="${id}"]`)
  const go = (id: string) => {
    setChosen(id)
    element(id)?.focus({ preventScroll: true })
    show(id)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const direction = ARROWS[event.key]
    if (direction) {
      event.preventDefault()
      const next = neighbour(props.model, props.scene, active(), direction)
      if (!next || next === props.standIn) return
      go(next)
      // The selection travels with the focus.
      if (props.selected) props.onSelect(next)
      return
    }
    if (event.key === 'Escape') {
      props.onEscape()
      return
    }
    const relative = LETTERS[event.key.toLowerCase()]
    if (relative) {
      if (!props.mayAdd || props.adding) return
      event.preventDefault()
      props.onAdd({ relative, id: active() as Adding['id'] })
      return
    }
    if (event.key === '+' || event.key === '=') zoom(1.25)
    else if (event.key === '-') zoom(0.8)
    else if (event.key === '0') props.onHome()
    else if (event.key === 'Home') go(props.model.focusId)
    else return
    event.preventDefault()
  }

  const fingers = new Map<number, { x: number; y: number }>()
  let travelled = 0
  const local = (event: { clientX: number; clientY: number }) => {
    const box = frame.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    if (fingers.size === 0) travelled = 0
    fingers.set(event.pointerId, local(event))
  }

  const onPointerMove = (event: PointerEvent) => {
    const before = fingers.get(event.pointerId)
    if (!before) return
    const now = local(event)
    const others = [...fingers].filter(([id]) => id !== event.pointerId).map(([, point]) => point)
    fingers.set(event.pointerId, now)
    const [other] = others
    if (other) {
      travelled = Infinity
      const was = Math.hypot(before.x - other.x, before.y - other.y)
      const is = Math.hypot(now.x - other.x, now.y - other.y)
      pan((now.x - before.x) / 2, (now.y - before.y) / 2)
      if (was > 0) zoom(is / was, (now.x + other.x) / 2, (now.y + other.y) / 2)
      return
    }
    const dx = now.x - before.x
    const dy = now.y - before.y
    if (travelled <= DRAG) {
      travelled += Math.hypot(dx, dy)
      // Captured only now, so that a plain tap still reaches the card under the finger.
      if (travelled > DRAG) frame.setPointerCapture(event.pointerId)
    }
    pan(dx, dy)
  }

  const onPointerUp = (event: PointerEvent) => {
    fingers.delete(event.pointerId)
  }

  onSettled(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect
      props.onSize({ width, height })
    })
    observer.observe(frame)

    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const at = local(event)
      // A trackpad pinch arrives as a wheel turn with Ctrl held.
      if (event.ctrlKey || event.metaKey) zoom(Math.exp(-event.deltaY * 0.01), at.x, at.y)
      else pan(-event.deltaX, -event.deltaY)
    }
    // The end of a drag must not open the card it started on.
    const onClick = (event: MouseEvent) => {
      if (travelled <= DRAG) return
      travelled = 0
      event.preventDefault()
      event.stopPropagation()
    }
    frame.addEventListener('wheel', onWheel, { passive: false })
    frame.addEventListener('click', onClick, true)
    return () => {
      observer.disconnect()
      frame.removeEventListener('wheel', onWheel)
      frame.removeEventListener('click', onClick, true)
    }
  })

  const cardKey = (card: SceneCard) => card.id || card.ghost || `unknown:${card.household}`

  return (
    <div
      class="tree-canvas"
      ref={(el) => (frame = el)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={(event: MouseEvent) => {
        const target = event.target as Element
        if (!target.closest('[data-person], .chart-more, .chart-ghost, button')) {
          props.onSelect(undefined)
        }
      }}
      // WebKit would start dragging a link itself and cancel the pointer.
      onDragStart={(event: DragEvent) => event.preventDefault()}
      onKeyDown={onKeyDown}
      onScroll={() => {
        // Focusing a card must not scroll the window under the chart.
        frame.scrollTo(0, 0)
      }}
    >
      <p class="visually-hidden" id={help}>
        Use the arrow keys to go from one relative to another, Enter to select one, Escape to let
        go, plus and minus to zoom.
        <Show when={props.mayAdd}>
          {' '}
          Press P to add a parent, C a child, S a brother or sister, R a partner.
        </Show>{' '}
        The List view shows the same family as a list.
      </p>
      <svg
        class="tree-chart"
        width="100%"
        height="100%"
        role="group"
        aria-label="Family chart"
        aria-describedby={help}
      >
        <g transform={`translate(${props.view.x} ${props.view.y}) scale(${props.view.k})`}>
          <For each={props.scene.households} keyed={(h) => h.familyId}>
            {(household) => (
              <Household
                household={household()}
                scale={props.scale}
                seen={{
                  left: -props.view.x / props.view.k,
                  right: (props.size.width - props.view.x) / props.view.k,
                }}
              />
            )}
          </For>
          <For each={props.scene.lines}>
            {(line) => <Line line={line} lit={touched()?.has(line.familyId)} />}
          </For>
          <For each={props.scene.knots}>
            {(knot) => <Knot knot={knot} active={props.knot === knot.familyId} />}
          </For>
          <For each={props.scene.labels}>
            {(label) => <Note label={label} scale={props.scale} hidden={hidden(label)} />}
          </For>
          <For each={props.scene.cards} keyed={cardKey}>
            {(card) => (
              <Show
                when={people().get(card().id)}
                fallback={
                  <Show
                    when={card().ghost}
                    fallback={<UnknownCard card={card()} scale={props.scale} />}
                  >
                    {(relative) => (
                      <Show when={props.mayAdd}>
                        <GhostCard
                          card={card()}
                          scale={props.scale}
                          href={`/family/person/${props.model.focusId}/add/${relative()}`}
                          of={people().get(props.model.focusId)?.given ?? ''}
                          onOpen={() =>
                            props.onAdd({
                              relative: relative(),
                              id: props.model.focusId as Adding['id'],
                            })
                          }
                        />
                      </Show>
                    )}
                  </Show>
                }
              >
                {(person) => (
                  <Show
                    when={card().id !== props.standIn}
                    fallback={<NewCard card={card()} label={person().given} scale={props.scale} />}
                  >
                    <PersonCard
                      card={card()}
                      person={person()}
                      photo={props.photoOf(card().id)}
                      onScreen={overlap(screen(card()), { x: 0, y: 0, ...props.size })}
                      scale={props.scale}
                      active={active() === card().id}
                      selected={props.selected === card().id}
                      near={kin()?.has(card().id)}
                      onSelect={() => props.onSelect(card().id)}
                      onExpand={() => {
                        const id = card().id
                        setChosen(id)
                        props.onExpand(id)
                      }}
                      onFocus={(el) => {
                        setChosen(card().id)
                        // Only the keyboard moves the chart; a tap must stay where it landed.
                        // The screen itself keeps the selected card clear of its panel.
                        if (el.matches(':focus-visible') && props.selected !== card().id) {
                          show(card().id)
                        }
                      }}
                    />
                  </Show>
                )}
              </Show>
            )}
          </For>
        </g>
      </svg>
      <Show when={buttons()}>
        <For each={props.scene.knots} keyed={(k) => k.familyId}>
          {(knot) => (
            <button
              type="button"
              class="tree-knot"
              data-knot={knot().familyId}
              style={{ left: `${at(knot()).x}px`, top: `${at(knot()).y}px` }}
              tabindex={parentsOf(knot().familyId).includes(active()) ? 0 : -1}
              aria-label={`${knot().married ? 'Marriage' : 'Couple'} of ${couple(knot().familyId)}`}
              aria-pressed={props.knot === knot().familyId ? 'true' : 'false'}
              onClick={() => props.onKnot(knot().familyId)}
              onFocus={(event) => seek(event.currentTarget, knot())}
            />
          )}
        </For>
      </Show>
      <For each={points()} keyed={(p) => p.key}>
        {(point) => (
          <button
            type="button"
            class={`tree-point tree-point-${point().beside ? 'beside' : point().side}`}
            style={{ left: `${point().x}px`, top: `${point().y}px` }}
            aria-label={point().label}
            onClick={() => props.onAdd(point().adding)}
          >
            <span class="tree-point-dot" aria-hidden="true">
              <PlusIcon />
            </span>
            <span class="tree-point-caption" aria-hidden="true">
              {point().caption}
            </span>
          </button>
        )}
      </For>
    </div>
  )
}
