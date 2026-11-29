/**
 * The window onto the chart: drag to move, two fingers or the wheel with Ctrl to zoom, arrow keys
 * to go from relative to relative. Moving changes one transform; nothing is redrawn by hand.
 */
import { createSignal, createUniqueId, For, onSettled, Show } from 'solid-js'
import { neighbour, type Direction } from '../../chart/keys'
import type { ChartModel, Scene, SceneCard } from '../../chart/types'
import { GhostCard, Household, Line, PersonCard, UnknownCard } from './cards'
import { reveal, zoomAt, type Size, type View } from './viewport'

export type CanvasProps = {
  model: ChartModel
  scene: Scene
  scale: number
  view: View
  size: Size
  onView: (change: (view: View) => View) => void
  onSize: (size: Size) => void
  onOpen: (id: string) => void
  onExpand: (id: string) => void
  onAdd: (relative: 'parent' | 'partner' | 'child') => void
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

export const Canvas = (props: CanvasProps) => {
  const help = createUniqueId()
  let frame!: HTMLDivElement
  const [chosen, setChosen] = createSignal<string | undefined>()
  const people = () => new Map(props.model.people.map((person) => [person.id, person]))
  /** The card Tab reaches: the last one visited, else the person in focus. */
  const active = () => {
    const id = chosen()
    return id && people().has(id) ? id : props.model.focusId
  }

  const zoom = (factor: number, px = props.size.width / 2, py = props.size.height / 2) =>
    props.onView((view) => zoomAt(view, factor, px, py, props.scene, props.size))
  const pan = (dx: number, dy: number) =>
    props.onView((view) => ({ ...view, x: view.x + dx, y: view.y + dy }))

  const show = (id: string) => {
    const card = props.scene.cards.find((c) => c.id === id)
    if (card) props.onView((view) => reveal(view, card, props.size))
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
      if (next) go(next)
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

  const partnerOf = (familyId: string): string => {
    const family = props.model.families.find((f) => f.id === familyId)
    const partner = family?.parents.find((id) => id !== family.hub)
    return (partner && people().get(partner)?.given) || ''
  }

  const cardKey = (card: SceneCard) => card.id || card.ghost || `unknown:${card.household}`

  return (
    <div
      class="tree-canvas"
      ref={(el) => (frame = el)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      // WebKit would start dragging a link itself and cancel the pointer.
      onDragStart={(event: DragEvent) => event.preventDefault()}
      onKeyDown={onKeyDown}
      onScroll={() => {
        // Focusing a card must not scroll the window under the chart.
        frame.scrollTo(0, 0)
      }}
    >
      <p class="visually-hidden" id={help}>
        Use the arrow keys to go from one relative to another, Enter to open their page, plus and
        minus to zoom. The List view shows the same family as a list.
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
                partner={partnerOf(household().familyId)}
                scale={props.scale}
                seen={{
                  left: -props.view.x / props.view.k,
                  right: (props.size.width - props.view.x) / props.view.k,
                }}
              />
            )}
          </For>
          <For each={props.scene.lines}>{(line) => <Line line={line} />}</For>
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
                      <GhostCard
                        card={card()}
                        scale={props.scale}
                        href={`/family/person/${props.model.focusId}/add/${relative()}`}
                        onOpen={() => props.onAdd(relative())}
                      />
                    )}
                  </Show>
                }
              >
                {(person) => (
                  <PersonCard
                    card={card()}
                    person={person()}
                    scale={props.scale}
                    active={active() === card().id}
                    onOpen={() => props.onOpen(card().id)}
                    onExpand={() => {
                      const id = card().id
                      setChosen(id)
                      props.onExpand(id)
                    }}
                    onFocus={(el) => {
                      setChosen(card().id)
                      // Only the keyboard moves the chart; a tap must stay where it landed.
                      if (el.matches(':focus-visible')) show(card().id)
                    }}
                  />
                )}
              </Show>
            )}
          </For>
        </g>
      </svg>
    </div>
  )
}
