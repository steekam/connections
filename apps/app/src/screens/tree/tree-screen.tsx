/**
 * The tree view (screens.md, 5): the family drawn around one person, a few generations up and
 * down. Tapping a card opens that person; the buttons below find, centre and zoom.
 */
import { useNavigate, useParams } from '@solidjs/router'
import { personDetails, type PersonId } from '@tawi/domain'
import { createEffect, createMemo, createSignal, For, onSettled, Show } from 'solid-js'
import { tieToMe } from '../../finder/client'
import { chartModel } from '../../chart/model'
import { DEFAULT_LIMIT } from '../../chart/neighbourhood'
import type { ChartModel, Scene } from '../../chart/types'
import { lifeYears } from '../../data/format'
import { nameOf } from '../../data/words'
import { Screen } from '../../shell/screen'
import { ViewSwitch } from '../../shell/view-switch'
import type { Family } from '../../state/family'
import { settings, type TextSize } from '../../state/settings'
import { timing } from '../../support/telemetry'
import { ChoiceGroup } from '../../ui/choice-group'
import { Sheet, SheetClose } from '../../ui/dialog'
import { IconButton } from '../../ui/icon-button'
import { CentreIcon, MinusIcon, PlusIcon, SearchIcon } from '../../ui/icons'
import { List, ListRow } from '../../ui/list'
import { WithFamily } from '../guards'
import { startingPerson } from '../list'
import { PersonFinder } from '../person-picker'
import { familyMenu } from '../family-menu'
import { Canvas } from './canvas'
import { layout } from './layout-client'
import {
  fitZoom,
  houseView,
  openingView,
  surroundings,
  zoomAt,
  type Size,
  type View,
} from './viewport'
import './tree.css'

const SCALE: Record<TextSize, number> = { base: 1, bigger: 1.2, biggest: 1.4 }
const GLIDE_MS = 260

type Depth = '1' | '2' | '3' | '4'
const [depth, setDepth] = createSignal<Depth>('2')

/** What was opened and where the chart stood, so that Back returns to the same sight. */
const memory = new Map<string, { expanded: PersonId[]; view?: View }>()

const still = () =>
  settings().reducedMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches

const Tree = (props: { focusId: PersonId; family: Family }) => {
  const navigate = useNavigate()
  const treeRequested = performance.now()
  let opened = false
  const saved = memory.get(props.focusId)
  const [expanded, setExpanded] = createSignal<PersonId[]>(saved?.expanded ?? [])
  /** Where the person has put the chart. Until they move it, the opening view applies. */
  const [moved, setMoved] = createSignal<View | undefined>(saved?.view)
  const [size, setSize] = createSignal<Size | undefined>()
  const [drawn, setDrawn] = createSignal<{ model: ChartModel; scene: Scene } | undefined>()
  const [finding, setFinding] = createSignal(false)
  const [choosingDepth, setChoosingDepth] = createSignal(false)
  const [keying, setKeying] = createSignal(false)

  const scale = () => SCALE[settings().textSize]
  /** Wide windows keep generation labels in a margin; narrow ones write them over the row. */
  const wide = createMemo(() => (size()?.width ?? window.innerWidth) >= 720)
  const meId = () => props.family.device.meId
  const home = () => startingPerson(props.family)

  const model = createMemo(() =>
    chartModel(props.family.state, props.family.index, {
      focusId: props.focusId,
      meId: meId(),
      up: Number(depth()),
      down: Number(depth()),
      expanded: expanded(),
    }),
  )

  const opening = ({ scene, model }: { scene: Scene; model: ChartModel }, window: Size) =>
    openingView(scene, window, surroundings(scene, model, props.focusId))
  const base = createMemo(() => {
    const chart = drawn()
    const window = size()
    return chart && window ? opening(chart, window) : undefined
  })
  const view = () => moved() ?? base()
  const move = (change: (from: View) => View) =>
    setMoved((last) => {
      const from = last ?? base()
      return from && change(from)
    })

  /** The card that must not move when the chart is drawn again. */
  let anchor: string = props.focusId
  const cardOf = (scene: Scene, id: string) => scene.cards.find((card) => card.id === id)

  createEffect(
    () => ({ model: model(), scale: scale(), wide: wide() }),
    ({ model, scale, wide }) => {
      let stale = false
      void layout(model, { scale, wide }).then(({ scene, ms }) => {
        if (stale) return
        const shown = drawn()?.scene
        const before = shown && cardOf(shown, anchor)
        const after = cardOf(scene, anchor)
        const now = view()
        if (before && after && now) {
          setMoved({
            ...now,
            x: now.x + (before.x - after.x) * now.k,
            y: now.y + (before.y - after.y) * now.k,
          })
        }
        // Read by the tests and the performance report.
        document.documentElement.dataset['chartMs'] = ms.toFixed(1)
        setDrawn({ model, scene })
        if (!opened) {
          opened = true
          timing('open_tree', performance.now() - treeRequested)
        }
      })
      return () => {
        stale = true
      }
    },
  )

  let frame = 0
  const glide = (to: View) => {
    cancelAnimationFrame(frame)
    const from = view()
    if (!from || still()) {
      setMoved(to)
      return
    }
    const started = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - started) / GLIDE_MS)
      const eased = 1 - (1 - t) ** 4
      const between = (a: number, b: number) => a + (b - a) * eased
      setMoved({ x: between(from.x, to.x), y: between(from.y, to.y), k: between(from.k, to.k) })
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
  }

  const zoom = (factor: number) => {
    const chart = drawn()
    const window = size()
    if (!chart || !window) return
    move((now) => zoomAt(now, factor, window.width / 2, window.height / 2, chart.scene, window))
  }

  const backToMe = () => {
    if (props.focusId !== home()) {
      memory.delete(home())
      navigate('/family/tree')
      return
    }
    backToFocus()
  }

  /** A person was chosen in Find: open their chart fresh, or glide to them if already there. */
  const found = (event: MouseEvent) => {
    const link = (event.target as Element).closest('a')
    if (!link) return
    setFinding(false)
    memory.clear()
    if (link.pathname.endsWith(props.focusId)) backToFocus()
  }

  const backToFocus = () => {
    const chart = drawn()
    const window = size()
    if (chart && window) glide(opening(chart, window))
  }

  /** The whole chart in the window, small enough to see the shape; Bigger zooms back in. */
  const showAll = () => {
    const chart = drawn()
    const window = size()
    if (!chart || !window) return
    const k = Math.min(1, fitZoom(chart.scene, window))
    glide({
      k,
      x: (window.width - chart.scene.width * k) / 2,
      y: (window.height - chart.scene.height * k) / 2,
    })
  }

  /** Brings one household, or all of the family, into the window. */
  const jump = (familyId?: string) => {
    const chart = drawn()
    const window = size()
    if (!chart || !window) return
    const house = chart.scene.households.find((h) => h.familyId === familyId)
    if (house) glide(houseView(house, window))
    else showAll()
  }
  const houses = () => drawn()?.scene.households ?? []
  /** The household in the middle of the window, or none while the whole family is in sight. */
  const inSight = (): string | undefined => {
    const now = view()
    const window = size()
    const chart = drawn()
    if (!now || !window || !chart) return undefined
    if (now.k <= Math.min(1, fitZoom(chart.scene, window)) * 1.05) return ''
    const middle = (window.width / 2 - now.x) / now.k
    return chart.scene.households.find((h) => h.x <= middle && middle <= h.x + h.width)?.familyId
  }

  onSettled(() => () => {
    cancelAnimationFrame(frame)
    memory.set(props.focusId, { expanded: expanded(), view: moved() })
  })

  const around = () => {
    const tie = tieToMe(props.family, props.focusId)
    return [`Around ${nameOf(props.family.state, props.focusId)}`, tie].filter(Boolean).join(' · ')
  }
  const generations = () => (depth() === '1' ? '1 generation' : `${depth()} generations`)

  return (
    <Screen
      fill
      title={props.family.state.meta.title}
      parent="/"
      root={props.focusId === home()}
      tab="family"
      summary={
        <>
          <ViewSwitch view="tree" personId={props.focusId === home() ? undefined : props.focusId} />
          <Show when={props.focusId !== meId()}>
            <p class="summary">{around()}</p>
          </Show>
        </>
      }
      menu={[
        { label: 'Add someone', href: '/family/add' },
        { label: 'Show the whole tree', onSelect: showAll },
        { label: 'Generations shown', onSelect: () => setChoosingDepth(true) },
        { label: 'What the lines mean', onSelect: () => setKeying(true) },
        ...familyMenu,
      ]}
      actions={
        <div class="tree-tools">
          <IconButton
            label="Find a person"
            title="Find a person"
            caption="Find"
            icon={<SearchIcon />}
            onClick={() => setFinding(true)}
          />
          <IconButton
            label={meId() ? 'Back to me' : 'Back to start'}
            title={meId() ? 'Back to me' : 'Back to start'}
            caption={meId() ? 'My place' : 'Start'}
            icon={<CentreIcon />}
            onClick={backToMe}
          />
          <IconButton
            label="Zoom out"
            title="Zoom out"
            caption="Zoom out"
            icon={<MinusIcon />}
            onClick={() => zoom(0.8)}
          />
          <IconButton
            label="Zoom in"
            title="Zoom in"
            caption="Zoom in"
            icon={<PlusIcon />}
            onClick={() => zoom(1.25)}
          />
        </div>
      }
    >
      <Show when={houses().length > 1 && !wide()}>
        <div class="tree-houses" role="group" aria-label="Jump to a house">
          <For each={houses()} keyed={(h) => h.familyId}>
            {(house) => (
              <button
                type="button"
                class="tree-chip"
                aria-pressed={inSight() === house().familyId ? 'true' : 'false'}
                onClick={() => jump(house().familyId)}
              >
                {house().label}
              </button>
            )}
          </For>
          <button
            type="button"
            class="tree-chip"
            aria-pressed={inSight() === '' ? 'true' : 'false'}
            onClick={() => jump()}
          >
            Whole family
          </button>
          <button
            type="button"
            class="tree-chip tree-chip-help"
            aria-label="What the lines mean"
            onClick={() => setKeying(true)}
          >
            ?
          </button>
        </div>
      </Show>
      <div class="tree-stage">
        <Show when={!drawn()}>
          <p class="tree-waiting">Drawing your family…</p>
        </Show>
        <Canvas
          model={drawn()?.model ?? model()}
          scene={
            drawn()?.scene ?? {
              width: 1,
              height: 1,
              cards: [],
              households: [],
              lines: [],
              labels: [],
              knots: [],
            }
          }
          scale={scale()}
          view={view() ?? { x: 0, y: 0, k: 1 }}
          size={size() ?? { width: 0, height: 0 }}
          onSize={setSize}
          onView={(change) => {
            cancelAnimationFrame(frame)
            move(change)
          }}
          onOpen={(id) => navigate(`/family/person/${id}`)}
          onAdd={(relative) => navigate(`/family/person/${props.focusId}/add/${relative}`)}
          onExpand={(id) => {
            anchor = id
            setExpanded((all) => [...all, id as PersonId])
          }}
          onHome={backToMe}
        />
      </div>
      <Show when={drawn()?.model.capped}>
        <p class="note tree-note">
          Showing the closest {DEFAULT_LIMIT} relatives. Find a person to see around them.
        </p>
      </Show>

      <Sheet open={finding()} onOpenChange={setFinding} title="Find a person in the tree">
        <Show when={finding()}>
          <PersonFinder family={props.family}>
            {(ids) => (
              // The rows are links; the click is only watched, to close the sheet.
              <div onClick={found}>
                <List>
                  <For each={ids}>
                    {(id) => (
                      <ListRow
                        href={`/family/tree/${id}`}
                        title={nameOf(props.family.state, id)}
                        detail={lifeYears(personDetails(props.family.state, id)) || undefined}
                      />
                    )}
                  </For>
                </List>
              </div>
            )}
          </PersonFinder>
        </Show>
      </Sheet>
      <Sheet open={keying()} onOpenChange={setKeying} title="What the lines mean">
        <ul class="tree-key" aria-label="Line key">
          <li>
            <span class="tree-key-line" /> born to
          </li>
          <li>
            <span class="tree-key-line tree-key-dashed" /> adopted, step or foster
          </li>
          <li>
            <span class="tree-key-line tree-key-dotted" /> not sure who the parent is
          </li>
          <li>
            <span class="tree-key-line tree-key-unmarried" /> no marriage recorded
          </li>
        </ul>
        <SheetClose>Close</SheetClose>
      </Sheet>
      <Sheet open={choosingDepth()} onOpenChange={setChoosingDepth} title="Generations shown">
        <ChoiceGroup
          legend="How far up and down?"
          choices={[
            { value: '1', label: '1 generation', detail: 'Parents and children' },
            { value: '2', label: '2 generations', detail: 'Up to grandparents and grandchildren' },
            { value: '3', label: '3 generations' },
            { value: '4', label: '4 generations' },
          ]}
          value={depth()}
          onValueChange={setDepth}
        />
        <SheetClose>Show {generations()}</SheetClose>
      </Sheet>
    </Screen>
  )
}

export default function TreeScreen() {
  const params = useParams()

  return (
    <WithFamily>
      {(family) => {
        const id = () => {
          const asked = params.personId as PersonId | undefined
          return asked && family().index.person(asked) ? asked : startingPerson(family())
        }
        return (
          <Show when={id()} keyed>
            {(focus) => <Tree focusId={focus} family={family()} />}
          </Show>
        )
      }}
    </WithFamily>
  )
}
