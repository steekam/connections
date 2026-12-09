import { useNavigate } from '@solidjs/router'
import { valuesOf } from '@tawi/domain'
import { createMemo, For, Show } from 'solid-js'
import { TRUSTED_RECOVERY } from '../config'
import { tieToMe } from '../finder/client'
import { openIssues } from '../data/relatives'
import { nameOf } from '../data/words'
import { Screen } from '../shell/screen'
import { deviceRecord, mayChange, updateDevice, type Family } from '../state/family'
import { memberCount } from '../state/save-status'
import { settings } from '../state/settings'
import { Button } from '../ui/button'
import { SearchField } from '../ui/search-field'
import { WithFamily } from './guards'
import { ListScreen, startingPerson } from './list'
import { familyMenu } from './family-menu'
import { AnswersWaiting, ViewOnlyNote, WaitingNotice } from './home-sharing'

const actions = [
  { href: '/family', title: 'See the family', detail: 'Houses and generations' },
  { href: '/family/add', title: 'Add someone', detail: 'A child, a partner, a parent' },
  { href: '/connections/finder', title: 'How are we related?', detail: 'Also before a marriage' },
  { href: '/family/share', title: 'Share with a relative', detail: 'You choose what they may do' },
]

const MANY_PEOPLE = 6
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/**
 * The one prompt on Home: the recovery page is not saved, or nobody is trusted and the family has
 * more than a handful of people. Hidden for a week when dismissed.
 */
const WaysPrompt = (props: { people: number }) => {
  const trusted = () => deviceRecord()?.trusted
  const hidden = () => (trusted()?.promptHiddenUntil ?? 0) > Date.now()
  const noPage = () => !deviceRecord()?.kitSaved
  const noPeople = () =>
    TRUSTED_RECOVERY && (trusted()?.people?.length ?? 0) === 0 && props.people >= MANY_PEOPLE
  return (
    <Show when={(noPage() || noPeople()) && !hidden()}>
      <section class="notice" aria-labelledby="recovery-title">
        <h2 id="recovery-title">Save your recovery page</h2>
        <Show
          when={noPage()}
          fallback={
            TRUSTED_RECOVERY ? (
              <>
                <p>
                  Choose three people you trust. Any two of them can help you get back in if you
                  lose your phone and your recovery page.
                </p>
                <Button href="/me/people">Choose people I trust</Button>
              </>
            ) : undefined
          }
        >
          <p>Your recovery page is not saved. Without it, a lost phone can mean a lost record.</p>
          <Button href="/recovery-kit">Save recovery page</Button>
        </Show>
        <Button
          variant="quiet"
          onClick={() =>
            updateDevice({ trusted: { ...trusted(), promptHiddenUntil: Date.now() + WEEK_MS } })
          }
        >
          Not now
        </Button>
      </section>
    </Show>
  )
}

const Dashboard = (props: { family: Family }) => {
  const navigate = useNavigate()
  const people = createMemo(() => valuesOf(props.family.state.persons).filter((p) => !p.removed))
  const toCheck = createMemo(() => (mayChange() ? openIssues(props.family).length : 0))
  /** Where they were last, then the newest names. */
  const lately = createMemo(() => {
    const last = props.family.device.recent.find((id) => props.family.index.person(id))
    const newest = [...people()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((person) => person.id)
    return [...new Set([last ?? startingPerson(props.family), ...newest])].slice(0, 3)
  })

  return (
    <Screen
      hero
      title={props.family.state.meta.title}
      menu={familyMenu()}
      summary={
        <>
          <p class="summary">
            {people().length === 1 ? '1 person' : `${people().length} people`} ·{' '}
            {memberCount() > 1 ? 'shared' : 'only you so far'}
          </p>
          <ViewOnlyNote />
        </>
      }
    >
      <div class="home-columns">
        <div class="home-column">
          <WaitingNotice />
          <AnswersWaiting />
          <SearchField
            label="Find a relative"
            onSearch={(query) => navigate(`/search?q=${encodeURIComponent(query)}`)}
          />
          <WaysPrompt people={people().length} />

          <section class="home-section" aria-labelledby="lately-title">
            <h2 id="lately-title">Recent people</h2>
            <ul class="home-menu">
              <For each={lately()}>
                {(id) => (
                  <li>
                    <a href={`/family/person/${id}`}>
                      <strong>{nameOf(props.family.state, id)}</strong>
                      <span>{tieToMe(props.family, id)}</span>
                    </a>
                  </li>
                )}
              </For>
            </ul>
          </section>
        </div>

        <div class="home-column">
          <section class="home-section" aria-labelledby="next-title">
            <h2 id="next-title">Next steps</h2>
            <ul class="home-menu">
              <Show when={toCheck() > 0}>
                <li>
                  <a href="/family/check">
                    <strong>
                      {toCheck() === 1
                        ? 'Please check 1 thing'
                        : `Please check ${toCheck()} things`}
                    </strong>
                  </a>
                </li>
              </Show>
              <For
                each={actions.filter(
                  (a) => mayChange() || !['/family/add', '/family/share'].includes(a.href),
                )}
              >
                {(action) => (
                  <li>
                    <a href={action.href}>
                      <strong>{action.title}</strong>
                      <span>{action.detail}</span>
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
