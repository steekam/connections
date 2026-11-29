import type { ReviewIssue } from '@tawi/domain'
import { For, Show } from 'solid-js'
import { peopleInIssue } from '../data/relatives'
import { shortName } from '../data/words'
import { hideIssue, type Family } from '../state/family'
import { Button } from '../ui/button'
import { WarningIcon } from '../ui/icons'

/** One "please check" card: what looks wrong, who to open, or say it is right. */
export const ReviewCard = (props: { family: Family; issue: ReviewIssue; current?: string }) => {
  const people = () => peopleInIssue(props.family, props.issue).filter((id) => id !== props.current)
  // A link or partnership in the card can be changed where it lives.
  const link = () => {
    const record = props.issue.records.find((r) => r.kind === 'union' || r.kind === 'parentLink')
    const [owner] = peopleInIssue(props.family, props.issue)
    return record && owner ? `/family/person/${owner}/links/${record.id}` : undefined
  }

  return (
    <li class="check-card">
      <p class="check-message">
        <WarningIcon />
        <span>{props.issue.message}</span>
      </p>
      <div class="check-actions">
        <Show when={link()}>
          {(href) => (
            <Button variant="secondary" block href={href()}>
              Change the link
            </Button>
          )}
        </Show>
        <For each={people()}>
          {(id) => (
            <Button variant="secondary" block href={`/family/person/${id}/edit`}>
              Check {shortName(props.family.state, id)}
            </Button>
          )}
        </For>
        <Button
          variant="quiet"
          onClick={() => hideIssue(props.issue.id, 'Marked as right. It will not be asked again.')}
        >
          This is right
        </Button>
      </div>
    </li>
  )
}
