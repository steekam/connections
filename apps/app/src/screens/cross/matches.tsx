/** "Possible matches": people in the open family who may be someone in another family. */
import { createMemo, For, Show } from 'solid-js'
import { hasOtherFamilies, matchList, searchMatches } from '../../cross/state'
import { refLine, refName } from '../../cross/words'
import { Screen } from '../../shell/screen'
import { EmptyState } from '../../ui/empty-state'
import { List, ListRow } from '../../ui/list'
import { WithFamily } from '../guards'

export const compareHref = (a: string, treeId: string, b: string) =>
  `/connections/matches/compare?${new URLSearchParams({ a, t: treeId, b })}`

export const PossibleMatches = () => (
  <WithFamily>
    {() => {
      searchMatches()
      const likely = createMemo(() => matchList().filter((m) => m.band === 'likely'))
      const could = createMemo(() => matchList().filter((m) => m.band === 'could'))
      const rows = (list: ReturnType<typeof likely>) => (
        <List>
          <For each={list}>
            {(match) => (
              <ListRow
                href={compareHref(match.a.personId, match.b.treeId, match.b.personId)}
                title={`${refName(match.a)} may be ${refName(match.b)}`}
                detail={refLine(match.b)}
              />
            )}
          </For>
        </List>
      )
      return (
        <Screen
          title="Possible matches"
          crumbs={['Connections', 'Other families']}
          parent="/connections/families"
          tab="connections"
        >
          <Show
            when={matchList().length > 0}
            fallback={
              <EmptyState illustration="empty-family" title="No one found yet">
                <p>
                  {hasOtherFamilies()
                    ? 'Tawi found nobody who is in both families. It looks again when a family changes.'
                    : 'Join another family first. Tawi then looks for people who are in both.'}
                </p>
              </EmptyState>
            }
          >
            <p>Tawi compares names, dates and relatives. Nothing is linked until you say so.</p>
            <Show when={likely().length > 0}>
              <section class="section" aria-labelledby="likely-title">
                <h2 id="likely-title">Very likely the same person</h2>
                {rows(likely())}
              </section>
            </Show>
            <Show when={could().length > 0}>
              <section class="section" aria-labelledby="could-title">
                <h2 id="could-title">Could be the same person</h2>
                {rows(could())}
              </section>
            </Show>
          </Show>
        </Screen>
      )
    }}
  </WithFamily>
)
