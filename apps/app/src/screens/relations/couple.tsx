/** The couple check (brief 22 and 23): both agree, then verdict, percentage and clan. */
import type { CoupleCheck, PersonId } from '@tawi/domain'
import { createSignal, For, Show } from 'solid-js'
import { nameOf } from '../../data/words'
import { useAnswer } from '../../finder/client'
import {
  clanLine,
  coupleHeadline,
  howFarBack,
  listNames,
  pairNames,
  percent,
  verdictSentence,
} from '../../finder/sentences'
import { Screen } from '../../shell/screen'
import type { Family } from '../../state/family'
import { Button } from '../../ui/button'
import { Chain } from './chain'
import { NeedsFamily } from './needs-family'
import { Notices } from './notices'
import { PairPicker, pairQuery, usePair } from './pair'

const Result = (props: { family: Family; a: PersonId; b: PersonId; check: CoupleCheck }) => {
  const names = () => pairNames(props.family.state, props.a, props.b)
  const closest = () => props.check.blood[0]
  const ancestors = () => {
    const rel = closest()
    if (!rel || rel.kin.up === 0 || rel.kin.down === 0) return ''
    return listNames(
      rel.routes.flatMap((route) => route.ancestors).map((id) => nameOf(props.family.state, id)),
    )
  }
  const farBack = () =>
    howFarBack(
      props.a === props.family.device.meId ? 'You' : names()[0],
      props.check.generations.first,
      names()[1],
      props.check.generations.second,
    )

  return (
    <div class="result">
      <section class="section" aria-labelledby="verdict-title">
        <h2 id="verdict-title" class="verdict" role="status">
          {coupleHeadline(props.check)}
        </h2>
        <p>
          This is what the family tree shows about {names()[0]} and {names()[1]}.
        </p>
        <Show when={ancestors()}>
          <p>
            Closest shared relative: <strong>{ancestors()}</strong>.
          </p>
        </Show>
        <Show when={props.check.verdict === 'not-closely-related'}>
          <p>
            {props.check.commonAncestorFound
              ? 'Only a distant family link was found.'
              : 'No shared ancestor was found.'}{' '}
            {farBack()} This does not prove you are unrelated.
          </p>
        </Show>
        <Show when={props.check.unconfirmed}>
          <p>Some of these family links are not confirmed.</p>
        </Show>
      </section>

      <section class="section" aria-labelledby="share-title">
        <h2 id="share-title">How much family you share</h2>
        <p class="percent">{percent(props.check.r)}</p>
        <Show when={props.check.rUpperBound > props.check.r}>
          <p>
            It could be up to {percent(props.check.rUpperBound)} if some half relations are really
            full.
          </p>
        </Show>
        <p class="note">
          Brothers and sisters share about 50%, first cousins about 12.5%. This is worked out from
          the family links recorded here. It is not a DNA test or medical advice.
        </p>
      </section>

      <section class="section" aria-labelledby="clan-title">
        <h2 id="clan-title">Clan</h2>
        <p>{clanLine(props.check.clan, names())}</p>
      </section>

      <Show when={closest()}>
        {(rel) => (
          <section class="section" aria-labelledby="path-title">
            <h2 id="path-title">How you are connected</h2>
            <For each={rel().routes}>
              {(route) => (
                <Chain family={props.family} route={route} label="How you are connected" />
              )}
            </For>
          </section>
        )}
      </Show>
      <Show when={props.check.other.length > 0}>
        <section class="section" aria-labelledby="marriage-title">
          <h2 id="marriage-title">Ties by marriage or upbringing</h2>
          <For each={props.check.other.slice(0, 3)}>
            {(rel) => (
              <p>
                {verdictSentence(
                  props.family.state,
                  props.family.device.meId,
                  props.a,
                  props.b,
                  rel,
                )}
              </p>
            )}
          </For>
        </section>
      </Show>
      <Show when={props.check.verdict !== 'not-closely-related'}>
        <p class="note">{farBack()}</p>
      </Show>
      <Notices
        family={props.family}
        truncated={props.check.truncated}
        conflicts={props.check.conflicts}
      />
    </div>
  )
}

const Body = (props: { family: Family }) => {
  const pair = usePair(() => props.family)
  const both = () => {
    const { a, b } = pair()
    return a && b && a !== b ? { a, b, key: `${a}|${b}` } : undefined
  }
  /** Which two people said yes. Changing either asks again. */
  const [agreed, setAgreed] = createSignal('')
  const question = () => {
    const two = both()
    return two && agreed() === two.key ? { kind: 'couple' as const, a: two.a, b: two.b } : undefined
  }
  const found = useAnswer(() => props.family, question)
  const current = () => {
    const asked = question()
    const answered = found()
    return asked && answered?.question.a === asked.a && answered.question.b === asked.b
      ? answered
      : undefined
  }

  return (
    <Screen
      title="Couple check"
      crumbs={['Connections']}
      parent="/connections/finder"
      tab="connections"
      actions={
        <Show
          when={both() && agreed() !== both()!.key}
          fallback={
            <Button block variant="secondary" href={`/connections/finder${pairQuery(pair())}`}>
              How are we related?
            </Button>
          }
        >
          <Button block onClick={() => setAgreed(both()!.key)}>
            We are both here. Show us
          </Button>
        </Show>
      }
    >
      <PairPicker family={props.family} pair={pair()} path="/connections/couple" />
      <Show when={pair().a && pair().a === pair().b}>
        <p role="status">Choose two different people.</p>
      </Show>
      <Show when={both() && agreed() !== both()!.key}>
        <p>
          Check this together. Press the button only when both people are here and both want to see
          the answer.
        </p>
      </Show>
      <Show when={current()} keyed>
        {(answered) => (
          <Result
            family={props.family}
            a={answered.question.a}
            b={answered.question.b}
            check={answered.answer}
          />
        )}
      </Show>
    </Screen>
  )
}

const Couple = () => (
  <NeedsFamily title="Couple check" parent="/" tab="connections">
    {(family) => <Body family={family()} />}
  </NeedsFamily>
)

export default Couple
