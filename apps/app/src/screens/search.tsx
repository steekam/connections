import { useSearchParams } from '@solidjs/router'
import { personDetails, type PersonId } from '@tawi/domain'
import type { SearchHit } from '@tawi/search'
import { createSignal, For, Show, untrack } from 'solid-js'
import { recentlyRemoved } from '../data/recently-removed'
import { dayLine } from '../data/format'
import { bringBack } from './removed'
import { lifeYears } from '../data/format'
import { nameOf } from '../data/words'
import { useAnswer } from '../finder/client'
import { familyWords } from '../finder/sentences'
import { RowPhoto } from '../photos/row-photo'
import { Screen } from '../shell/screen'
import { mayChange, type Family } from '../state/family'
import { Button } from '../ui/button'
import { EmptyState } from '../ui/empty-state'
import { List, ListRow } from '../ui/list'
import { SearchField } from '../ui/search-field'
import { NeedsFamily } from './relations/needs-family'

const SHOWN = 30

/** Years only, never exact dates or places: living relatives stay private in a list. */
const detail = (family: Family, id: PersonId): string =>
  [lifeYears(personDetails(family.state, id)), familyWords(family.state, family.index, id)]
    .filter(Boolean)
    .join(' · ')

const Results = (props: { family: Family; hits: SearchHit[]; label: string }) => (
  <List label={props.label}>
    {/* By person: a family that changes asks again, and its rows must stay where they are. */}
    <For
      each={props.hits.filter((hit) => props.family.index.person(hit.personId))}
      keyed={(hit) => hit.personId}
    >
      {(hit) => (
        <ListRow
          href={`/family/person/${hit().personId}`}
          title={nameOf(props.family.state, hit().personId)}
          detail={detail(props.family, hit().personId) || undefined}
          trailing={<RowPhoto state={props.family.state} id={hit().personId} />}
        />
      )}
    </For>
  </List>
)

/** People removed in the last 30 days whose name has every word of the query. */
const removedMatches = (family: Family, query: string) => {
  const words = query.toLowerCase().split(/\s+/)
  return recentlyRemoved(family.state, new Date()).filter(
    (item) =>
      item.kind === 'person' && words.every((word) => item.title.toLowerCase().includes(word)),
  )
}

const RemovedMatches = (props: { family: Family; query: string }) => {
  const [problem, setProblem] = createSignal('')
  return (
    <>
      <Show when={problem()}>
        <p class="problem" role="alert">
          {problem()}
        </p>
      </Show>
      <For each={removedMatches(props.family, props.query)}>
        {(item) => (
          <div class="check-card">
            <p>
              {item.title} was removed on {dayLine(item.removed.at)}.
            </p>
            <Show when={mayChange()}>
              <Button
                variant="secondary"
                block
                aria-label={`Bring back ${item.title}`}
                onClick={() => setProblem(bringBack(item))}
              >
                Bring back
              </Button>
            </Show>
          </div>
        )}
      </For>
    </>
  )
}

const Finder = (props: { family: Family }) => {
  const [params, setParams] = useSearchParams()
  const first = untrack(() => (typeof params.q === 'string' ? params.q : ''))
  const [typed, setTyped] = createSignal(first)
  const query = () => typed().trim()
  // One letter would list half the family.
  const long = () => (query().match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 2
  const found = useAnswer(
    () => props.family,
    () => (long() ? { kind: 'search' as const, query: query(), limit: SHOWN } : undefined),
  )
  const shown = () => (long() ? found() : undefined)
  const close = () =>
    shown()?.answer.filter((hit) => hit.match === 'exact' || hit.match === 'prefix') ?? []
  const similar = () =>
    shown()?.answer.filter((hit) => hit.match === 'phonetic' || hit.match === 'fuzzy') ?? []

  const change = (value: string) => {
    setTyped(value)
    setParams({ q: value }, { replace: true })
  }

  return (
    <>
      <SearchField
        label="Find a relative"
        placeholder="Type a name"
        defaultValue={first}
        onValueChange={change}
      />
      <Show
        when={shown()}
        fallback={
          <Show when={!long()}>
            <EmptyState illustration="no-results" title="Search by any name">
              <p>Type at least two letters of a first name, family name or clan name.</p>
            </EmptyState>
          </Show>
        }
      >
        {(result) => (
          <Show
            when={result().answer.length > 0}
            fallback={
              <EmptyState
                illustration="no-results"
                title={`No one called “${result().question.query}” in this family`}
              >
                <RemovedMatches family={props.family} query={result().question.query} />
                <Show when={mayChange()}>
                  <Button variant="secondary" href="/family/add/new">
                    Add someone new
                  </Button>
                </Show>
              </EmptyState>
            }
          >
            <div class="section" role="status">
              <Show when={result().answer.some((hit) => hit.partial)}>
                <p>No one matches every word. These match some of them.</p>
              </Show>
              <p class="note">
                {result().answer.length === 1 ? '1 person' : `${result().answer.length} people`}{' '}
                found
              </p>
            </div>
            <Show when={close().length > 0}>
              <Results family={props.family} hits={close()} label="People found" />
            </Show>
            <Show when={similar().length > 0}>
              <section class="section" aria-labelledby="similar-title">
                <h2 id="similar-title">Similar names</h2>
                <Results family={props.family} hits={similar()} label="Similar names" />
              </section>
            </Show>
          </Show>
        )}
      </Show>
    </>
  )
}

export const Search = () => (
  <NeedsFamily title="Find a relative" parent="/" tab="search">
    {(family) => (
      <Screen
        title="Find a relative"
        parent="/"
        root
        tab="search"
        actions={
          <Show when={mayChange()}>
            <Button block href="/family/add">
              Add someone
            </Button>
          </Show>
        }
      >
        <Finder family={family()} />
      </Screen>
    )}
  </NeedsFamily>
)
