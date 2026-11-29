import { For } from 'solid-js'
import { Screen } from '../shell/screen'
import { Button } from '../ui/button'
import { List } from '../ui/list'
import { WithFamily } from './guards'
import { PersonFinder } from './person-picker'
import { PersonRow } from './person-row'

/** "Add someone" from Home: first, whose relative are they? */
export const AddSomeone = () => (
  <WithFamily>
    {(family) => (
      <Screen
        title="Add someone"
        crumbs={[family().state.meta.title]}
        parent="/"
        tab="family"
        actions={
          <Button block variant="secondary" href="/family/add/new">
            Someone not linked to anyone yet
          </Button>
        }
      >
        <p>Who are they related to? Tap that person.</p>
        <PersonFinder family={family()}>
          {(ids) => (
            <List>
              <For each={ids}>
                {(id) => (
                  <PersonRow family={family()} id={id} href={`/family/person/${id}/add-relative`} />
                )}
              </For>
            </List>
          )}
        </PersonFinder>
      </Screen>
    )}
  </WithFamily>
)
