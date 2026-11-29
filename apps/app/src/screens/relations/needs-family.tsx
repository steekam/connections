import type { JSX } from '@solidjs/web'
import { Show } from 'solid-js'
import { Screen, type ScreenProps } from '../../shell/screen'
import { family, type Family } from '../../state/family'
import { Button } from '../../ui/button'
import { EmptyState } from '../../ui/empty-state'

/** The screen's own title and way back, with one next step, until there is someone to look at. */
export const NeedsFamily = (props: {
  title: string
  parent: string
  tab: ScreenProps['tab']
  children: (family: () => Family) => JSX.Element
}) => (
  <Show
    when={family() && Object.values(family()!.state.persons).some((p) => !p.removed)}
    fallback={
      <Screen title={props.title} parent={props.parent} tab={props.tab}>
        <EmptyState illustration="empty-family" title="Your family is empty">
          <p>Add your own name first.</p>
          <Button variant="secondary" href="/first-person">
            Add my name
          </Button>
        </EmptyState>
      </Screen>
    }
  >
    {props.children(() => family()!)}
  </Show>
)
