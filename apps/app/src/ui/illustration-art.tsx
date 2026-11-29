// Its own chunk: the pictures are only needed on a few empty screens.
import {
  EmptyTree,
  NoResults,
  NoSharedTrees,
  SomethingWentWrong,
  WelcomeTree,
} from '@tawi/illustrations'
import type { JSX } from '@solidjs/web'
import type { IllustrationName } from './illustration'

const SIZE = 280

const art: Partial<Record<IllustrationName, () => JSX.Element>> = {
  welcome: () => <WelcomeTree size={SIZE} />,
  'empty-family': () => <EmptyTree size={SIZE} />,
  'no-results': () => <NoResults size={SIZE} />,
  'no-shared': () => <NoSharedTrees size={SIZE} />,
  'not-found': () => <SomethingWentWrong size={SIZE} />,
}

const Art = (props: { name: IllustrationName }) => <>{art[props.name]?.()}</>

export default Art
