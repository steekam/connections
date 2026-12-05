/** Two people side by side, why Tawi thinks they match, and the three answers. */
import { useNavigate, useSearchParams } from '@solidjs/router'
import { personSummary, type PersonId, type PersonRef, type TreeId } from '@tawi/domain'
import { createSignal, For, Show } from 'solid-js'
import { lifeYears } from '../../data/format'
import { proposalBetween, proposeLink, saySameNot } from '../../cross/actions'
import { matchList, readableTrees } from '../../cross/state'
import { familyTitle, refName, STANDING_WORDS } from '../../cross/words'
import { Screen } from '../../shell/screen'
import { Button } from '../../ui/button'
import { showToast } from '../../ui/toast'
import { WithFamily } from '../guards'
import { standingOf } from '@tawi/domain'
import { personDetails } from '@tawi/domain'

const Card = (props: { person: PersonRef }) => {
  const state = () => readableTrees().find((t) => t.treeId === props.person.treeId)?.state
  const summary = () => {
    const s = state()
    return s ? personSummary(s, props.person.personId) : undefined
  }
  return (
    <section class="match-card" aria-label={refName(props.person)}>
      <h2>{refName(props.person)}</h2>
      <p class="match-family">{familyTitle(props.person.treeId)}</p>
      <Show when={state()}>
        {(s) => (
          <p>{lifeYears(personDetails(s(), props.person.personId)) || 'No dates recorded'}</p>
        )}
      </Show>
      <Show when={(summary()?.parents.length ?? 0) > 0}>
        <p>Parents: {summary()!.parents.join(' and ')}</p>
      </Show>
    </section>
  )
}

export const ComparePeople = () => (
  <WithFamily>
    {() => {
      const [params] = useSearchParams()
      const navigate = useNavigate()
      const [busy, setBusy] = createSignal(false)
      const open = () => readableTrees()[0]
      const mine = (): PersonRef | undefined =>
        open() && typeof params.a === 'string'
          ? { treeId: open()!.treeId, personId: params.a as PersonId }
          : undefined
      const theirs = (): PersonRef | undefined =>
        typeof params.t === 'string' && typeof params.b === 'string'
          ? { treeId: params.t as TreeId, personId: params.b as PersonId }
          : undefined
      const candidate = () =>
        matchList().find(
          (m) =>
            m.a.personId === mine()?.personId &&
            m.b.treeId === theirs()?.treeId &&
            m.b.personId === theirs()?.personId,
        )
      const existing = () => {
        const a = mine()
        const b = theirs()
        return a && b ? proposalBetween(a, b) : undefined
      }

      const propose = async () => {
        const a = mine()
        const b = theirs()
        if (!a || !b || busy()) return
        setBusy(true)
        try {
          const result = await proposeLink({ mine: a, theirs: b, candidate: candidate() })
          if (result === 'needs-sharing') {
            showToast('Share your family first. Then the other family can answer.')
          } else if (result === 'refused') {
            showToast('This link cannot be made. Check both people and try again.')
          } else {
            showToast('Sent. Both families must agree before it counts.')
            navigate('/connections/links')
          }
        } catch {
          showToast('Could not send. Check your internet and try again.')
        } finally {
          setBusy(false)
        }
      }
      const different = async () => {
        const a = mine()
        const b = theirs()
        if (!a || !b) return
        await saySameNot(a, b)
        showToast('Noted. Tawi will not suggest this pair again.')
        navigate('/connections/matches')
      }

      return (
        <Screen
          title="Same person?"
          crumbs={['Connections', 'Possible matches']}
          parent="/connections/matches"
          tab="connections"
          actions={
            <Show
              when={!existing()}
              fallback={
                <Button block variant="secondary" href="/connections/links">
                  See where this link stands
                </Button>
              }
            >
              <Button block onClick={propose} disabled={busy()}>
                Yes, the same person
              </Button>
              <Button block variant="secondary" onClick={different}>
                No, different people
              </Button>
              <Button block variant="quiet" href="/connections/matches">
                Not sure yet
              </Button>
            </Show>
          }
        >
          <Show
            when={mine() && theirs()}
            fallback={<p role="status">We cannot find these two people.</p>}
          >
            <div class="match-pair">
              <Card person={mine()!} />
              <Card person={theirs()!} />
            </div>
            <Show when={candidate()}>
              {(found) => (
                <section class="section" aria-labelledby="why-title">
                  <h2 id="why-title">Why Tawi thinks so</h2>
                  <ul class="match-reasons">
                    <For each={found().explanation}>{(line) => <li>{line}</li>}</For>
                  </ul>
                  <Show when={found().cautions.length > 0}>
                    <h2>Things that do not fit</h2>
                    <ul class="match-reasons">
                      <For each={found().cautions}>{(line) => <li>{line}</li>}</For>
                    </ul>
                  </Show>
                </section>
              )}
            </Show>
            <Show when={existing()}>
              {(proposal) => (
                <p class="note" role="status">
                  {
                    STANDING_WORDS[
                      standingOf({ A: proposal().sides.A.status, B: proposal().sides.B.status })
                    ]
                  }
                  .
                </p>
              )}
            </Show>
            <p class="note">
              If you say yes, only an editor of each family can confirm it. Until then, only you see
              the link.
            </p>
          </Show>
        </Screen>
      )
    }}
  </WithFamily>
)
