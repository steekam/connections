import { render } from '@solidjs/web'
import './ui/base.css'
import './ui/components.css'
import './shell/shell.css'
import './screens/screens.css'
import { App } from './app'
import { watchInstallPrompt } from './pwa/install'
import { registerServiceWorker } from './pwa/register'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

watchInstallPrompt()
render(() => <App />, root)
registerServiceWorker()
