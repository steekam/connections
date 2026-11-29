import { createRouter, type RouteDefinition } from '@solidjs/router'
import { lazy, Loading, type ParentProps } from 'solid-js'
import { FamilyList, FamilyTab } from './screens/family'
import { Home } from './screens/home'
import { NotFound } from './screens/not-found'
import { Placeholder } from './screens/placeholder'
import { screens } from './screens/registry'
import { Search } from './screens/search'
import { Welcome } from './screens/welcome'
import { WritingSettings } from './screens/writing-settings'
import { trackNavigation } from './shell/history'
import { Toasts } from './ui/toast'

const routes: RouteDefinition[] = [
  { path: '/', component: Home },
  { path: '/welcome', component: Welcome },
  { path: '/family', component: FamilyTab },
  { path: '/family/list', component: FamilyList },
  { path: '/search', component: Search },
  { path: '/me/text-size', component: WritingSettings },
  { path: '/kit', component: lazy(() => import('./screens/kit')) },
  ...screens.map((spec) => ({ path: spec.path, component: () => <Placeholder spec={spec} /> })),
  { path: '*rest', component: NotFound },
]

const Router = createRouter({ routes })

const Root = (props: ParentProps) => {
  trackNavigation()
  return (
    <>
      <Loading>{props.children}</Loading>
      <Toasts />
    </>
  )
}

export const App = () => <Router>{(props) => <Root>{props.children}</Root>}</Router>
