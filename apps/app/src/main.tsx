// First: the Trusted Types policy must exist before any template is parsed.
import './pwa/trusted-types'
import { render } from '@solidjs/web'
import './ui/base.css'
import './ui/components.css'
import './shell/shell.css'
import './screens/screens.css'
import { App } from './app'
import { watchInstallPrompt } from './pwa/install'
import { registerServiceWorker } from './pwa/register'
import { initFamily } from './state/family'
import { watchErrors } from './support/errors'
import { track } from './support/telemetry'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

watchErrors()
watchInstallPrompt()
void initFamily().then(() =>
  track({ event: 'timing', name: 'boot', ms: Math.round(performance.now() / 100) * 100 }),
)
render(() => <App />, root)
void registerServiceWorker()
