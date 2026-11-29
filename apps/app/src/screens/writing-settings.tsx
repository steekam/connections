import { Screen } from '../shell/screen'
import { TextSizeChoices } from '../shell/text-size'
import { settings, updateSettings, type Theme } from '../state/settings'
import { Button } from '../ui/button'
import { ChoiceGroup } from '../ui/choice-group'
import { SettingSwitch } from '../ui/switch'

export const WritingSettings = () => (
  <Screen
    title="Writing size and simple mode"
    crumbs={['Me']}
    parent="/me"
    tab="me"
    actions={
      <Button block href="/me">
        Done
      </Button>
    }
  >
    <TextSizeChoices />
    <ChoiceGroup<Theme>
      legend="Light or dark"
      value={settings().theme}
      onValueChange={(theme) => updateSettings({ theme })}
      choices={[
        { value: 'system', label: 'Same as this phone' },
        { value: 'light', label: 'Light', detail: 'Easiest to read outside' },
        { value: 'dark', label: 'Dark', detail: 'Easier on the eyes at night' },
      ]}
    />
    <div class="settings-switches">
      <SettingSwitch
        label="Simple mode"
        hint="Shows your family as a list and hides extra pages."
        checked={settings().simpleMode}
        onCheckedChange={(simpleMode) => updateSettings({ simpleMode })}
      />
      <SettingSwitch
        label="Less movement"
        hint="Stops things sliding and fading."
        checked={settings().reducedMotion}
        onCheckedChange={(reducedMotion) => updateSettings({ reducedMotion })}
      />
    </div>
  </Screen>
)
