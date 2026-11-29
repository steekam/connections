/** The SVG pieces of the chart. Each root is an SVG-only tag, so Solid builds it as SVG. */
import { createMemo, For, Show } from 'solid-js'
import type { ChartPerson, SceneCard, SceneHousehold, SceneLine } from '../../chart/types'

const pen = document.createElement('canvas').getContext('2d')!

/** Cuts a line of card text to the width it has. The full name is always in the label. */
const fit = (text: string, width: number, weight: number, size: number): string => {
  pen.font = `${weight} ${size}px ${getComputedStyle(document.body).fontFamily}`
  if (pen.measureText(text).width <= width) return text
  let cut = text
  while (cut.length > 1 && pen.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

export const Household = (props: {
  household: SceneHousehold
  /** The partner who heads it. */
  partner: string
  scale: number
  /** The part of the chart on screen, left and right. */
  seen: { left: number; right: number }
}) => {
  const h = () => props.household
  /** The house header: one colour for every house, so colour never ranks them. */
  const band = () => {
    const { x, y, width, band: height } = h()
    const r = 2
    return `M ${x} ${y + height} V ${y + r} Q ${x} ${y} ${x + r} ${y} H ${x + width - r} Q ${x + width} ${y} ${x + width} ${y + r} V ${y + height} Z`
  }
  /**
   * Over the partner's card while that is on screen. In a very wide household the title slides
   * along the band to stay in view, and then says whose household this is.
   */
  const title = () => {
    const { titleX, x, width } = h()
    const half = 100 * props.scale
    const slid = Math.min(Math.max(titleX, props.seen.left + half), props.seen.right - half)
    const at = Math.min(Math.max(slid, x + half), x + width - half)
    const moved = width > 3 * half && Math.abs(at - titleX) > half && props.partner
    return {
      x: width > 2 * half ? at : titleX,
      text: moved ? `${h().title} · ${props.partner}` : h().title,
    }
  }
  return (
    <g aria-hidden="true">
      <rect
        class="chart-household"
        x={h().x}
        y={h().y}
        width={h().width}
        height={h().height}
        rx="2"
      />
      <path class="chart-band" d={band()} />
      <text
        class="chart-band-text"
        x={title().x}
        y={h().y + h().band / 2}
        font-size={`${19 * props.scale}px`}
      >
        {title().text}
      </text>
    </g>
  )
}

export const Line = (props: { line: SceneLine }) => (
  <g aria-hidden="true">
    <Show
      when={props.line.kind === 'partner'}
      fallback={<path class={`chart-line chart-line-${props.line.tie}`} d={props.line.d} />}
    >
      <path class={`chart-partner chart-partner-${props.line.tie}`} d={props.line.d} />
      <path class={`chart-partner-core chart-partner-${props.line.tie}`} d={props.line.d} />
    </Show>
  </g>
)

export type PersonCardProps = {
  card: SceneCard
  person: ChartPerson
  scale: number
  /** The one card Tab reaches; the arrow keys move from it. */
  active: boolean
  onOpen: () => void
  onFocus: (element: SVGElement) => void
  onExpand: () => void
}

export const PersonCard = (props: PersonCardProps) => {
  const s = () => props.scale
  const room = () => props.card.width - 24 * s()
  const lines = createMemo(() => {
    const scale = props.scale
    const width = props.card.width - 24 * scale
    const { given, rest, me } = props.person
    // "about" is shortened only when the years would not otherwise fit.
    pen.font = `400 ${18 * scale}px ${getComputedStyle(document.body).fontFamily}`
    const years =
      pen.measureText(props.person.years).width > width
        ? props.person.years.replaceAll('about ', 'c. ')
        : props.person.years
    return [
      { text: fit(given, width, 700, 22 * scale), kind: 'name', size: 22 },
      {
        text: fit([me ? 'You' : '', rest].filter(Boolean).join(' · '), width, 400, 19 * scale),
        kind: 'rest',
        size: 19,
      },
      { text: fit(years, width, 400, 18 * scale), kind: 'years', size: 18 },
    ].filter((line) => line.text)
  })
  /** The text sits in the middle of the card, whatever the number of lines. */
  const baseline = (at: number) => ((98 - lines().length * 26) / 2 + 20 + at * 26) * s()

  return (
    <g>
      <a
        class="chart-card"
        data-person={props.card.id}
        data-me={props.person.me ? '' : undefined}
        data-focus={props.person.focus ? '' : undefined}
        href={`/family/person/${props.card.id}`}
        tabindex={props.active ? 0 : -1}
        aria-label={`${props.person.spoken} Open their page.`}
        onClick={(event: MouseEvent) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey) return
          event.preventDefault()
          props.onOpen()
        }}
        onFocus={(event: FocusEvent) => props.onFocus(event.currentTarget as unknown as SVGElement)}
      >
        <rect
          class="chart-card-box"
          x={props.card.x}
          y={props.card.y}
          width={props.card.width}
          height={props.card.height}
          rx="2"
        />
        <For each={lines()}>
          {(line, at) => (
            <text
              class={`chart-${line.kind}`}
              x={props.card.x + props.card.width / 2}
              y={props.card.y + baseline(at())}
              font-size={`${line.size * s()}px`}
            >
              {line.text}
            </text>
          )}
        </For>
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
                {fit(tag(), room(), 700, 17 * s())}
              </text>
            </>
          )}
        </Show>
      </a>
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
  onOpen: () => void
}) => (
  <g>
    <a
      class="chart-ghost"
      href={props.href}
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
