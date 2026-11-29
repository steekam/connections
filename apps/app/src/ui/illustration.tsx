import {
  EmptyTree,
  NoResults,
  NoSharedTrees,
  SomethingWentWrong,
  WelcomeTree,
} from '@tawi/illustrations'
import type { JSX } from '@solidjs/web'

export type IllustrationName =
  | 'welcome'
  | 'empty-family'
  | 'no-results'
  | 'no-shared'
  | 'nothing-waiting'
  | 'not-found'

const SIZE = 280

const art: Partial<Record<IllustrationName, () => JSX.Element>> = {
  // The welcome screen is an indigo field in both themes, so the drawing is too.
  welcome: () => <WelcomeTree size={SIZE} theme="dark" />,
  'empty-family': () => <EmptyTree size={SIZE} />,
  'no-results': () => <NoResults size={SIZE} />,
  'no-shared': () => <NoSharedTrees size={SIZE} />,
  'not-found': () => <SomethingWentWrong size={SIZE} />,
}

/**
 * A picture for an empty screen (brief 27). It is decoration: the screen's own words say the
 * same thing. Takes no room when there is no art for `name`.
 */
export const IllustrationSlot = (props: { name: IllustrationName }) => (
  <div class="illustration" data-illustration={props.name} aria-hidden="true">
    {art[props.name]?.()}
  </div>
)
