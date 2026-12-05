import { Show } from 'solid-js'
import { hasOtherFamilies, matchList } from '../../cross/state'
import { deviceRecord } from '../../state/family'
import { ListRow } from '../../ui/list'

/** The way into other families, shown once this family is shared or another one is held. */
const OtherFamiliesRow = () => (
  <Show when={hasOtherFamilies() || deviceRecord()?.shared}>
    <ListRow
      href="/connections/families"
      title="Other families"
      detail={
        matchList().length > 0
          ? `${matchList().length} possible matches to look at`
          : 'Families shared with you, and people in both'
      }
    />
  </Show>
)

export default OtherFamiliesRow
