/** "How are we related?" (screens.md 17). */
import type { PersonId, Relationship, RelationshipReport } from '@tawi/domain'
import { For, Show } from 'solid-js'
import { merged, mergedFamily } from '../../cross/state'
import { refName } from '../../cross/words'
import { nameOf } from '../../data/words'
import { useAnswer } from '../../finder/client'
import { ancestorLines, howFarBack, pairNames, verdictSentence } from '../../finder/sentences'
import { Screen } from '../../shell/screen'
import type { Family } from '../../state/family'
import { Button } from '../../ui/button'
import { Disclosure } from '../../ui/disclosure'
import { STANDING_WORDS } from '../../cross/words'
import { Chain } from './chain'
import { NeedsFamily } from './needs-family'
import { Notices } from './notices'
import { PairPicker, pairQuery, usePair } from './pair'

const OTHERS_SHOWN = 4

/** A parent, child, brother or sister, step-parent or step-child: nobody asks about marrying them. */
const tooClose = ({ kin }: Relationship) =>
  (kin.type === 'blood' && kin.up <= 1 && kin.down <= 1) ||
  (kin.type === 'step' && kin.up + kin.down === 1)

/** One kind of relationship: its shared ancestors and every route that has this name. */
const Ways = (props: { family: Family; relationship: Relationship; named?: boolean }) => (
  <>
    <Show when={!props.named}>
      <For each={ancestorLines(props.family.state, props.relationship)}>
        {(line) => <p>{line}</p>}
      </For>
    </Show>
    <Show when={props.relationship.routes.length > 1}>
      <p>This happens {props.relationship.routes.length} separate ways.</p>
    </Show>
    <For each={props.relationship.routes}>
      {(route, at) => (
        <Chain
          family={props.family}
          route={route}
          label={
            props.relationship.routes.length > 1
              ? `How they are connected, way ${at() + 1}`
              : 'How they are connected'
          }
        />
      )}
    </For>
  </>
)

const Result = (props: {
  family: Family
  a: PersonId
  b: PersonId
  report: RelationshipReport
}) => {
  const sentence = (relationship: Relationship) =>
    verdictSentence(props.family.state, props.family.device.meId, props.a, props.b, relationship)
  const closest = () => props.report.relationships[0]
  const others = () => props.report.relationships.slice(1, 1 + OTHERS_SHOWN)
  const left = () => props.report.relationships.length - 1 - others().length
  const first = () =>
    props.a === props.family.device.meId
      ? 'You'
      : pairNames(props.family.state, props.a, props.b)[0]

  return (
    <div class="result">
      <Show
        when={closest()}
        fallback={
          <>
            <p class="verdict" role="status">
              No connection found between {nameOf(props.family.state, props.a)} and{' '}
              {nameOf(props.family.state, props.b)} in this family.
            </p>
            <p>
              That does not mean they are not related. It means this tree does not show it. Ask an
              elder about {pairNames(props.family.state, props.a, props.b)[1]}.
            </p>
          </>
        }
      >
        {(relationship) => (
          <>
            <div class="answer">
              <div class="answer-words">
                <p class="verdict" role="status">
                  {sentence(relationship())}
                </p>
                <For each={ancestorLines(props.family.state, relationship())}>
                  {(line) => <p>{line}</p>}
                </For>
              </div>
              <div class="band" aria-hidden="true" />
            </div>
            <Ways family={props.family} relationship={relationship()} named />
          </>
        )}
      </Show>
      <Show when={others().length > 0}>
        <section class="section" aria-labelledby="others-title">
          <h2 id="others-title">Also connected another way</h2>
          <For each={others()}>
            {(relationship) => (
              <Disclosure label={sentence(relationship)}>
                <Ways family={props.family} relationship={relationship} />
              </Disclosure>
            )}
          </For>
          <Show when={left() > 0}>
            <p class="note">And {left()} more distant ways, not shown.</p>
          </Show>
        </section>
      </Show>
      <div class="limits">
        <p>
          This is what the family record shows. It is not a DNA test or medical advice.{' '}
          {howFarBack(
            first(),
            props.report.generations.from,
            pairNames(props.family.state, props.a, props.b)[1],
            props.report.generations.to,
          )}{' '}
          Ask your elders.
        </p>
        <Notices
          family={props.family}
          truncated={props.report.truncated}
          conflicts={props.report.conflicts}
        />
      </div>
    </div>
  )
}

/** Said when the answer crosses into another family through a link not both families confirmed. */
const LinkNotes = () => {
  const unsure = () => (merged()?.used ?? []).filter((link) => link.standing !== 'confirmed')
  return (
    <Show when={unsure().length > 0}>
      <section class="section" aria-labelledby="link-notes-title">
        <h2 id="link-notes-title">Links not confirmed by both families</h2>
        <For each={unsure()}>
          {(link) => (
            <p class="note">
              {refName(link.a)} and {refName(link.b)} are treated as the same person.{' '}
              {STANDING_WORDS[link.standing]}.
            </p>
          )}
        </For>
      </section>
    </Show>
  )
}

const Body = (props: { family: Family }) => {
  const pair = usePair(() => props.family)
  const question = () => {
    const { a, b } = pair()
    return a && b && a !== b ? { kind: 'relations' as const, a, b } : undefined
  }
  const found = useAnswer(() => props.family, question)
  /** Only the answer for the two people now chosen. */
  const current = () => {
    const answered = found()
    const { a, b } = pair()
    return answered && answered.question.a === a && answered.question.b === b ? answered : undefined
  }

  return (
    <Screen
      title="How are we related?"
      crumbs={['Connections']}
      parent="/connections"
      tab="connections"
      actions={
        current()?.answer.relationships.some(tooClose) ? undefined : (
          <Button block variant="secondary" href={`/connections/couple${pairQuery(pair())}`}>
            Check before a marriage
          </Button>
        )
      }
    >
      <PairPicker family={props.family} pair={pair()} path="/connections/finder" />
      <Show when={pair().a && pair().a === pair().b}>
        <p role="status">Choose two different people.</p>
      </Show>
      <Show when={merged()}>
        <LinkNotes />
      </Show>
      <Show when={current()} keyed>
        {(answered) => (
          <Result
            family={props.family}
            a={answered.question.a}
            b={answered.question.b}
            report={answered.answer}
          />
        )}
      </Show>
    </Screen>
  )
}

const Finder = () => (
  <NeedsFamily title="How are we related?" parent="/connections" tab="connections">
    {(family) => <Body family={mergedFamily() ?? family()} />}
  </NeedsFamily>
)

export default Finder
