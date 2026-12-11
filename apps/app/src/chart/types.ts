/**
 * What a family chart is made of. Nothing in `chart/` touches the DOM or Solid, so the layout
 * can run in a Web Worker, in tests and (WP-24) in print templates.
 */

/** How a child's line is drawn: born to, adopted/step/foster/guardian, or not known. */
export type Tie = 'solid' | 'dashed' | 'dotted'

export type ChartPerson = {
  id: string
  /** The first line of the card. */
  given: string
  /** The rest of the name, or ''. */
  rest: string
  years: string
  /** True when a death is recorded. */
  deceased: boolean
  /** Everything a screen reader should hear about this card. */
  spoken: string
  /** Generations below the person in focus; ancestors are negative. */
  gen: number
  me: boolean
  focus: boolean
  /** Written on the card when the child was not born to these parents: "Adopted". */
  tag?: string
  /** The label of the button that shows hidden relatives: "4 children". */
  more?: string
}

export type ChartChild = { id: string; tie: Tie }

/** Two parents, or one, and the children they share. */
export type ChartFamily = {
  id: string
  parents: string[]
  /** The parent with several households, when one of them has several. */
  hub?: string
  /** The other parent's place among them: "Second wife". */
  title?: string
  /** The household's label: "Second house". */
  house?: string
  /** True when some children have no birth date, so their order is only the order they were added. */
  guessed: boolean
  /** False when no partnership is recorded between the two parents. */
  married: boolean
  /** In birth order. */
  children: ChartChild[]
}

export type ChartModel = {
  focusId: string
  /** The person in focus first. */
  people: ChartPerson[]
  /** A hub's families in the order of its partnerships. */
  families: ChartFamily[]
  /** True when there were more relatives than a phone can draw. */
  capped: boolean
}

export type Metrics = {
  /** The writing size: 1, 1.2 or 1.4. */
  scale: number
  /** Wide screens keep generation labels in a margin; narrow ones write them above the row. */
  wide?: boolean
  /** True when anyone in the family has a photo: every card then has room for one. */
  photos?: boolean
}

export type Box = { x: number; y: number; width: number; height: number }

export type SceneCard = Box & {
  /** The person, or '' for the "not recorded" card that heads a household. */
  id: string
  /** Set on the empty places offered around someone who has no relatives yet. */
  ghost?: 'parent' | 'partner' | 'child'
  /** The family whose household this card heads or hangs in. */
  household?: string
  /** True for the mother who heads a household. */
  head?: boolean
  /** Where the "more relatives" button goes. */
  moreBox?: Box
}

export type SceneHousehold = Box & {
  familyId: string
  title: string
  /** "First house". */
  label: string
  /** The mother's name, written after the label. */
  mother: string
  /** The height of the band that carries the label. */
  band: number
}

/** Small text in the chart that is not a card: the name of a generation. */
export type SceneLabel = {
  kind: 'generation'
  x: number
  y: number
  /** One entry per line. */
  lines: string[]
  /** 'start' hangs the text from x, 'middle' centres it on x. */
  anchor: 'start' | 'middle'
}

export type SceneLine = {
  d: string
  kind: 'partner' | 'child'
  tie: Tie
  familyId: string
}

/** Where a couple's line carries its diamond: married is filled, not recorded is hollow. */
export type SceneKnot = { familyId: string; x: number; y: number; married: boolean }

export type Scene = {
  width: number
  height: number
  cards: SceneCard[]
  households: SceneHousehold[]
  lines: SceneLine[]
  labels: SceneLabel[]
  knots: SceneKnot[]
}
