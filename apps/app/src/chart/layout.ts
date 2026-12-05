/**
 * Turns a chart model into cards and lines. Dagre places blocks, not single people:
 *
 * - a couple is one block, so partners always stand side by side;
 * - a person with several households stands above them, one block per household, in order, each
 *   headed by that partner, with that household's children under her in one column, eldest first,
 *   and their own partners and children indented below them, so every household has one shape;
 * - brothers and sisters with no family of their own stack in one column.
 *
 * The lines are then drawn from where dagre put the blocks.
 */
import dagre from '@dagrejs/dagre'
import type {
  Box,
  ChartFamily,
  ChartModel,
  ChartPerson,
  Metrics,
  Scene,
  SceneCard,
  SceneHousehold,
  SceneLabel,
  SceneLine,
  Tie,
} from './types'

export const cardSizes = ({ scale }: Metrics) => ({
  width: Math.round(192 * scale),
  height: Math.round(98 * scale),
  tag: Math.round(30 * scale),
  /** The label over a household's rule. */
  band: Math.round(34 * scale),
  /** Room between partners when no marriage is recorded, for the words that say so. */
  apart: Math.round(92 * scale),
  /** Room over the first row of a generation, for its label, when it cannot stand in a margin. */
  label: Math.round(26 * scale),
  /** The margin that carries generation labels on a wide screen. */
  gutter: Math.round(150 * scale),
  /** The "more relatives" button, never under the 56px touch target. */
  more: 56,
  moreGap: 4,
})

const COUPLE_GAP = 40
const NODE_GAP = 28
const RANK_GAP = 64
const STACK_GAP = 14
const STACK_INDENT = 28
const INDENT = 28
/** Between a parent and the first of the children under them. */
const FIRST_GAP = 22
const HEAD_GAP = 10
const PAD = 10
const MARGIN = 24

type Part = { id: string; x: number; y: number; stacked: boolean }

type Block = {
  key: string
  kind: 'person' | 'couple' | 'household' | 'stack'
  gen: number
  /** A household sits half a generation below the person it belongs to. */
  half: boolean
  width: number
  height: number
  parts: Part[]
  familyId?: string
  /** The rails of a household's children, in the block's own coordinates. */
  groups?: Group[]
  /** Partners standing side by side inside a household. */
  links?: Link[]
}

type Group = {
  familyId: string
  railX: number
  fromY: number
  kids: { id: string; tie: Tie; x: number; y: number }[]
}

type Link = { familyId: string; left: string; right: string; married: boolean }

export const layoutChart = (model: ChartModel, metrics: Metrics): Scene => {
  const size = cardSizes(metrics)
  const wide = metrics.wide ?? false
  /** Where a generation's label cannot stand in a margin, it stands above the row. */
  const room = wide ? 0 : size.label
  const rankGap = RANK_GAP + room
  const people = new Map(model.people.map((person) => [person.id, person]))
  const cardHeight = (person: ChartPerson | undefined) => size.height + (person?.tag ? size.tag : 0)
  const slotHeight = (person: ChartPerson | undefined) =>
    cardHeight(person) + (person?.more ? size.more + size.moreGap : 0)

  if (model.people.length === 1) return alone(model.people[0]!, metrics)

  const blocks: Block[] = []
  /** The block each person's card is in. */
  const blockOf = new Map<string, Block>()
  const addBlock = (block: Block): Block => {
    blocks.push(block)
    for (const part of block.parts) if (part.id) blockOf.set(part.id, block)
    return block
  }

  // Who has several households, and who has none of their own.
  const households = new Map<string, number>()
  const parentsOfSome = new Set<string>()
  const timesChild = new Map<string, number>()
  for (const family of model.families) {
    for (const parent of family.parents) {
      parentsOfSome.add(parent)
      if (family.parents.length === 2) households.set(parent, (households.get(parent) ?? 0) + 1)
    }
    for (const child of family.children) {
      timesChild.set(child.id, (timesChild.get(child.id) ?? 0) + 1)
    }
  }
  const stackable = (id: string) => !parentsOfSome.has(id) && timesChild.get(id) === 1

  const stackParts = (ids: string[], x: number, top: number) => {
    let y = top
    const parts = ids.map((id) => {
      const part = { id, x, y, stacked: true }
      y += slotHeight(people.get(id)) + STACK_GAP
      return part
    })
    return { parts, bottom: y - STACK_GAP }
  }

  const personBlock = (id: string): Block =>
    addBlock({
      key: `p:${id}`,
      kind: 'person',
      gen: people.get(id)!.gen,
      half: false,
      width: size.width,
      height: slotHeight(people.get(id)),
      parts: [{ id, x: 0, y: 0, stacked: false }],
    })

  /** The block a family's partner line and children start from. */
  const sourceOf = new Map<string, Block>()
  const householdEdges: { from: Block; to: Block; family: ChartFamily }[] = []
  const joined: ChartFamily[] = []
  const orderings: string[][] = []

  /** Cards already given a place in a household. */
  const claimed = new Set<string>()
  type Outline = {
    parts: Part[]
    groups: Group[]
    links: Link[]
    /** Families of the people in the household, whose lines it draws itself. */
    nested: string[]
    right: number
  }
  const familiesOf = (id: string) => model.families.filter((f) => f.parents.includes(id))
  const apart = (family: ChartFamily) => (family.married ? COUPLE_GAP : size.apart)

  /**
   * Sets a family's children in one column, eldest first, from (left, top). A child's own partner
   * stands beside them and their children are a column under the two of them. Returns the bottom.
   * Anyone with a second family, or parents drawn elsewhere, is left to the main layout.
   */
  const grow = (
    family: ChartFamily,
    railX: number,
    fromY: number,
    left: number,
    top: number,
    out: Outline,
    empty: number,
  ): number => {
    const group: Group = { familyId: family.id, railX, fromY, kids: [] }
    let y = top
    let bottom = empty
    for (const child of family.children) {
      const kid = people.get(child.id)
      const own = familiesOf(child.id)
      const next = own[0]
      const partnerId = next?.parents.find((id) => id !== child.id)
      const free = (id: string) => !blockOf.has(id) && !claimed.has(id)
      const fits =
        free(child.id) &&
        timesChild.get(child.id) === 1 &&
        own.length <= 1 &&
        (!partnerId ||
          (free(partnerId) && !timesChild.has(partnerId) && familiesOf(partnerId).length === 1))
      if (!fits) continue
      claimed.add(child.id)
      out.parts.push({ id: child.id, x: left, y, stacked: false })
      group.kids.push({ id: child.id, tie: child.tie, x: left, y: y + size.height / 2 })
      let rowHeight = slotHeight(kid)
      let rowRight = left + size.width
      let rail = left + INDENT / 2
      let from = y + cardHeight(kid) + (kid?.more ? size.more + size.moreGap : 0)
      let under = left + INDENT
      if (next && partnerId) {
        const px = left + size.width + apart(next)
        claimed.add(partnerId)
        out.parts.push({ id: partnerId, x: px, y, stacked: false })
        out.links.push({
          familyId: next.id,
          left: child.id,
          right: partnerId,
          married: next.married,
        })
        rowHeight = Math.max(rowHeight, slotHeight(people.get(partnerId)))
        rowRight = px + size.width
        rail = left + size.width + apart(next) / 2
        from = y + size.height / 2
        under = rail + INDENT / 2
      }
      out.right = Math.max(out.right, rowRight)
      bottom = y + rowHeight
      if (next) {
        out.nested.push(next.id)
        if (next.children.length > 0) {
          bottom = grow(next, rail, from, under, bottom + FIRST_GAP + room, out, bottom)
        }
      }
      y = bottom + STACK_GAP
    }
    out.groups.push(group)
    return bottom
  }

  const hubs = [...households]
    .filter(([, count]) => count > 1)
    .sort(([a, m], [b, n]) => n - m || people.get(a)!.gen - people.get(b)!.gen)
    .map(([id]) => id)

  for (const hub of hubs) {
    if (blockOf.has(hub)) continue
    const own = personBlock(hub)
    const columns: string[] = []
    for (const family of model.families) {
      if (!family.parents.includes(hub) || sourceOf.has(family.id)) continue
      const partner = family.parents.find((id) => id !== hub)
      if (partner && (blockOf.has(partner) || (households.get(partner) ?? 0) > 1)) {
        joined.push(family)
        continue
      }
      if (!partner && family.children.length === 0) continue

      const head = partner ? people.get(partner) : undefined
      const headY = size.band + HEAD_GAP
      const out: Outline = {
        parts: [{ id: partner ?? '', x: PAD, y: headY, stacked: false }],
        groups: [],
        links: [],
        nested: [],
        right: PAD + size.width,
      }
      const headBottom = headY + (head ? slotHeight(head) : size.height)
      const bottom = grow(
        family,
        PAD + INDENT / 2,
        headY +
          (head ? cardHeight(head) + (head.more ? size.more + size.moreGap : 0) : size.height),
        PAD + INDENT,
        headBottom + FIRST_GAP + room,
        out,
        headBottom,
      )
      const block = addBlock({
        key: `h:${family.id}`,
        kind: 'household',
        gen: people.get(hub)!.gen,
        half: true,
        familyId: family.id,
        width: out.right + PAD,
        height: bottom + PAD,
        parts: out.parts,
        groups: out.groups,
        links: out.links,
      })
      sourceOf.set(family.id, block)
      for (const id of out.nested) sourceOf.set(id, block)
      householdEdges.push({ from: own, to: block, family })
      columns.push(block.key)
    }
    orderings.push(columns)
  }

  for (const family of model.families) {
    const [a, b] = family.parents
    if (!a || !b || sourceOf.has(family.id) || blockOf.has(a) || blockOf.has(b)) continue
    const block = addBlock({
      key: `c:${family.id}`,
      kind: 'couple',
      gen: people.get(a)!.gen,
      half: false,
      familyId: family.id,
      width: 2 * size.width + apart(family),
      height: Math.max(slotHeight(people.get(a)), slotHeight(people.get(b))),
      parts: [
        { id: a, x: 0, y: 0, stacked: false },
        { id: b, x: size.width + apart(family), y: 0, stacked: false },
      ],
    })
    sourceOf.set(family.id, block)
  }

  // Runs of brothers and sisters who can stand in one column.
  for (const family of model.families) {
    let run: string[] = []
    const close = () => {
      if (run.length > 1) {
        const stack = stackParts(run, STACK_INDENT, 0)
        addBlock({
          key: `s:${run[0]}`,
          kind: 'stack',
          gen: people.get(run[0]!)!.gen,
          half: false,
          familyId: family.id,
          width: size.width + STACK_INDENT,
          height: stack.bottom,
          parts: stack.parts,
        })
      }
      run = []
    }
    for (const child of family.children) {
      if (stackable(child.id) && !blockOf.has(child.id)) run.push(child.id)
      else close()
    }
    close()
  }

  for (const person of model.people) if (!blockOf.has(person.id)) personBlock(person.id)

  for (const family of model.families) {
    if (!sourceOf.has(family.id)) sourceOf.set(family.id, blockOf.get(family.parents[0]!)!)
  }

  // One rank per generation, and one more where a generation has households under someone.
  const ranks = new Map<number, number>()
  let rank = 0
  for (const gen of [...new Set(blocks.map((b) => b.gen))].sort((a, b) => a - b)) {
    ranks.set(gen, rank)
    rank += blocks.some((b) => b.gen === gen && b.half) ? 2 : 1
  }
  const rankOf = (block: Block) => ranks.get(block.gen)! + (block.half ? 1 : 0)

  const graph = new dagre.graphlib.Graph()
  graph.setGraph({ rankdir: 'TB', nodesep: NODE_GAP, ranksep: rankGap, rankalign: 'top' })
  graph.setDefaultEdgeLabel(() => ({}))
  for (const block of blocks) {
    graph.setNode(block.key, { width: block.width, height: block.height })
  }
  const sources = new Map<string, Set<string>>()
  const edge = (from: Block, to: Block, weight: number) => {
    if (from === to) return
    graph.setEdge(from.key, to.key, { minlen: Math.max(1, rankOf(to) - rankOf(from)), weight })
    sources.set(to.key, (sources.get(to.key) ?? new Set()).add(from.key))
  }
  for (const { from, to } of householdEdges) edge(from, to, 3)
  for (const family of model.families) {
    const from = sourceOf.get(family.id)!
    for (const child of family.children) edge(from, blockOf.get(child.id)!, 1)
  }

  // Brothers and sisters stay in birth order. Blocks with two sets of parents are left free,
  // so that these wishes can never contradict each other.
  for (const family of model.families) {
    const from = sourceOf.get(family.id)!
    orderings.push([
      ...new Set(
        family.children
          .map((child) => blockOf.get(child.id)!)
          .filter((block) => block !== from && sources.get(block.key)?.size === 1)
          .map((block) => block.key),
      ),
    ])
  }
  const constraints = orderings.flatMap((keys) =>
    keys.slice(1).map((right, at) => ({ left: keys[at]!, right })),
  )
  dagre.layout(graph, { constraints })

  // Cards.
  const origin = new Map<Block, { x: number; y: number }>()
  for (const block of blocks) {
    const node = graph.node(block.key)
    origin.set(block, { x: node.x! - block.width / 2, y: node.y! - block.height / 2 })
  }
  closeUp(rankGap, blocks, origin, sources)

  const cards: SceneCard[] = []
  const cardOf = new Map<string, SceneCard>()
  /** The "not recorded" card of a household, by family. */
  const unknownOf = new Map<string, SceneCard>()
  const stacked = new Set<string>()
  for (const block of blocks) {
    const at = origin.get(block)!
    for (const part of block.parts) {
      const person = people.get(part.id)
      const card: SceneCard = {
        id: part.id,
        x: at.x + part.x,
        y: at.y + part.y,
        width: size.width,
        height: cardHeight(person),
        ...(block.familyId && block.kind === 'household' && part === block.parts[0]
          ? { household: block.familyId, head: true }
          : {}),
      }
      if (person?.more) {
        card.moreBox = {
          x: card.x,
          y: card.y + card.height + size.moreGap,
          width: size.width,
          height: size.more,
        }
      }
      cards.push(card)
      if (part.id) cardOf.set(part.id, card)
      else unknownOf.set(block.familyId!, card)
      if (part.stacked) stacked.add(part.id)
    }
  }

  // Each household's panel reaches over everyone below who descends only through it.
  const rectOf = (block: Block): Box => ({
    ...origin.get(block)!,
    width: block.width,
    height: block.height,
  })
  const under = (top: Block): Block[] => {
    const inside = new Set([top.key])
    let grew = true
    while (grew) {
      grew = false
      for (const block of blocks) {
        const from = sources.get(block.key)
        if (inside.has(block.key) || !from || ![...from].every((key) => inside.has(key))) continue
        inside.add(block.key)
        grew = true
      }
    }
    return blocks.filter((block) => block !== top && inside.has(block.key))
  }
  const panels: SceneHousehold[] = householdEdges.map(({ to, family }) => {
    const parts = [rectOf(to), ...under(to).map((block) => pad(rectOf(block), PAD))]
    const left = Math.min(...parts.map((box) => box.x))
    const top = origin.get(to)!.y
    const mother = to.parts[0]!.id
    return {
      familyId: family.id,
      title: family.title ?? '',
      label: family.house ?? family.title ?? '',
      mother: (mother && people.get(mother)?.given) || '',
      note: family.guessed ? 'order not known' : '',
      band: size.band,
      x: left,
      y: top,
      width: Math.max(...parts.map((box) => box.x + box.width)) - left,
      height: Math.max(...parts.map(bottomOf)) - top,
    }
  })

  // Lines.
  const lines: SceneLine[] = []
  const line = (
    familyId: string,
    kind: SceneLine['kind'],
    tie: Tie,
    d: (string | number)[],
  ): void => {
    lines.push({ familyId, kind, tie, d: d.join(' ') })
  }
  const centre = (box: Box) => box.x + box.width / 2
  const bottom = bottomOf
  const labels: SceneLabel[] = []
  const handled = new Set<string>()
  const lineHeight = Math.round(16 * metrics.scale)
  const unmarried = (x: number, y: number, anchor: SceneLabel['anchor'], lines: string[]) =>
    labels.push({ kind: 'marriage', x, y, lines, anchor })

  // A household's children hang from one rail, each on a short tick; its partners are joined
  // side by side.
  for (const block of blocks) {
    const at = origin.get(block)!
    for (const group of block.groups ?? []) {
      // Dashed and dotted ties first, so that the shared rail reads as the solid line.
      const ordered = [...group.kids].sort(
        (p, q) => Number(p.tie === 'solid') - Number(q.tie === 'solid'),
      )
      for (const kid of ordered) {
        const card = cardOf.get(kid.id)!
        handled.add(kid.id)
        line(group.familyId, 'child', kid.tie, [
          'M',
          at.x + group.railX,
          at.y + group.fromY,
          'V',
          card.y + size.height / 2,
          'H',
          card.x,
        ])
      }
    }
    for (const link of block.links ?? []) {
      const a = cardOf.get(link.left)!
      const b = cardOf.get(link.right)!
      const y = a.y + size.height / 2
      line(link.familyId, 'partner', link.married ? 'solid' : 'dashed', [
        'M',
        a.x + a.width,
        y,
        'H',
        b.x,
      ])
      if (!link.married) {
        const x = (a.x + a.width + b.x) / 2
        unmarried(x, y - 10 - lineHeight, 'middle', ['no marriage', 'recorded'])
      }
    }
  }

  for (const { from, to, family } of householdEdges) {
    const hub = cardOf.get(from.parts[0]!.id)!
    const at = origin.get(to)!
    const x = at.x + to.width / 2
    line(family.id, 'partner', family.married ? 'solid' : 'dashed', [
      'M',
      centre(hub),
      bottom(hub),
      'V',
      at.y - rankGap / 2,
      'H',
      x,
      'V',
      at.y,
    ])
    if (!family.married) unmarried(x + 10, at.y - 12, 'start', ['no marriage recorded'])
  }

  /** Families on one row take turns at three heights, so their lines do not run together. */
  const turns = new Map<number, number>()
  for (const family of model.families) {
    const source = sourceOf.get(family.id)!
    const tie = family.married ? 'solid' : 'dashed'
    const [a, b] = family.parents.map((id) => cardOf.get(id)!)
    let start: { x: number; y: number }

    if (source.kind === 'couple' && source.familyId === family.id) {
      const y = a!.y + size.height / 2
      line(family.id, 'partner', tie, ['M', a!.x + a!.width, y, 'H', b!.x])
      if (!family.married) {
        unmarried((a!.x + a!.width + b!.x) / 2, y - 10 - lineHeight, 'middle', [
          'no marriage',
          'recorded',
        ])
      }
      start = { x: (a!.x + a!.width + b!.x) / 2, y }
    } else if (source.kind === 'household' && source.familyId === family.id) {
      const head = cardOf.get(family.parents.find((id) => blockOf.get(id) === source) ?? '')
      const card = head ?? unknownOf.get(family.id)!
      start = { x: centre(card), y: bottom(card) }
    } else if (joined.includes(family) && b) {
      const y = Math.max(bottom(a!), bottom(b)) + rankGap / 3
      line(family.id, 'partner', tie, [
        'M',
        centre(a!),
        bottom(a!),
        'V',
        y,
        'H',
        centre(b),
        'V',
        bottom(b),
      ])
      start = { x: (centre(a!) + centre(b)) / 2, y }
    } else {
      start = { x: centre(a!), y: bottom(a!) }
    }
    if (family.children.every((child) => handled.has(child.id))) continue

    const turn = turns.get(source.gen) ?? 0
    turns.set(source.gen, turn + 1)
    const lift = rankGap / 2 - 10 + (turn % 3) * 10

    // Dashed and dotted lines first, so that a shared stretch reads as the solid line.
    const ordered = [...family.children].sort(
      (p, q) => Number(p.tie === 'solid') - Number(q.tie === 'solid'),
    )
    for (const child of ordered) {
      if (handled.has(child.id)) continue
      const card = cardOf.get(child.id)!
      const block = blockOf.get(child.id)!
      if (!stacked.has(child.id)) {
        line(family.id, 'child', child.tie, [
          'M',
          start.x,
          start.y,
          'V',
          origin.get(block)!.y - lift,
          'H',
          centre(card),
          'V',
          card.y,
        ])
        continue
      }
      const spine = card.x - STACK_INDENT / 2
      line(family.id, 'child', child.tie, [
        'M',
        start.x,
        start.y,
        'V',
        origin.get(block)!.y - lift,
        'H',
        spine,
        'V',
        card.y + card.height / 2,
        'H',
        card.x,
      ])
    }
  }

  // The first row of each generation says which it is, once the chart shows more than one.
  const first = new Map<number, SceneCard>()
  for (const card of cards) {
    const gen = people.get(card.id)?.gen
    if (gen === undefined) continue
    const top = first.get(gen)
    if (!top || card.y < top.y || (card.y === top.y && card.x < top.x)) first.set(gen, card)
  }
  const focus = model.people.find((person) => person.focus)
  if (first.size > 1 && focus) {
    for (const [gen, card] of first) {
      const text = generationName(gen, focus)
      const split = text.length > 14 ? text.indexOf(' ') : -1
      const lines = split > 0 ? [text.slice(0, split), text.slice(split + 1)] : [text]
      if (wide) {
        const baseline =
          card.y + size.height / 2 - ((lines.length - 1) * lineHeight) / 2 + 5 * metrics.scale
        labels.push({ kind: 'generation', x: -1, y: baseline, lines, anchor: 'start' })
      } else {
        labels.push({
          kind: 'generation',
          x: card.x,
          y: card.y - 9 * metrics.scale,
          lines: [text],
          anchor: 'start',
        })
      }
    }
  }

  // Move everything so that the chart starts at a small margin.
  const boxes: Box[] = [
    ...cards,
    ...panels,
    ...cards.flatMap((card) => (card.moreBox ? [card.moreBox] : [])),
  ]
  const left = Math.min(...boxes.map((b) => b.x))
  const top = Math.min(...boxes.map((b) => b.y))
  const gutter = wide && first.size > 1 ? size.gutter : 0
  const dx = MARGIN + gutter - left
  const dy = MARGIN + room - top
  const move = <T extends Box>(box: T): T => ({
    ...box,
    x: Math.round(box.x + dx),
    y: Math.round(box.y + dy),
  })

  return {
    width: Math.round(Math.max(...boxes.map((b) => b.x + b.width)) - left + 2 * MARGIN + gutter),
    height: Math.round(Math.max(...boxes.map(bottom)) - top + 2 * MARGIN + room),
    cards: cards.map((card) =>
      card.moreBox ? { ...move(card), moreBox: move(card.moreBox) } : move(card),
    ),
    households: panels.map(move),
    lines: lines.map((l) => ({ ...l, d: shift(l.d, dx, dy) })),
    labels: labels.map((label) => ({
      ...label,
      x: Math.round(label.x === -1 ? MARGIN : label.x + dx),
      y: Math.round(label.y + dy),
    })),
  }
}

/** "Your generation", "Your children’s", "Ochieng’s generation". */
const generationName = (gen: number, focus: ChartPerson): string => {
  const owner = focus.me ? 'Your' : `${focus.given}’s`
  if (gen === 0) return `${owner} generation`
  const kin = ['parents’', 'grandparents’', 'great-grandparents’']
  const kids = ['children’s', 'grandchildren’s', 'great-grandchildren’s']
  if (gen < 0) return `${owner} ${kin[-gen - 1] ?? `${-gen} generations up`}`
  return `${owner} ${kids[gen - 1] ?? `${gen} generations down`}`
}

/** One person, with places to add a parent, a partner and a child. */
const alone = (person: ChartPerson, metrics: Metrics): Scene => {
  const { width, height } = cardSizes(metrics)
  const row = MARGIN + height + RANK_GAP
  const at = (id: string, x: number, y: number): SceneCard => ({ id, x, y, width, height })
  const partnerX = MARGIN + width + COUPLE_GAP
  const middle = MARGIN + width / 2
  const stub = (d: string): SceneLine => ({ d, kind: 'child', tie: 'dotted', familyId: '' })
  return {
    width: partnerX + width + MARGIN,
    height: row + 2 * height + RANK_GAP + MARGIN,
    cards: [
      at(person.id, MARGIN, row),
      { ...at('', MARGIN, MARGIN), ghost: 'parent' },
      { ...at('', partnerX, row), ghost: 'partner' },
      { ...at('', MARGIN, row + height + RANK_GAP), ghost: 'child' },
    ],
    households: [],
    labels: [],
    lines: [
      stub(`M ${middle} ${MARGIN + height} V ${row}`),
      stub(`M ${MARGIN + width} ${row + height / 2} H ${partnerX}`),
      stub(`M ${middle} ${row + height} V ${row + height + RANK_GAP}`),
    ],
  }
}

/**
 * Dagre starts each row under the tallest block of the row above. Move each row up as far as
 * what is really above it allows, so that one long column of children does not push everyone
 * else's children far away. Blocks of a row stay level with each other.
 */
const closeUp = (
  rankGap: number,
  blocks: Block[],
  origin: Map<Block, { x: number; y: number }>,
  sources: Map<string, Set<string>>,
): void => {
  const byKey = new Map(blocks.map((block) => [block.key, block]))
  const rows = new Map<number, Block[]>()
  for (const block of blocks) {
    const y = Math.round(origin.get(block)!.y)
    rows.set(y, [...(rows.get(y) ?? []), block])
  }
  const placed: Block[] = []
  let previous = -Infinity
  for (const [, row] of [...rows].sort(([a], [b]) => a - b)) {
    let top = Math.max(0, previous + rankGap)
    for (const block of row) {
      // The block and the lines that come down to it, which run across from its parents.
      let left = origin.get(block)!.x
      let right = left + block.width
      for (const key of sources.get(block.key) ?? []) {
        const parent = byKey.get(key)!
        const centre = origin.get(parent)!.x + parent.width / 2
        left = Math.min(left, centre)
        right = Math.max(right, centre)
      }
      for (const above of placed) {
        const at = origin.get(above)!
        const overlaps = at.x - 2 * PAD < right && at.x + above.width + 2 * PAD > left
        if (overlaps || sources.get(block.key)?.has(above.key)) {
          top = Math.max(top, at.y + above.height + rankGap)
        }
      }
    }
    for (const block of row) origin.get(block)!.y = top
    placed.push(...row)
    previous = top
  }
}

const bottomOf = (box: Box) => box.y + box.height

const pad = (box: Box, by: number): Box => ({
  x: box.x - by,
  y: box.y - by,
  width: box.width + 2 * by,
  height: box.height + 2 * by,
})

/** Moves a path made of M x y, H x and V y. */
const shift = (d: string, dx: number, dy: number): string => {
  const words = d.split(' ')
  for (let i = 0; i < words.length; i += 1) {
    const command = words[i]
    if (command === 'M') {
      words[i + 1] = String(Math.round(Number(words[i + 1]) + dx))
      words[i + 2] = String(Math.round(Number(words[i + 2]) + dy))
      i += 2
    } else if (command === 'H' || command === 'V') {
      words[i + 1] = String(Math.round(Number(words[i + 1]) + (command === 'H' ? dx : dy)))
      i += 1
    }
  }
  return words.join(' ')
}
