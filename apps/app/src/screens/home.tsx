import { useNavigate } from '@solidjs/router'
import { For, Show } from 'solid-js'
import {
  continueWith,
  family,
  recentPeople,
  recoveryKitSaved,
  suggestion,
} from '../data/sample'
import { Screen } from '../shell/screen'
import { PersonAvatar } from '../ui/avatar'
import { Button } from '../ui/button'
import { LockIcon, PencilIcon, PlusIcon, ShareIcon, WarningIcon } from '../ui/icons'
import { List, ListRow } from '../ui/list'
import { ForkIcon } from '../ui/mark'
import { SearchField } from '../ui/search-field'

export const Home = () => {
  const navigate = useNavigate()

  return (
    <Screen
      title={family.name}
      summary={
        <p class="summary">
          <LockIcon />
          <span>
            {family.people} people · shared with {family.sharedWith} relatives · {family.lastChange}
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

          <List label="Waiting for you">
            <ListRow
              href="/family/review"
              title={`${suggestion.from} suggested ${suggestion.count} changes`}
              detail="Check them before they are added"
              leading={
                <span class="tile tile-ink">
                  <PencilIcon />
                </span>
              }
            />
          </List>
        </div>

        <div class="home-column">
          <section class="home-section" aria-labelledby="continue-title">
            <h2 id="continue-title">Continue where you left off</h2>
            <List>
              <ListRow
                href={`/family/person/${continueWith.id}`}
                title={continueWith.name}
                detail={continueWith.relation}
                leading={<PersonAvatar name={continueWith.name} tone="saffron" />}
              />
            </List>
          </section>

          <section class="home-section" aria-labelledby="recent-title">
            <h2 id="recent-title">Recently added</h2>
            <ul class="faces">
              <For each={recentPeople}>
                {(person) => (
                  <li>
                    <a class="face" href={`/family/person/${person.id}`}>
                      <PersonAvatar name={person.name} tone={person.tone} />
                      <span>{person.name}</span>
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
