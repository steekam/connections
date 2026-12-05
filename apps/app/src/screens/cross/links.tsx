/** Where each same-person link stands, and what can be done about a declined one. */
import { standingOf } from '@tawi/domain'
import { For, Show } from 'solid-js'
import { forgetProposal, keepDeclined } from '../../cross/actions'
import { vaultDoc } from '../../cross/state'
import { refLine, refName, STANDING_WORDS } from '../../cross/words'
import { Screen } from '../../shell/screen'
import { Button } from '../../ui/button'
import { EmptyState } from '../../ui/empty-state'
import { WithFamily } from '../guards'

export const LinkStatus = () => (
  <WithFamily>
    {() => {
      const proposals = () => Object.values(vaultDoc().proposals)
      return (
        <Screen
          title="Links you proposed"
          crumbs={['Connections', 'Other families']}
          parent="/connections/families"
          tab="connections"
        >
          <Show
            when={proposals().length > 0}
            fallback={
              <EmptyState illustration="empty-family" title="No links yet">
                <p>Pick a match and say it is the same person. Its progress shows here.</p>
                <Button variant="secondary" href="/connections/matches">
                  See possible matches
                </Button>
              </EmptyState>
            }
          >
            <ul class="check-list">
              <For each={proposals()}>
                {(proposal) => {
                  const standing = () =>
                    standingOf({ A: proposal.sides.A.status, B: proposal.sides.B.status })
                  return (
                    <li class="check-card">
                      <p class="check-message">
                        <span>
                          <strong>{refName(proposal.refA)}</strong> and{' '}
                          <strong>{refName(proposal.refB)}</strong>
                        </span>
                      </p>
                      <p>
                        {refLine(proposal.refA)} and {refLine(proposal.refB)}
                      </p>
                      <p role="status" class={`standing standing-${standing()}`}>
                        {STANDING_WORDS[standing()]}
                      </p>
                      <Show when={standing() === 'declined' || standing() === 'disputed'}>
                        <p class="note">
                          {proposal.keepPrivately
                            ? 'You keep this link for yourself. Others do not see it.'
                            : 'Other people do not use this link.'}
                        </p>
                      </Show>
                      <div class="check-actions">
                        <Show when={standing() === 'declined' && !proposal.keepPrivately}>
                          <Button variant="secondary" block onClick={() => keepDeclined(proposal)}>
                            Keep it for myself
                          </Button>
                        </Show>
                        <Button variant="quiet" onClick={() => forgetProposal(proposal)}>
                          Remove from my list
                        </Button>
                      </div>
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
