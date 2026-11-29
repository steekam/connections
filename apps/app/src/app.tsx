import { createRouter, type RouteDefinition } from '@solidjs/router'
import { lazy, Loading, Show, type ParentProps } from 'solid-js'
import { AddRelative, AddRelativeChooser } from './screens/add-relative'
import { AddUnlinked, FirstPerson } from './screens/add-person'
import { AddSomeone } from './screens/add-someone'
import { Check } from './screens/check'
import { EditPerson } from './screens/edit-person'
import { FamilyTab, TreeScreen } from './screens/family'
import { Home } from './screens/home'
import { LinkExisting } from './screens/link-existing'
import { LinkEdit, Links } from './screens/links'
import { SimpleList } from './screens/list'
import { NotFound } from './screens/not-found'
import { NotePage } from './screens/note'
import { PersonPage } from './screens/person'
import { Placeholder } from './screens/placeholder'
import { screens } from './screens/registry'
import { Removed } from './screens/removed'
import { Search } from './screens/search'
import { Welcome } from './screens/welcome'
import { WritingSettings } from './screens/writing-settings'
import { trackNavigation } from './shell/history'
import { status } from './state/family'
import { IllustrationSlot } from './ui/illustration'
import { Toasts } from './ui/toast'

const person = '/family/person/:personId'

const routes: RouteDefinition[] = [
  { path: '/', component: Home },
  { path: '/welcome', component: Welcome },
  { path: '/first-person', component: FirstPerson },
  { path: '/family', component: FamilyTab },
  { path: '/family/list', component: SimpleList },
  { path: '/family/list/:personId', component: SimpleList },
  { path: '/family/tree', component: TreeScreen },
  { path: '/family/tree/:personId', component: TreeScreen },
  { path: '/family/add', component: AddSomeone },
  { path: '/family/add/new', component: AddUnlinked },
  { path: '/family/check', component: Check },
  { path: person, component: PersonPage },
  { path: `${person}/edit`, component: EditPerson },
  { path: `${person}/add-relative`, component: AddRelativeChooser },
  { path: `${person}/add/:relative`, component: AddRelative },
  { path: `${person}/relationship`, component: LinkExisting },
  { path: `${person}/links`, component: Links },
  { path: `${person}/links/:linkId`, component: LinkEdit },
  { path: `${person}/note`, component: NotePage },
  { path: `${person}/note/:noteId`, component: NotePage },
  { path: '/search', component: Search },
  { path: '/connections/finder', component: lazy(() => import('./screens/relations/finder')) },
  { path: '/connections/couple', component: lazy(() => import('./screens/relations/couple')) },
  { path: '/me/text-size', component: WritingSettings },
  { path: '/me/removed', component: Removed },
  { path: '/kit', component: lazy(() => import('./screens/kit')) },
  ...screens.map((spec) => ({ path: spec.path, component: () => <Placeholder spec={spec} /> })),
  { path: '*rest', component: NotFound },
]

const Router = createRouter({ routes })

const CannotOpen = () => (
  <main class="cannot-open">
    <IllustrationSlot name="not-found" />
    <h1>Tawi cannot open your family</h1>
    <p>This browser is not letting Tawi keep anything. Close private browsing and try again.</p>
  </main>
)

const Root = (props: ParentProps) => {
  trackNavigation()
  return (
    <>
      <Show when={status() !== 'loading'}>
        <Show when={status() === 'ready'} fallback={<CannotOpen />}>
          <Loading>{props.children}</Loading>
        </Show>
      </Show>
      <Toasts />
    </>
  )
}

export const App = () => <Router>{(props) => <Root>{props.children}</Root>}</Router>
