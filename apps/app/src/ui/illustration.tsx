import { lazy, Loading } from 'solid-js'

export type IllustrationName =
  | 'welcome'
  | 'empty-family'
  | 'no-results'
  | 'no-shared'
  | 'nothing-waiting'
  | 'not-found'

const Art = lazy(() => import('./illustration-art'))

/**
 * A picture for an empty screen (brief 27). It is decoration: the screen's own words say the
 * same thing. Takes no room when there is no art for `name`.
 */
export const IllustrationSlot = (props: { name: IllustrationName }) => (
  <div class="illustration" data-illustration={props.name} aria-hidden="true">
    <Loading>
      <Art name={props.name} />
    </Loading>
  </div>
)
