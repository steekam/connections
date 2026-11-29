import { Show } from 'solid-js'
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
        <ListRow href="/recovery-kit" title="Recovery page" />
        <ListRow href="/me/export" title="Save a backup" />
        <ListRow href="/me/restore" title="Restore from backup" />
      </List>
    </Show>
    <List label="This phone">
      <ListRow href="/me/text-size" title="Writing size and simple mode" />
      <ListRow href="/me/removed" title="Recently removed" />
      <ListRow href="/me/privacy" title="Privacy" />
    </List>
    <List label="Help">
      <ListRow href="/feedback" title="Something’s wrong?" />
      <ListRow href="/feedback?kind=idea" title="Give feedback" />
    </List>
    <Show when={status() === 'ready'}>
      <Button variant="secondary" onClick={lockFamily}>
        Lock Tawi
      </Button>
    </Show>
  </Screen>
)
