/** Same-person links other families ask this family to confirm. Editors answer. */
import type { SuggestionView } from '@tawi/domain'
import { createSignal, For, onSettled, Show } from 'solid-js'
import { answerProposal, draftOf, roleInOpenFamily, waitingForMe } from '../../cross/actions'
import { Screen } from '../../shell/screen'
import { nameOf } from '../../data/words'
import { family } from '../../state/family'
import { Button } from '../../ui/button'
import { EmptyState } from '../../ui/empty-state'
import { showToast } from '../../ui/toast'
import { lifeYears } from '../../data/format'
import { personDetails } from '@tawi/domain'
import { WithFamily } from '../guards'

export const Approvals = () => (
  <WithFamily>
    {() => {
      const [items, setItems] = createSignal<SuggestionView[]>([])
      const [mayAnswer, setMayAnswer] = createSignal(false)
      const reload = async () => {
        setItems(await waitingForMe())
        setMayAnswer((await roleInOpenFamily()) !== 'viewer')
      }
      onSettled(() => {
        void reload().catch((error: unknown) => console.warn(error))
      })
      const answer = async (view: SuggestionView, yes: boolean) => {
        const result = await answerProposal(view, yes ? 'yes' : 'no')
        showToast(
          result === 'refused'
            ? 'Only an owner or editor can answer.'
            : yes
              ? 'Linked. This family now shows the person in both places.'
              : 'Declined. The other family is told.',
        )
        await reload()
      }
      return (
        <Screen
          title="Waiting for your answer"
          crumbs={['Connections', 'Other families']}
          parent="/connections/families"
          tab="connections"
        >
          <Show
            when={items().length > 0}
            fallback={
              <EmptyState illustration="empty-family" title="Nothing to answer">
                <p>When another family says someone is also in yours, you will see it here.</p>
              </EmptyState>
            }
          >
            <Show when={!mayAnswer()}>
              <p class="note">Only an owner or editor of this family can answer.</p>
            </Show>
            <ul class="check-list">
              <For each={items()}>
                {(view) => {
                  const draft = () => draftOf(view)
                  const state = () => family()!.state
                  return (
                    <li class="check-card">
                      <Show when={draft()}>
                        {(link) => (
                          <>
                            <p class="check-message">
                              <span>
                                Another family says <strong>{link().remoteSummary.name}</strong> is
                                the same person as{' '}
                                <strong>{nameOf(state(), link().localPersonId)}</strong> in yours.
                              </span>
                            </p>
                            <p>
                              In your family:{' '}
                              {lifeYears(personDetails(state(), link().localPersonId)) ||
                                'no dates recorded'}
                              .
                            </p>
                            <Show when={link().remoteSummary.parents.length > 0}>
                              <p>
                                Their record names parents{' '}
                                {link().remoteSummary.parents.join(' and ')}.
                              </p>
                            </Show>
                            <div class="check-actions">
                              <Button
                                block
                                disabled={!mayAnswer()}
                                onClick={() => answer(view, true)}
                              >
                                Yes, the same person
                              </Button>
                              <Button
                                block
                                variant="secondary"
                                disabled={!mayAnswer()}
                                onClick={() => answer(view, false)}
                              >
                                No, not the same
                              </Button>
                            </div>
                          </>
                        )}
                      </Show>
                    </li>
                  )
                }}
              </For>
            </ul>
          </Show>
        </Screen>
      )
    }}
  </WithFamily>
)
