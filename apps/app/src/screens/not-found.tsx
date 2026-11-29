import { Screen } from '../shell/screen'
import { Button } from '../ui/button'
import { IllustrationSlot } from '../ui/illustration'

export const NotFound = () => (
  <Screen
    title="We cannot find that page"
    parent="/"
    actions={
      <Button block href="/">
        Go to your family
      </Button>
    }
  >
    <IllustrationSlot name="not-found" />
    <p>The link may be old or copied badly. Your family is safe.</p>
  </Screen>
)
