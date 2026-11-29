import type { JSX } from '@solidjs/web'

export type IllustrationName =
  | 'welcome'
  | 'empty-family'
  | 'no-results'
  | 'no-shared'
  | 'nothing-waiting'
  | 'not-found'

// The seam for @tawi/illustrations (brief 27): fill this map and every slot draws itself.
const art: Partial<Record<IllustrationName, () => JSX.Element>> = {}

/** Takes no room until the map above has art for `name`. */
export const IllustrationSlot = (props: { name: IllustrationName }) => (
  <div class="illustration" data-illustration={props.name} aria-hidden="true">
    {art[props.name]?.()}
  </div>
)
