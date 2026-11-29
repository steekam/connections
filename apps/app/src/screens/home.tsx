import { useNavigate } from '@solidjs/router'
import { valuesOf } from '@tawi/domain'
import { createMemo, For, Show } from 'solid-js'
import { openIssues } from '../data/relatives'
import { relationToMe, nameOf, shortName } from '../data/words'
import { Screen } from '../shell/screen'
import type { Family } from '../state/family'
import { settings } from '../state/settings'
import { PersonAvatar } from '../ui/avatar'
import { Button } from '../ui/button'
import { LockIcon, PlusIcon, ShareIcon, WarningIcon } from '../ui/icons'
import { List, ListRow } from '../ui/list'
import { ForkIcon } from '../ui/mark'
import { SearchField } from '../ui/search-field'
import { WithFamily } from './guards'
import { ListScreen, startingPerson } from './list'
import { PersonRow, toneOf } from './person-row'
import { familyMenu } from './registry'

// WP-11 sets this once the recovery page has been saved.
const recoveryKitSaved = false

const Dashboard = (props: { family: Family }) => {
  const navigate = useNavigate()
  const people = createMemo(() => valuesOf(props.family.state.persons).filter((p) => !p.removed))
  const toCheck = createMemo(() => openIssues(props.family).length)
  const continueWith = () =>
    props.family.device.recent.find((id) => props.family.index.person(id)) ??
    startingPerson(props.family)
  const recent = createMemo(() =>
    [...people()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4),
  )

  return (
    <Screen
      title={props.family.state.meta.title}
      menu={familyMenu}
      summary={
        <p class="summary">
          <LockIcon />
          <span>
            {people().length === 1 ? '1 person' : `${people().length} people`} · not shared yet
          </span>
        </p>
      }
      actions={
        <Button block href="/family">
          Open the family
        </Button>
      }
    >
      <SearchField
        label="Find a relative"
        onSearch={(query) => navigate(`/search?q=${encodeURIComponent(query)}`)}
      />

      <div class="home-columns">
        <div class="home-column">
          <List label="Things to do">
            <Show when={toCheck() > 0}>
              <ListRow
                href="/family/check"
                title={
                  toCheck() === 1 ? 'Please check 1 thing' : `Please check ${toCheck()} things`
                }
                leading={
                  <span class="tile tile-saffron">
                    <WarningIcon />
                  </span>
                }
              />
            </Show>
            <ListRow
              href="/family/add"
              title="Add someone"
              leading={
                <span class="tile tile-saffron">
                  <PlusIcon />
                </span>
              }
            />
            <ListRow
              href="/connections/finder"
              title="How am I related to…"
              leading={
                <span class="tile tile-leaf">
                  <ForkIcon />
                </span>
              }
            />
            <ListRow
              href="/family/share"
              title="Share this tree"
              leading={
                <span class="tile tile-ink">
                  <ShareIcon />
                </span>
              }
            />
          </List>

          <Show when={!recoveryKitSaved}>
            <section class="notice notice-warning" aria-labelledby="recovery-title">
              <WarningIcon />
              <div class="notice-text">
                <h2 id="recovery-title">Your recovery page is not saved</h2>
                <p>Without it, a lost phone can mean a lost tree.</p>
                <Button variant="secondary" href="/recovery-kit">
                  Save it now
                </Button>
              </div>
            </section>
          </Show>
        </div>

        <div class="home-column">
          <section class="home-section" aria-labelledby="continue-title">
            <h2 id="continue-title">Continue where you left off</h2>
            <List>
              <PersonRow family={props.family} id={continueWith()} />
            </List>
          </section>

          <section class="home-section" aria-labelledby="recent-title">
            <h2 id="recent-title">Recently added</h2>
            <ul class="faces">
              <For each={recent()}>
                {(person) => (
                  <li>
                    <a
                      class="face"
                      href={`/family/person/${person.id}`}
                      title={[
                        nameOf(props.family.state, person.id),
                        relationToMe(props.family.index, props.family.device.meId, person.id),
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    >
                      <PersonAvatar
                        name={nameOf(props.family.state, person.id)}
                        tone={toneOf(props.family, person.id)}
                      />
                      <span>{shortName(props.family.state, person.id)}</span>
                    </a>
                  </li>
                )}
              </For>
            </ul>
          </section>
        </div>
      </div>
    </Screen>
  )
}

/** In simple mode Home is the list itself (screens.md, 4). */
export const Home = () => (
  <WithFamily>
    {(family) => (
      <Show when={settings().simpleMode} fallback={<Dashboard family={family()} />}>
        <ListScreen id={startingPerson(family())} family={family()} home />
      </Show>
    )}
  </WithFamily>
)
