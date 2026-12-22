import { Show } from 'solid-js'
import { ASK_THEIR_SIDE } from '../config'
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
      photo in your family. If you sign in with an email address, we can see that address.
    </p>
    <Show when={ASK_THEIR_SIDE}>
      <p>
        When you ask a relative for their side of the family, their answers and any photos are
        locked on their phone before they are sent. We hold the locked answer, which we cannot open,
        until your phone has collected it, for 30 days at most. We can see that you made a link, and
        when answers arrive and roughly how big they are, but not whom the link is about. Anyone you
        or your relative pass the link to can send an answer too. Nothing joins your family until
        you say yes. If you choose not to add someone, the answer stays in your family's locked
        records.
      </p>
    </Show>
    <p>
      The server counts each request it handles: which part of Tawi it was, whether it worked and
      roughly how long it took. It keeps no name, no address and nothing from your family, and the
      counts are not tied to you.
    </p>
    <p>
      This phone also keeps a short list of recent activity for 24 hours, which stays here. Open{' '}
      <a href="/me/activity">Recent activity</a> to read or clear it. It is only sent if you tick
      the box when you send feedback.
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
