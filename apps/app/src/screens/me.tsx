import { Show } from 'solid-js'
import { TRUSTED_RECOVERY } from '../config'
import { Screen } from '../shell/screen'
import { deviceRecord, lockFamily, status } from '../state/family'
import { Button } from '../ui/button'
import { List, ListRow } from '../ui/list'

export const Me = () => (
  <Screen title="Me" parent="/" tab="me" summary={<p class="summary">{deviceRecord()?.name}</p>}>
    <Show
      when={status() === 'ready'}
      fallback={
        <Button block href="/welcome">
          Create your account
        </Button>
      }
    >
      <List label="Your account">
        <ListRow href="/me/add-phone" title="Add a new phone" />
        <ListRow href="/me/devices" title="My phones" />
        <ListRow href="/me/ways" title="Ways back in" />
        <ListRow href="/me/export" title="Save a backup" />
        <ListRow href="/me/restore" title="Restore from backup" />
        <Show when={TRUSTED_RECOVERY && (deviceRecord()?.trusted?.held?.length ?? 0) > 0}>
          <ListRow href="/helping" title="People I help get back in" />
        </Show>
      </List>
    </Show>
    <List label="This phone">
      <ListRow href="/me/text-size" title="Writing size and simple mode" />
      <ListRow href="/me/removed" title="Recently removed" />
      <ListRow href="/me/privacy" title="Privacy" />
      <ListRow href="/me/activity" title="Recent activity" />
    </List>
    <List label="Help">
      <ListRow href="/feedback" title="Send feedback" />
    </List>
    <Show when={status() === 'ready'}>
      <Button variant="secondary" onClick={lockFamily}>
        Lock Tawi
      </Button>
    </Show>
  </Screen>
)
