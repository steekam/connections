import { Show } from 'solid-js'
import { Screen } from '../shell/screen'
import { status } from '../state/family'
import { settings, updateSettings } from '../state/settings'
import { Button } from '../ui/button'
import { EmptyState } from '../ui/empty-state'
import { SettingSwitch } from '../ui/switch'

/** Home with no family yet (screens.md, 4). */
export const FirstRun = () => (
  <Screen
    title="Your family"
    tab="family"
    actions={
      <Button block href="/first-person">
        Add my name
      </Button>
    }
  >
    <EmptyState illustration="empty-family" title="Start with your own name">
      <p>Your family record begins with one name. You can add everyone else next.</p>
    </EmptyState>
    <section class="notice" aria-labelledby="simple-title">
      <h2 id="simple-title">Will someone older use this phone?</h2>
      <SettingSwitch
        label="Simple mode"
        hint="Larger writing and buttons, words under every button, and your family as a list. You can change it later in Me."
        checked={settings().simpleMode}
        onCheckedChange={(simpleMode) => updateSettings({ simpleMode })}
      />
    </section>
    <Show when={status() === 'ready'}>
      <Button variant="quiet" href="/me/restore">
        Restore from backup
      </Button>
    </Show>
  </Screen>
)
