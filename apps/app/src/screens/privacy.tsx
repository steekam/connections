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
    <p>
      Your family is kept safely on our servers, locked so only you and the relatives you share with
      can open it. Not even the Tawi team can.
    </p>
    <p>
      We can see that your account exists, how many families it holds, how big they are, when they
      change and which accounts a family is shared with. We cannot see a name, a date, a place or a
      photo.
    </p>
    <SettingSwitch
      label="Send reports"
      hint={CONSENT_SENTENCE}
      checked={sharing()}
      onCheckedChange={setSharing}
    />
  </Screen>
)

export default Privacy
