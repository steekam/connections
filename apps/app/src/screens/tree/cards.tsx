/** The SVG pieces of the chart. Each root is an SVG-only tag, so Solid builds it as SVG. */
import { createMemo, For, Show } from 'solid-js'
import type {
  Box,
  ChartPerson,
  SceneCard,
  SceneHousehold,
  SceneKnot,
  SceneLabel,
  SceneLine,
} from '../../chart/types'
import type { PhotoFile } from '../../photos/load'
import { useThumbnail } from '../../photos/thumbnails'
import { settings } from '../../state/settings'

const pen = document.createElement('canvas').getContext('2d')!

/** Cuts a line of card text to the width it has. The full name is always in the label. */
const fit = (text: string, width: number, weight: number, size: number): string => {
  pen.font = `${weight} ${size}px ${getComputedStyle(document.body).fontFamily}`
  if (pen.measureText(text).width <= width) return text
  let cut = text
  while (cut.length > 1 && pen.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

/** Breaks text into at most `rows` lines, at spaces where it can; only the last may be cut. */
const wrap = (text: string, width: number, weight: number, size: number, rows: number) => {
  pen.font = `${weight} ${size}px ${getComputedStyle(document.body).fontFamily}`
  const over = (part: string) => pen.measureText(part).width > width
  const lines: string[] = []
  let rest = text
  while (lines.length < rows - 1 && over(rest)) {
    let end = rest.length - 1
    while (end > 1 && over(rest.slice(0, end))) end -= 1
    const space = rest.lastIndexOf(' ', end)
    const at = space > 0 ? space : end
    lines.push(rest.slice(0, at))
    rest = rest.slice(at).trimStart()
  }
  return rest ? [...lines, fit(rest, width, weight, size)] : lines
}

/** The house label's words, the mother's name cut to stay inside the house, and their width. */
const houseWords = ({ label, mother, width }: SceneHousehold, scale: number) => {
  const size = 16 * scale
  pen.font = `600 ${size}px ${getComputedStyle(document.body).fontFamily}`
  // With the 0.06em between the label's letters.
  const title = pen.measureText(label.toUpperCase()).width + label.length * size * 0.06
  if (!mother) return { mother: '', width: title }
  const cut = fit(mother, width - 20 - title - 10 * scale, 400, size)
  return { mother: cut, width: title + 10 * scale + pen.measureText(cut).width }
}

/**
 * Where the house label is written. It starts at the left of the household. In a household wider
 * than the screen it slides along to stay in view, so it always says whose it is.
 */
const labelX = ({ x, width }: SceneHousehold, scale: number, left: number) =>
  Math.max(x + 10, Math.min(left + 12, x + width - 230 * scale))

export const houseLabelBox = (house: SceneHousehold, scale: number, left: number): Box => ({
  x: labelX(house, scale, left),
  y: house.y + house.band * 0.55 - 8 * scale,
  width: houseWords(house, scale).width,
  height: 16 * scale,
})

export const Household = (props: {
  household: SceneHousehold
  scale: number
  /** The part of the chart on screen, left and right. */
  seen: { left: number; right: number }
}) => {
  const h = () => props.household
  return (
    <g aria-hidden="true">
      <rect class="chart-household" x={h().x} y={h().y} width={h().width} height={h().height} />
      <path class="chart-rule" d={`M ${h().x} ${h().y + h().band} H ${h().x + h().width}`} />
      <text
        class="chart-house"
        x={labelX(h(), props.scale, props.seen.left)}
        y={h().y + h().band * 0.55}
        font-size={`${16 * props.scale}px`}
      >
        <tspan class="chart-house-label">{h().label.toUpperCase()}</tspan>
        <Show when={h().mother}>
          <tspan class="chart-house-mother" dx={`${10 * props.scale}px`}>
            {houseWords(h(), props.scale).mother}
          </tspan>
        </Show>
      </text>
    </g>
  )
}

/** The room a generation's name takes on the chart. */
export const noteBox = ({ x, y, lines, anchor }: SceneLabel, scale: number): Box => {
  const size = 16 * scale
  pen.font = `400 ${size}px ${getComputedStyle(document.body).fontFamily}`
  // With the 0.02em between letters.
  const width = Math.max(
    ...lines.map((text) => pen.measureText(text).width + text.length * size * 0.02),
  )
  return {
    x: anchor === 'middle' ? x - width / 2 : x,
    y: y - size * 0.8,
    width,
    height: size * lines.length,
  }
}

/** Small words on the chart: the name of a generation. */
export const Note = (props: { label: SceneLabel; scale: number; hidden: boolean }) => (
  <text
    class="chart-gen"
    visibility={props.hidden ? 'hidden' : undefined}
    x={props.label.x}
    y={props.label.y}
    font-size={`${16 * props.scale}px`}
    text-anchor={props.label.anchor}
    aria-hidden="true"
  >
    <For each={props.label.lines}>
      {(text, at) => (
        <tspan x={props.label.x} dy={at() === 0 ? 0 : `${16 * props.scale}px`}>
          {text}
        </tspan>
      )}
    </For>
  </text>
)

export const Line = (props: { line: SceneLine; lit?: boolean }) => (
  <g
    class={{ 'chart-lit': props.lit === true, 'chart-dim': props.lit === false }}
    aria-hidden="true"
  >
    <Show
      when={props.line.kind === 'partner'}
      fallback={<path class={`chart-line chart-line-${props.line.tie}`} d={props.line.d} />}
    >
      <path class={`chart-partner chart-partner-${props.line.tie}`} d={props.line.d} />
      <path class={`chart-partner-core chart-partner-${props.line.tie}`} d={props.line.d} />
    </Show>
  </g>
)

/** The diamond on a couple's line: filled when married, hollow when no marriage is recorded. */
export const Knot = (props: { knot: SceneKnot; active: boolean }) => (
  <path
    class={[
      'chart-knot',
      { 'chart-knot-loose': !props.knot.married, 'chart-knot-active': props.active },
    ]}
    d={`M ${props.knot.x} ${props.knot.y - 8} l 6 8 l -6 8 l -6 -8 z`}
    aria-hidden="true"
  />
)

export type PersonCardProps = {
  card: SceneCard
  person: ChartPerson
  scale: number
  photo?: PhotoFile | undefined
  /** True when the card is in the window, so its photo is worth fetching. */
  onScreen: boolean
  /** The one card Tab reaches; the arrow keys move from it. */
  active: boolean
  selected: boolean
  /** False for someone who is not a close relative of the selected person: drawn quietly. */
  near?: boolean
  onSelect: () => void
  onFocus: (element: SVGElement) => void
  onExpand: () => void
}

export const PersonCard = (props: PersonCardProps) => {
  const s = () => props.scale
  const room = () => props.card.width - 24 * s()
  const photo = useThumbnail(
    () => props.photo,
    () => props.onScreen,
  )
  const lines = createMemo(() => {
    const scale = props.scale
    // A photo takes the right of the card.
    const width = props.card.width - (props.photo ? 80 : 24) * scale
    const { given, rest, me } = props.person
    // The names are 18px and the dates 16px; Simple mode keeps 20px and 18px.
    const [nameSize, otherSize] = settings().simpleMode ? [20, 18] : [18, 16]
    // "about" is shortened only when the years would not otherwise fit.
    pen.font = `400 ${otherSize * scale}px ${getComputedStyle(document.body).fontFamily}`
    const years =
      pen.measureText(props.person.years).width > width
        ? props.person.years.replaceAll('about ', 'c. ')
        : props.person.years
    const names = wrap(given, width, 600, nameSize * scale, 2)
    const extra = [me ? 'You' : '', rest].filter(Boolean).join(' · ')
    return [
      ...names.map((text) => ({ text, kind: 'name', size: nameSize })),
      ...wrap(extra, width, 400, otherSize * scale, 3 - names.length).map((text) => ({
        text,
        kind: 'rest',
        size: otherSize,
      })),
      { text: fit(years, width, 400, otherSize * scale), kind: 'years', size: otherSize },
    ].filter((line) => line.text)
  })
  /** The text sits in the middle of the card, whatever the number of lines. */
  const baseline = (at: number) => {
    const row = lines().length > 3 ? 22 : 25
    return ((98 - lines().length * row) / 2 + row * 0.76 + at * row) * s()
  }

  return (
    <g
      class={{
        'chart-near': props.near === true,
        'chart-far': props.near === false,
      }}
    >
      <g
        class="chart-card"
        role="button"
        data-person={props.card.id}
        data-me={props.person.me ? '' : undefined}
        data-focus={props.person.focus ? '' : undefined}
        data-head={props.card.head ? '' : undefined}
        data-dead={props.person.deceased ? '' : undefined}
        tabindex={props.active ? 0 : -1}
        aria-label={props.person.spoken}
        aria-pressed={props.selected ? 'true' : 'false'}
        onClick={() => props.onSelect()}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          props.onSelect()
        }}
        onFocus={(event: FocusEvent) => props.onFocus(event.currentTarget as SVGElement)}
      >
        <Show when={props.selected}>
          <rect
            class="chart-ring"
            x={props.card.x - 4}
            y={props.card.y - 4}
            width={props.card.width + 8}
            height={props.card.height + 8}
            rx="6"
          />
        </Show>
        <rect
          class="chart-card-box"
          x={props.card.x}
          y={props.card.y}
          width={props.card.width}
          height={props.card.height}
          rx="4"
        />
        <For each={lines()}>
          {(line, at) => (
            <text
              class={`chart-${line.kind}`}
              x={props.card.x + 12 * s()}
              y={props.card.y + baseline(at())}
              font-size={`${line.size * s()}px`}
            >
              {line.text}
            </text>
          )}
        </For>
        <Show when={photo()}>
          {(url) => (
            <image
              class="chart-photo"
              href={url()}
              x={props.card.x + props.card.width - 56 * s()}
              y={props.card.y + 25 * s()}
              width={48 * s()}
              height={48 * s()}
              aria-hidden="true"
            />
          )}
        </Show>
        <Show when={props.person.tag}>
          {(tag) => (
            <>
              <rect
                class="chart-tag-box"
                x={props.card.x + 8}
                y={props.card.y + 98 * s() - 4}
                width={props.card.width - 16}
                height={26 * s()}
                rx="2"
              />
              <text
                class="chart-tag"
                x={props.card.x + props.card.width / 2}
                y={props.card.y + 98 * s() - 4 + 19 * s()}
                font-size={`${17 * s()}px`}
              >
                {fit(tag(), room(), 600, 17 * s())}
              </text>
            </>
          )}
        </Show>
      </g>
      <Show when={props.card.moreBox}>
        {(box) => (
          <g
            class="chart-more"
            role="button"
            tabindex={props.active ? 0 : -1}
            aria-label={`Show ${props.person.more} of ${props.person.given}`}
            onClick={() => props.onExpand()}
            onKeyDown={(event: KeyboardEvent) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              props.onExpand()
            }}
          >
            <rect x={box().x} y={box().y} width={box().width} height={box().height} rx="4" />
            <text
              x={box().x + box().width / 2}
              y={box().y + box().height / 2}
              font-size={`${18 * s()}px`}
            >
              + {props.person.more}
            </text>
          </g>
        )}
      </Show>
    </g>
  )
}

/** Where someone not yet saved will stand. */
export const NewCard = (props: { card: SceneCard; label: string; scale: number }) => {
  const lines = () =>
    wrap(props.label, props.card.width - 24 * props.scale, 600, 18 * props.scale, 2)
  return (
    <g class="chart-new" data-new="" aria-hidden="true">
      <rect
        x={props.card.x}
        y={props.card.y}
        width={props.card.width}
        height={props.card.height}
        rx="4"
      />
      <For each={lines()}>
        {(text, at) => (
          <text
            x={props.card.x + props.card.width / 2}
            y={
              props.card.y +
              props.card.height / 2 +
              (at() - (lines().length - 1) / 2) * 24 * props.scale
            }
            font-size={`${18 * props.scale}px`}
          >
            {text}
          </text>
        )}
      </For>
    </g>
  )
}

/** The head of a household whose other parent is not recorded. */
export const UnknownCard = (props: { card: SceneCard; scale: number }) => (
  <g class="chart-unknown">
    <rect
      x={props.card.x}
      y={props.card.y}
      width={props.card.width}
      height={props.card.height}
      rx="2"
    />
    <text
      x={props.card.x + props.card.width / 2}
      y={props.card.y + props.card.height / 2}
      font-size={`${19 * props.scale}px`}
    >
      Not recorded
    </text>
  </g>
)

const GHOSTS = { parent: 'Add a parent', partner: 'Add a partner', child: 'Add a child' }

export const GhostCard = (props: {
  card: SceneCard
  scale: number
  href: string
  /** Whose relative the place is for. */
  of: string
  onOpen: () => void
}) => (
  <g>
    <a
      class="chart-ghost"
      href={props.href}
      aria-label={`${GHOSTS[props.card.ghost!]} of ${props.of}`}
      onClick={(event: MouseEvent) => {
        event.preventDefault()
        props.onOpen()
      }}
    >
      <rect
        x={props.card.x}
        y={props.card.y}
        width={props.card.width}
        height={props.card.height}
        rx="2"
      />
      <text
        x={props.card.x + props.card.width / 2}
        y={props.card.y + props.card.height / 2}
        font-size={`${20 * props.scale}px`}
      >
        + {GHOSTS[props.card.ghost!]}
      </text>
    </a>
  </g>
)
