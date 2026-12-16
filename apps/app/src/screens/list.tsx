/**
 * The simple list view (screens.md, 6): one person at the top, then the family around them.
 * Tapping a row puts that person at the top. Nothing to do but scroll and tap.
 */
import { useNavigate, useParams } from '@solidjs/router'
import { personDetails, valuesOf, type PersonId } from '@tawi/domain'
import { createMemo, For, onSettled, Show } from 'solid-js'
import { tieToMe } from '../finder/client'
import { lifeYears } from '../data/format'
import { openIssues, relativeGroups } from '../data/relatives'
import { nameOf, shortName } from '../data/words'
import { Screen } from '../shell/screen'
import { ViewSwitch } from '../shell/view-switch'
import { family as currentFamily, mayChange, visit, type Family } from '../state/family'
import { settings } from '../state/settings'
import { Button } from '../ui/button'
import { PlusIcon, WarningIcon } from '../ui/icons'
import { List, ListRow } from '../ui/list'
import { SearchField } from '../ui/search-field'
import { WithFamily } from './guards'
import { PersonRow } from './person-row'
import { AddRelativeButton } from './relative-choices'
import { familyMenu } from './family-menu'
import { AnswersWaiting, ViewOnlyNote, WaitingNotice } from './home-sharing'
import { WaysPrompt } from './ways-prompt'

/** Who the list starts with: the phone's owner, else the first person recorded. */
export const startingPerson = (family: Family): PersonId => {
  const { meId } = family.device
  const root = family.state.meta.rootPersonId
  if (meId && family.index.person(meId)) return meId
  if (root && family.index.person(root)) return root
  return valuesOf(family.state.persons).find((p) => !p.removed)!.id
}

export const ListScreen = (props: { id: PersonId; family: Family; home?: boolean }) => {
  const navigate = useNavigate()
  const state = () => props.family.state
  const groups = createMemo(() => relativeGroups(props.family, props.id))
  const hasChildren = () => groups().some((group) => group.key.startsWith('children-'))
  const toCheck = createMemo(() =>
    props.home && mayChange() ? openIssues(props.family).length : 0,
  )
  const detail = () =>
    [tieToMe(props.family, props.id), lifeYears(personDetails(state(), props.id))]
      .filter(Boolean)
      .join(' · ')

  onSettled(() => {
    if (!props.home) visit(props.id)
  })

  return (
    <Screen
      title={nameOf(state(), props.id)}
      crumbs={[state().meta.title]}
      parent={props.home ? undefined : '/'}
      root={props.id === startingPerson(props.family)}
      tab="family"
      summary={
        <>
          <Show when={detail()}>
            <p class="summary">{detail()}</p>
          </Show>
          <Show when={props.home}>
            <ViewOnlyNote />
          </Show>
          <ViewSwitch view="list" personId={props.home ? undefined : props.id} />
        </>
      }
      menu={[{ label: 'Show the tree', href: `/family/tree/${props.id}` }, ...familyMenu()]}
      actions={
        <Show when={settings().simpleMode}>
          <Show when={mayChange()}>
            <AddRelativeButton
              id={props.id}
              family={props.family}
              block
              variant="primary"
              label={`Add a relative of ${shortName(state(), props.id)}`}
            />
          </Show>
          <Button variant="quiet" href={`/family/person/${props.id}`}>
            See all about {shortName(state(), props.id)}
          </Button>
        </Show>
      }
    >
      <Show when={props.home}>
        <WaitingNotice />
        <AnswersWaiting />
      </Show>
      <Show when={props.home && settings().simpleMode}>
        <SearchField
          label="Find a relative"
          onSearch={(query) => navigate(`/search?q=${encodeURIComponent(query)}`)}
        />
        <WaysPrompt people={valuesOf(state().persons).filter((p) => !p.removed).length} />
        <List>
          <ListRow href="/connections/finder" title="How are we related?" />
          <Show when={mayChange()}>
            <ListRow href="/family/share" title="Share with a relative" />
          </Show>
        </List>
      </Show>
      <Show when={toCheck() > 0}>
        <List>
          <ListRow
            href="/family/check"
            title={toCheck() === 1 ? 'Please check 1 thing' : `Please check ${toCheck()} things`}
            leading={
              <span class="tile">
                <WarningIcon />
              </span>
            }
          />
        </List>
      </Show>

      <For each={groups()}>
        {(group) => (
          <section class="section" aria-label={group.title}>
            <h2>{group.title}</h2>
            <List>
              <For each={group.people}>
                {(relation) => (
                  <PersonRow
                    family={props.family}
                    id={relation.id}
                    relation={relation}
                    href={`/family/list/${relation.id}`}
                  />
                )}
              </For>
            </List>
          </section>
        )}
      </For>

      <Show when={!hasChildren() && mayChange()}>
        <section class="section" aria-label="Children">
          <h2>Children</h2>
          <List>
            <ListRow
              href={`/family/person/${props.id}/add/child`}
              title="Add a child"
              leading={
                <span class="tile">
                  <PlusIcon />
                </span>
              }
            />
          </List>
        </section>
      </Show>

      <Show when={!settings().simpleMode}>
        <div class="button-row">
          <Show when={mayChange()}>
            <AddRelativeButton
              id={props.id}
              family={props.family}
              label={`Add a relative of ${shortName(state(), props.id)}`}
            />
          </Show>
          <Button variant="secondary" href={`/family/person/${props.id}`}>
            See all about {shortName(state(), props.id)}
          </Button>
        </div>
      </Show>
    </Screen>
  )
}

export const SimpleList = () => {
  const params = useParams()

  return (
    <WithFamily>
      {(family) => {
        const id = () => {
          const asked = params.personId as PersonId | undefined
          return asked && family().index.person(asked) ? asked : startingPerson(family())
        }
        return (
          <Show when={id()} keyed>
            {(focus) => <ListScreen id={focus} family={currentFamily()!} />}
          </Show>
        )
      }}
    </WithFamily>
  )
}
