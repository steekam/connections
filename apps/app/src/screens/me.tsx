import { Show } from 'solid-js'
import { TRUSTED_RECOVERY } from '../config'
import { nameOf } from '../data/words'
import { Screen } from '../shell/screen'
import { deviceRecord, family, lockFamily, status } from '../state/family'
import { Button } from '../ui/button'
import { List, ListRow } from '../ui/list'

const Standing = () => {
  const saved = () => deviceRecord()?.kitSaved === true
  return (
    <section class="me-card" aria-label="Your account">
      <p class="me-name">
        {deviceRecord()?.name ??
          (family()?.device.meId
            ? nameOf(family()!.state, family()!.device.meId!)
            : 'Your account')}
      </p>
      <Show when={family()}>{(open) => <p class="note">{open().state.meta.title}</p>}</Show>
      <p class={saved() ? 'note' : 'me-warning'}>
        <Show when={saved()} fallback={<a href="/recovery-kit">Recovery page not saved</a>}>
          Recovery page saved
        </Show>
      </p>
    </section>
  )
}

export const Me = () => (
  <Screen
    title="Me"
    parent="/"
    root
    tab="me"
    menu={status() === 'ready' ? [{ label: 'Lock Tawi', onSelect: lockFamily }] : undefined}
  >
    <Show
      when={status() === 'ready'}
      fallback={
        <Button block href="/welcome">
          Create your account
        </Button>
      }
    >
      <Standing />
      <section class="section" aria-labelledby="me-phones">
        <h2 id="me-phones">This phone and others</h2>
        <List>
          <ListRow href="/me/add-phone" title="Add a new phone" />
          <ListRow href="/me/devices" title="My phones" />
        </List>
      </section>
      <section class="section" aria-labelledby="me-safe">
        <h2 id="me-safe">Keeping the record safe</h2>
        <List>
          <ListRow href="/me/ways" title="Ways back in" />
          <ListRow href="/me/export" title="Save a backup" />
          <ListRow href="/me/restore" title="Restore from backup" />
          <ListRow href="/me/removed" title="Recently removed" />
          <Show when={TRUSTED_RECOVERY && (deviceRecord()?.trusted?.held?.length ?? 0) > 0}>
            <ListRow href="/helping" title="People I help get back in" />
          </Show>
        </List>
      </section>
    </Show>
    <section class="section" aria-labelledby="me-reading">
      <h2 id="me-reading">Reading and privacy</h2>
      <List>
        <ListRow href="/me/text-size" title="Writing size and simple mode" />
        <ListRow href="/me/privacy" title="Privacy" />
        <ListRow href="/me/activity" title="Recent activity" />
        <ListRow href="/feedback" title="Send feedback" />
      </List>
    </section>
  </Screen>
)
