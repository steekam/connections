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

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

watchInstallPrompt()
void initFamily()
render(() => <App />, root)
void registerServiceWorker()
