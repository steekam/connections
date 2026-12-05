/** "Other families": the families this phone can read besides the open one, and what to do next. */
import { For, Show } from 'solid-js'
import { refreshFamily } from '../../cross/actions'
import { hasOtherFamilies, matchList, readableTrees, vaultDoc } from '../../cross/state'
import { Screen } from '../../shell/screen'
import { deviceRecord } from '../../state/family'
import { Button } from '../../ui/button'
import { EmptyState } from '../../ui/empty-state'
import { List, ListRow } from '../../ui/list'
import { showToast } from '../../ui/toast'
import { WithFamily } from '../guards'

const vaultLinks = () => Object.values(vaultDoc().proposals)

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

const refresh = async (treeId: string) => {
  try {
    await refreshFamily(treeId)
    showToast('Up to date.')
  } catch {
    showToast('Could not reach that family. Try again with internet.')
  }
}

export const OtherFamilies = () => (
  <WithFamily>
    {() => {
      const others = () => readableTrees().slice(1)
      return (
        <Screen
          title="Other families"
          crumbs={['Connections']}
          parent="/connections"
          tab="connections"
        >
          <Show
            when={hasOtherFamilies()}
            fallback={
              <EmptyState illustration="empty-family" title="No other family yet">
                <p>
                  When a relative shares their family with you and you join, it shows here. Tawi can
                  then find people who are in both families.
                </p>
              </EmptyState>
            }
          >
            <p>
              Tawi compares the people in {readableTrees()[0]?.title} with these families, on this
              phone only.
            </p>
            <List label="Families you can read">
              <For each={others()}>
                {(tree) => (
                  <li class="row-with-action">
                    <span class="row-text">
                      <span class="row-title">{tree.title}</span>
                      <span class="row-detail">
                        {Object.values(tree.state.persons).filter((p) => !p.removed).length} people
                      </span>
                    </span>
                    <Show
                      when={deviceRecord()?.others?.find((o) => o.treeId === tree.treeId)?.shared}
                    >
                      <Button variant="secondary" onClick={() => refresh(tree.treeId)}>
                        Update
                      </Button>
                    </Show>
                  </li>
                )}
              </For>
            </List>
          </Show>
          <List label="What you can do">
            <Show when={hasOtherFamilies()}>
              <ListRow
                href="/connections/matches"
                title="Possible matches"
                detail={
                  matchList().length === 0
                    ? 'No one found yet'
                    : `${matchList().length} ${plural(matchList().length, 'person', 'people')} may be in both families`
                }
              />
            </Show>
            <ListRow
              href="/connections/approvals"
              title="Waiting for your answer"
              detail="Same-person links another family asks you to confirm"
            />
            <ListRow
              href="/connections/links"
              title="Links you proposed"
              detail={`${vaultLinks().length} ${plural(vaultLinks().length, 'link', 'links')}`}
            />
          </List>
        </Screen>
      )
    }}
  </WithFamily>
)
