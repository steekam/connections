// First: the Trusted Types policy must exist before any template is parsed.
import './pwa/trusted-types'
import { render } from '@solidjs/web'
import './ui/base.css'
import './ui/components.css'
import './shell/shell.css'
import './screens/screens.css'
import { App } from './app'
import { ASK_THEIR_SIDE } from './config'
import { watchInstallPrompt } from './pwa/install'
import { registerServiceWorker } from './pwa/register'
import { initFamily } from './state/family'
import { watchErrors } from './support/errors'
import { timing } from './support/telemetry'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

watchErrors()
watchInstallPrompt()
void initFamily().then(() => timing('start_to_interactive', performance.now()))
render(() => <App />, root)
// A relative answering "Ask for their side" is only visiting: nothing is installed in their browser.
if (!(ASK_THEIR_SIDE && window.location.pathname === '/f')) void registerServiceWorker()
