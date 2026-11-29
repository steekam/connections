import { Screen } from '../shell/screen'
import { Button } from '../ui/button'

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
    <p>The link may be old or copied badly. Your family is safe.</p>
  </Screen>
)
