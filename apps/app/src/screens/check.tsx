import { createMemo, For, Show } from 'solid-js'
import { openIssues } from '../data/relatives'
import { Screen } from '../shell/screen'
import type { Family } from '../state/family'
import { Button } from '../ui/button'
import { WithFamily } from './guards'
import { ReviewCard } from './review-card'

const CheckScreen = (props: { family: Family }) => {
  const issues = createMemo(() => openIssues(props.family))

  return (
    <Screen
      title="Please check"
      crumbs={[props.family.state.meta.title]}
      parent="/"
      tab="family"
      actions={
        <Button block href="/">
          Done
        </Button>
      }
    >
      <Show when={issues().length > 0} fallback={<p>Nothing to check. Everything looks fine.</p>}>
        <p>These may be mistakes. Open the person to fix them, or say they are right.</p>
        <ul class="check-list">
          <For each={issues()}>{(issue) => <ReviewCard family={props.family} issue={issue} />}</For>
        </ul>
      </Show>
    </Screen>
  )
}

export const Check = () => <WithFamily>{(family) => <CheckScreen family={family()} />}</WithFamily>
