/**
 * The tree view (screens.md, 5): the family drawn around one person, a few generations up and
 * down. Tapping a card selects that person: buttons to add their relatives appear around it, and
 * their panel offers their page and their branch. The buttons below find, centre and zoom.
 */
import { useNavigate, useParams, useSearchParams } from '@solidjs/router'
import { indexTree, personDetails, type PersonId } from '@tawi/domain'
import { createEffect, createMemo, createSignal, For, onSettled, Show } from 'solid-js'
import { tieToMe } from '../../finder/client'
import { GUIDE, guideStep } from '../../chart/guide'
import { chartModel } from '../../chart/model'
import { DEFAULT_LIMIT } from '../../chart/neighbourhood'
import type { ChartModel, Scene } from '../../chart/types'
import { PHOTOS } from '../../config'
import { lifeYears } from '../../data/format'
import { nameOf, shortName } from '../../data/words'
import { hasPortraits, portraitOf } from '../../photos/portrait'
import { RowPhoto } from '../../photos/row-photo'
import { Screen } from '../../shell/screen'
import { ViewSwitch } from '../../shell/view-switch'
import { mayChange, updateDevice, type Family } from '../../state/family'
import { settings, type TextSize } from '../../state/settings'
import { timing } from '../../support/telemetry'
import { Button } from '../../ui/button'
import { ChoiceGroup } from '../../ui/choice-group'
import { Sheet, SheetClose } from '../../ui/dialog'
import { IconButton } from '../../ui/icon-button'
import { CentreIcon, MinusIcon, PlusIcon, SearchIcon } from '../../ui/icons'
import { List, ListRow } from '../../ui/list'
import { WithFamily } from '../guards'
import { startingPerson } from '../list'
import { PersonFinder } from '../person-picker'
import { familyMenu } from '../family-menu'
import { draft, type Adding } from './adding'
import { Canvas } from './canvas'
import { layout } from './layout-client'
import { AddPanel, CouplePanel, PersonPanel, type Couple } from './panel'
import type { Point } from './points'
import {
  fitZoom,
  houseView,
  openingView,
  placeView,
  reveal,
  surroundings,
  zoomAt,
  type Inset,
  type Size,
  type View,
} from './viewport'
import './tree.css'

const SCALE: Record<TextSize, number> = { base: 1, bigger: 1.2, biggest: 1.4 }
const GLIDE_MS = 260

type Depth = '1' | '2' | '3' | '4'
const [depth, setDepth] = createSignal<Depth>('2')

/** What was opened and where the chart stood, so that Back returns to the same sight. */
const memory = new Map<string, { expanded: PersonId[]; view?: View; selected?: PersonId }>()

/** A branch is two generations up and three down. */
const BRANCH = { up: 2, down: 3 }

type Chart = { model: ChartModel; standIn?: PersonId; open: PersonId[] }

const media = (query: string) => {
  const list = window.matchMedia(query)
  const [matches, setMatches] = createSignal(list.matches)
  onSettled(() => {
    const change = () => setMatches(list.matches)
    list.addEventListener('change', change)
    return () => list.removeEventListener('change', change)
  })
  return matches
}

const still = () =>
  settings().reducedMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches

const Tree = (props: { focusId: PersonId; branch: boolean; family: Family }) => {
  const navigate = useNavigate()
  const treeRequested = performance.now()
  let opened = false
  const place = `${props.focusId}${props.branch ? '?branch' : ''}`
  const saved = memory.get(place)
  /** A first family opens with its keeper's own card selected, ready to add their parents. */
  const guided =
    !saved &&
    !props.branch &&
    props.family.device.guide &&
    props.family.device.meId === props.focusId
  const [expanded, setExpanded] = createSignal<PersonId[]>(saved?.expanded ?? [])
  /** Where the person has put the chart. Until they move it, the opening view applies. */
  const [moved, setMoved] = createSignal<View | undefined>(saved?.view)
  const [size, setSize] = createSignal<Size | undefined>()
  const [drawn, setDrawn] = createSignal<(Chart & { scene: Scene }) | undefined>()
  const [selected, setSelected] = createSignal<PersonId | undefined>(
    guided ? props.focusId : saved?.selected,
  )
  /** The family of the marriage diamond that was tapped. */
  const [knot, setKnot] = createSignal<string | undefined>()
  /** A new object for each form, so that "Save and add another" starts an empty one. */
  const [adding, setAdding] = createSignal<Adding | undefined>()
  const [inset, setInset] = createSignal<Inset>({ right: 0, bottom: 0 })
  /** What the chart keeps in the clear while panels open, until a finger moves it. */
  const [follow, setFollow] = createSignal<'selected' | 'standIn' | undefined>(
    guided ? 'selected' : undefined,
  )
  const [hintHeight, setHintHeight] = createSignal(0)
  const [crowdedPoints, setCrowdedPoints] = createSignal<Point[]>([])
  /** What the panel and the hint over it cover. */
  const covered = (): Inset => ({ right: inset().right, bottom: inset().bottom + hintHeight() })
  const [announcement, setAnnouncement] = createSignal('')
  const desktop = media('(min-width: 900px)')
  const [finding, setFinding] = createSignal(false)
  const [choosingDepth, setChoosingDepth] = createSignal(false)
  const [keying, setKeying] = createSignal(false)

  const scale = () => SCALE[settings().textSize]
  /** Cards make room for photos only in a family that has some. */
  const photos = createMemo(() => PHOTOS && hasPortraits(props.family.state))
  /** Wide windows keep generation labels in a margin; narrow ones write them over the row. */
  const wide = createMemo(() => (size()?.width ?? window.innerWidth) >= 720)
  const meId = () => props.family.device.meId
  const home = () => startingPerson(props.family)

  const mayAdd = createMemo(mayChange)
  const person = () => {
    const id = selected()
    return id && props.family.index.person(id) ? id : undefined
  }

  /** Undo can take away the person whose relative is being added: then there is no form. */
  const current = createMemo(() => {
    const next = adding()
    return next && props.family.index.person(next.id) ? next : undefined
  })
  const ahead = createMemo(() => {
    const next = current()
    return next && draft(props.family, next)
  })
  const model = createMemo((): Chart => {
    const next = ahead()
    const state = next?.state ?? props.family.state
    const index = next ? indexTree(next.state) : props.family.index
    const around = (open: PersonId[]) =>
      chartModel(state, index, {
        focusId: props.focusId,
        meId: meId(),
        ...(props.branch ? BRANCH : { up: Number(depth()), down: Number(depth()) }),
        branch: props.branch,
        expanded: [...expanded(), ...open],
      })
    const chart = around([])
    if (!next) return { model: chart, open: [] }
    return chart.people.some((p) => p.id === next.id)
      ? { model: chart, standIn: next.id, open: [] }
      : { model: around(next.open), standIn: next.id, open: next.open }
  })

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
  /**
   * The card to focus once the chart is next drawn: the new person's, or the one a cancelled form
   * was about. Focusing sooner is lost when the redraw reorders the cards.
   */
  let landing: PersonId | undefined
  const cardOf = (scene: Scene, id: string) => scene.cards.find((card) => card.id === id)
  const focusOn = (selector: string) =>
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true }),
    )
  const focusCard = (id: string) => focusOn(`.chart-card[data-person="${id}"]`)

  createEffect(
    () => ({ chart: model(), scale: scale(), wide: wide(), photos: photos() }),
    ({ chart, scale, wide, photos }) => {
      let stale = false
      void layout(chart.model, { scale, wide, photos }).then(({ scene, ms }) => {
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
        setDrawn({ ...chart, scene })
        if (landing && cardOf(scene, landing)) {
          focusCard(landing)
          landing = undefined
        }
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

  createEffect(
    () => ({ follow: follow(), chart: drawn(), inset: covered(), size: size(), id: person() }),
    ({ follow, chart, inset, size, id }) => {
      const now = view()
      if (!follow || !chart || !size || !now) return
      const room = { width: size.width - inset.right, height: size.height - inset.bottom }
      if (follow === 'standIn') {
        const spot = chart.standIn && cardOf(chart.scene, chart.standIn)
        const from = cardOf(chart.scene, anchor)
        if (spot && from) glide(placeView(now, spot, from, room))
        return
      }
      const card = id && cardOf(chart.scene, id)
      if (!card) return
      // Room for the add buttons around the card.
      const x = (mayAdd() ? (desktop() ? 140 : 96) : 8) / now.k
      const y = (mayAdd() ? 72 : 8) / now.k
      const around = {
        x: card.x - x,
        y: card.y - y,
        width: card.width + 2 * x,
        height: card.height + 2 * y,
      }
      glide(reveal(now, around, room, 0))
    },
  )

  /** Holds the chart where it is, closer when it is too far out to work on `id`. */
  const hold = (id: string) => {
    const from = view()
    const chart = drawn()
    const card = chart && cardOf(chart.scene, id)
    if (!from) return
    if (!card || from.k >= 0.8) {
      setMoved(from)
      return
    }
    setMoved({
      k: 1,
      x: from.x + (card.x + card.width / 2) * (from.k - 1),
      y: from.y + (card.y + card.height / 2) * (from.k - 1),
    })
  }

  const letGo = () => {
    setSelected(undefined)
    setKnot(undefined)
    setFollow(undefined)
    setAnnouncement('')
  }

  /** A tap on a card selects it, a second tap or one on the background lets go. */
  const select = (id: string | undefined) => {
    if (current()) return
    if (id === undefined || id === selected()) return letGo()
    anchor = id
    hold(id)
    setKnot(undefined)
    setSelected(id as PersonId)
    setFollow('selected')
    setAnnouncement(`${nameOf(props.family.state, id as PersonId)} selected.`)
  }

  const chooseKnot = (familyId: string) => {
    if (current()) return
    const same = knot() === familyId
    letGo()
    if (same) return
    setKnot(familyId)
    const names = drawn()
      ?.model.families.find((f) => f.id === familyId)
      ?.parents.map((id) => shortName(props.family.state, id as PersonId))
    setAnnouncement(`${names?.join(' and ')} selected.`)
  }
  const couple = (): Couple | undefined => {
    const family = drawn()?.model.families.find((f) => f.id === knot())
    const [a, b] = (family?.parents ?? []) as PersonId[]
    if (!family || !a || !b) return undefined
    return { a, b, married: family.married, children: family.children.length }
  }

  const startAdding = (next: Adding) => {
    if (!mayAdd()) return
    anchor = next.id
    hold(next.id)
    setKnot(undefined)
    setSelected(next.id)
    setAdding({ ...next })
    setFollow('standIn')
    setAnnouncement('')
  }

  const cancelAdding = () => {
    landing = current()?.id
    setAdding(undefined)
    setFollow('selected')
  }

  const added = (id: PersonId, another: boolean, otherParent?: PersonId) => {
    const from = current()
    if (!from) return
    // Keep the new person in sight when the chart would not have reached them.
    const open = drawn()?.open ?? []
    if (open.length > 0) setExpanded((all) => [...all, ...open])
    if (another) {
      setAdding({ ...from, ...(otherParent ? { chosen: otherParent } : {}) })
      return
    }
    landing = id
    setAdding(undefined)
    setSelected(id)
    setFollow('selected')
  }

  const escape = () => {
    if (current()) return cancelAdding()
    const from = selected()
    const diamond = knot()
    letGo()
    if (from) focusCard(from)
    else if (diamond) focusOn(`[data-knot="${diamond}"]`)
  }

  const showEveryone = () =>
    navigate(props.focusId === home() ? '/family/tree' : `/family/tree/${props.focusId}`)
  const focusBranch = () => {
    const id = person()!
    if (props.branch && id === props.focusId) showEveryone()
    else navigate(`/family/tree/${id}?branch=1`)
  }

  const zoom = (factor: number) => {
    const chart = drawn()
    const window = size()
    if (!chart || !window) return
    setFollow(undefined)
    move((now) => zoomAt(now, factor, window.width / 2, window.height / 2, chart.scene, window))
  }

  const backToMe = () => {
    if (props.focusId !== home() || props.branch) {
      memory.delete(home())
      navigate('/family/tree')
      return
    }
    if (!current()) letGo()
    backToFocus()
  }

  /** A person was chosen in Find: open their chart fresh, or glide to them if already there. */
  const found = (event: MouseEvent) => {
    const link = (event.target as Element).closest('a')
    if (!link) return
    setFinding(false)
    memory.clear()
    if (link.pathname.endsWith(props.focusId) && !props.branch) backToFocus()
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
    setFollow(undefined)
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
    setFollow(undefined)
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
    memory.set(place, { expanded: expanded(), view: moved(), selected: selected() })
  })

  const around = () => {
    const tie = tieToMe(props.family, props.focusId)
    return [`Around ${nameOf(props.family.state, props.focusId)}`, tie].filter(Boolean).join(' · ')
  }
  const hint = () => {
    const me = meId()
    if (!props.family.device.guide || !me || current() || !mayAdd()) return undefined
    if (!props.family.index.person(me)) return undefined
    const step = guideStep(props.family.state, props.family.index, me)
    return step && GUIDE[step]
  }
  const measureHint = (element: HTMLElement) => {
    const observer = new ResizeObserver(() => setHintHeight(element.offsetHeight))
    observer.observe(element)
  }
  createEffect(
    () => hint() === undefined,
    (gone) => {
      if (gone) setHintHeight(0)
    },
  )

  const generations = () => (depth() === '1' ? '1 generation' : `${depth()} generations`)
  /** A phone gives the whole screen to the form and the place the new person will take. */
  const crowded = () => current() !== undefined && !desktop()

  return (
    <Screen
      fill
      title={props.family.state.meta.title}
      parent="/"
      root={props.focusId === home() && !props.branch}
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
        ...(mayAdd() ? [{ label: 'Add someone', href: '/family/add' }] : []),
        { label: 'Show the whole tree', onSelect: showAll },
        ...(props.branch
          ? []
          : [{ label: 'Generations shown', onSelect: () => setChoosingDepth(true) }]),
        { label: 'What the lines mean', onSelect: () => setKeying(true) },
        ...familyMenu(),
      ]}
      actions={
        <div class="tree-tools" hidden={crowded()}>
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
      <Show when={houses().length > 1 && !wide() && !crowded()}>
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
        <Show when={props.branch}>
          <div class="tree-branch">
            <p>Showing {shortName(props.family.state, props.focusId)}’s branch</p>
            <Button variant="quiet" onClick={showEveryone}>
              Show everyone
            </Button>
          </div>
        </Show>
        <Canvas
          model={drawn()?.model ?? model().model}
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
          inset={covered()}
          selected={person()}
          knot={knot()}
          standIn={drawn()?.standIn}
          narrow={!desktop()}
          mayAdd={mayAdd()}
          adding={current() !== undefined}
          onCrowded={setCrowdedPoints}
          scale={scale()}
          photoOf={(id) =>
            PHOTOS ? portraitOf(props.family.state, id as PersonId)?.thumbnail : undefined
          }
          view={view() ?? { x: 0, y: 0, k: 1 }}
          size={size() ?? { width: 0, height: 0 }}
          onSize={setSize}
          onView={(change) => {
            cancelAnimationFrame(frame)
            setFollow(undefined)
            move(change)
          }}
          onSelect={select}
          onKnot={chooseKnot}
          onAdd={startAdding}
          onEscape={escape}
          onExpand={(id) => {
            anchor = id
            setExpanded((all) => [...all, id as PersonId])
          }}
          onHome={backToMe}
        />
        <Show
          when={current()}
          keyed
          fallback={
            <Show
              when={person()}
              fallback={
                <Show when={couple()}>
                  {(pair) => (
                    <CouplePanel
                      family={props.family}
                      couple={pair()}
                      wide={desktop()}
                      mayAdd={mayAdd()}
                      crowded={crowdedPoints()}
                      onInset={setInset}
                      onClose={escape}
                      onAdd={startAdding}
                    />
                  )}
                </Show>
              }
            >
              {(id) => (
                <PersonPanel
                  family={props.family}
                  id={id()}
                  wide={desktop()}
                  mayAdd={mayAdd()}
                  crowded={crowdedPoints()}
                  focused={props.branch && id() === props.focusId}
                  onFocus={focusBranch}
                  hinted={hint() !== undefined}
                  onInset={setInset}
                  onClose={escape}
                  onAdd={startAdding}
                />
              )}
            </Show>
          }
        >
          {(next) => (
            <AddPanel
              family={props.family}
              adding={next}
              wide={desktop()}
              onInset={setInset}
              onCancel={cancelAdding}
              onAdded={added}
            />
          )}
        </Show>
        <Show when={hint()}>
          <div
            class="tree-guide"
            style={{ bottom: `${inset().bottom}px`, right: `${inset().right}px` }}
            ref={measureHint}
          >
            <p role="status">{hint()}</p>
            <Button variant="quiet" onClick={() => updateDevice({ guide: false })}>
              Not now
            </Button>
          </div>
        </Show>
        <p class="visually-hidden" role="status">
          {announcement()}
        </p>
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
                        trailing={<RowPhoto state={props.family.state} id={id} />}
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
          <li>
            <span class="tree-key-knot" /> married: tap it to add their child
          </li>
          <li>
            <span class="tree-key-knot tree-key-knot-loose" /> a couple with no marriage recorded
          </li>
        </ul>
        <Show when={drawn()?.model.families.some((family) => family.guessed)}>
          <p>
            Birth order not known: brothers and sisters with no birth date are shown in the order
            they were added.
          </p>
        </Show>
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
  const [query] = useSearchParams()

  return (
    <WithFamily>
      {(family) => {
        const id = () => {
          const asked = params.personId as PersonId | undefined
          return asked && family().index.person(asked) ? asked : startingPerson(family())
        }
        const shown = () => `${id()}${query['branch'] === undefined ? '' : '?branch'}`
        return (
          <Show when={shown()} keyed>
            {(key) => {
              const [focus, branch] = key.split('?')
              return (
                <Tree focusId={focus as PersonId} branch={branch !== undefined} family={family()} />
              )
            }}
          </Show>
        )
      }}
    </WithFamily>
  )
}
