import { Screen } from '../shell/screen'
import { CONSENT_SENTENCE, setSharing, sharing } from '../support/consent'
import { Button } from '../ui/button'
import { SettingSwitch } from '../ui/switch'

const Privacy = () => (
  <Screen
    title="Privacy"
    crumbs={['Me']}
    parent="/me"
    tab="me"
    actions={
      <Button block href="/me">
        Done
      </Button>
    }
  >
    <p>Your family is locked on your phone. Not even we can read it.</p>
    <SettingSwitch
      label="Send reports"
      hint={CONSENT_SENTENCE}
      checked={sharing()}
      onCheckedChange={setSharing}
    />
  </Screen>
)

export default Privacy
