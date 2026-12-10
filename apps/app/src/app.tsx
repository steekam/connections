import { createRouter, useLocation, useNavigate, type RouteDefinition } from '@solidjs/router'
import { createEffect, Errored, lazy, Loading, Show, type ParentProps } from 'solid-js'
import { ASK_THEIR_SIDE, TRUSTED_RECOVERY } from './config'
import { NotFound } from './screens/not-found'
import { trackNavigation } from './shell/history'
import { deviceRecord, status } from './state/family'
import { saveStatus } from './state/save-status'
import { importTries, retryImport } from './support/retry-import'
import { arriveAt, screenTemplate } from './support/screen-name'
import { reportModuleLoadFailed, trackScreen } from './support/telemetry'
import { Button } from './ui/button'
import { IllustrationSlot } from './ui/illustration'
import { Toasts } from './ui/toast'

type LoadScreen = Parameters<typeof lazy>[0]

const lazyScreen = (load: LoadScreen) =>
  lazy(() =>
    retryImport(load).catch((error: unknown) => {
      reportModuleLoadFailed(screenTemplate(location.pathname), importTries)
      throw error
    }),
  )

/** Only an account the server holds a copy for, or one that helps somebody, has anything to ask. */
const worthAsking = () => {
  if (!TRUSTED_RECOVERY) return false
  const trusted = deviceRecord()?.trusted
  return (
    saveStatus() === 'everywhere' ||
    (trusted?.held?.length ?? 0) > 0 ||
    Object.keys(trusted?.owners ?? {}).length > 0
  )
}

/** Screens about a family: a visitor with no account is sent to the welcome page instead. */
const NEEDS_ACCOUNT = /^\/($|family|search|connections|first-person)/

/** The ways back in: a locked phone may open these, and they never read the family. */
const OPEN_WHEN_LOCKED = /^\/(recover(\/page)?|link-phone)$/

/** An "Ask for their side" link: for a relative, whatever this browser holds. */
const isPublic = (pathname: string) => ASK_THEIR_SIDE && pathname === '/f'

const person = '/family/person/:personId'
const addRelative = () => import('./screens/add-relative')
const signIn = () => import('./screens/account/sign-in')
const backup = () => import('./screens/account/backup')
const share = lazyScreen(() => import('./screens/sharing/share'))
const Unlock = lazyScreen(() => import('./screens/account/unlock'))
const RecoveryNotice = lazyScreen(() => import('./screens/account/recovery-notice'))
const people = () => import('./screens/account/people')
const helping = () => import('./screens/account/helping')
const recoverPeople = () => import('./screens/account/recover-people')
const family = () => import('./screens/family')
const FamilyTab = lazyScreen(() => family().then((m) => ({ default: m.FamilyTab })))
const TreeScreen = lazyScreen(() => family().then((m) => ({ default: m.TreeScreen })))
const Home = lazyScreen(() => import('./screens/home').then((m) => ({ default: m.Home })))
const PersonPage = lazyScreen(() =>
  import('./screens/person').then((m) => ({ default: m.PersonPage })),
)
const Me = lazyScreen(() => import('./screens/me').then((m) => ({ default: m.Me })))
const Welcome = lazyScreen(() => import('./screens/welcome').then((m) => ({ default: m.Welcome })))
const AddUnlinked = lazyScreen(() =>
  import('./screens/add-person').then((m) => ({ default: m.AddUnlinked })),
)
const FirstPerson = lazyScreen(() =>
  import('./screens/add-person').then((m) => ({ default: m.FirstPerson })),
)
const AddSomeone = lazyScreen(() =>
  import('./screens/add-someone').then((m) => ({ default: m.AddSomeone })),
)
const LinkExisting = lazyScreen(() =>
  import('./screens/link-existing').then((m) => ({ default: m.LinkExisting })),
)
const LinkEdit = lazyScreen(() => import('./screens/links').then((m) => ({ default: m.LinkEdit })))
const Links = lazyScreen(() => import('./screens/links').then((m) => ({ default: m.Links })))
const SimpleList = lazyScreen(() =>
  import('./screens/list').then((m) => ({ default: m.SimpleList })),
)
const NotePage = lazyScreen(() => import('./screens/note').then((m) => ({ default: m.NotePage })))
const Removed = lazyScreen(() => import('./screens/removed').then((m) => ({ default: m.Removed })))
const Search = lazyScreen(() => import('./screens/search').then((m) => ({ default: m.Search })))
const WritingSettings = lazyScreen(() =>
  import('./screens/writing-settings').then((m) => ({ default: m.WritingSettings })),
)

const routes: RouteDefinition[] = [
  // Trusted-relative recovery: not offered unless the build turns it on (config.ts).
  ...(TRUSTED_RECOVERY
    ? [
        {
          path: '/recover/people',
          component: lazyScreen(() => recoverPeople().then((m) => ({ default: m.AskTrusted }))),
        },
        {
          path: '/recover/people/waiting',
          component: lazyScreen(() => recoverPeople().then((m) => ({ default: m.WaitForTrusted }))),
        },
        { path: '/me/people', component: lazyScreen(() => people()) },
        {
          path: '/me/people/add',
          component: lazyScreen(() => people().then((m) => ({ default: m.AddPerson }))),
        },
        { path: '/h', component: lazyScreen(() => import('./screens/account/helper-link')) },
        { path: '/helping', component: lazyScreen(() => helping()) },
        {
          path: '/helping/:requestId',
          component: lazyScreen(() => helping().then((m) => ({ default: m.HelpRequest }))),
        },
      ]
    : []),
  ...(ASK_THEIR_SIDE
    ? [
        { path: '/f', component: lazyScreen(() => import('./screens/sharing/their-side')) },
        {
          path: '/family/suggestions',
          component: lazyScreen(() => import('./screens/sharing/review-suggestions')),
        },
      ]
    : []),
  { path: '/', component: Home },
  { path: '/sign-up', component: lazyScreen(() => import('./screens/account/sign-up')) },
  { path: '/sign-in', component: lazyScreen(() => import('./screens/account/sign-in')) },
  { path: '/recover', component: lazyScreen(() => signIn().then((m) => ({ default: m.Recover }))) },
  {
    path: '/recover/page',
    component: lazyScreen(() => signIn().then((m) => ({ default: m.RecoverWithPage }))),
  },
  { path: '/link-phone', component: lazyScreen(() => import('./screens/account/link-phone')) },
  { path: '/recovery-kit', component: lazyScreen(() => import('./screens/account/recovery-page')) },
  { path: '/me', component: Me },
  { path: '/me/security', component: Me },
  { path: '/me/ways', component: lazyScreen(() => import('./screens/account/ways')) },
  { path: '/me/add-phone', component: lazyScreen(() => import('./screens/account/add-phone')) },
  { path: '/me/devices', component: lazyScreen(() => import('./screens/account/phones')) },
  {
    path: '/me/export',
    component: lazyScreen(() => backup().then((m) => ({ default: m.SaveBackup }))),
  },
  {
    path: '/me/restore',
    component: lazyScreen(() => backup().then((m) => ({ default: m.RestoreBackup }))),
  },
  { path: '/welcome', component: Welcome },
  { path: '/j', component: lazyScreen(() => import('./screens/sharing/join')) },
  { path: '/family/share', component: share },
  { path: '/family/access', component: share },
  { path: '/first-person', component: FirstPerson },
  { path: '/family', component: FamilyTab },
  { path: '/family/list', component: SimpleList },
  { path: '/family/list/:personId', component: SimpleList },
  { path: '/family/tree', component: TreeScreen },
  { path: '/family/tree/:personId', component: TreeScreen },
  { path: '/family/add', component: AddSomeone },
  { path: '/family/add/new', component: AddUnlinked },
  {
    path: '/family/check',
    component: lazyScreen(() => import('./screens/check').then((m) => ({ default: m.Check }))),
  },
  { path: person, component: PersonPage },
  {
    path: `${person}/edit`,
    component: lazyScreen(() =>
      import('./screens/edit-person').then((m) => ({ default: m.EditPerson })),
    ),
  },
  {
    path: `${person}/add-relative`,
    component: lazyScreen(() => addRelative().then((m) => ({ default: m.AddRelativeChooser }))),
  },
  {
    path: `${person}/add/:relative`,
    component: lazyScreen(() => addRelative().then((m) => ({ default: m.AddRelative }))),
  },
  { path: `${person}/relationship`, component: LinkExisting },
  { path: `${person}/links`, component: Links },
  { path: `${person}/links/:linkId`, component: LinkEdit },
  { path: `${person}/note`, component: NotePage },
  { path: `${person}/note/:noteId`, component: NotePage },
  { path: '/search', component: Search },
  {
    path: '/connections',
    component: lazyScreen(() =>
      import('./screens/connections').then((m) => ({ default: m.Connections })),
    ),
  },
  {
    path: '/connections/finder',
    component: lazyScreen(() => import('./screens/relations/finder')),
  },
  {
    path: '/connections/couple',
    component: lazyScreen(() => import('./screens/relations/couple')),
  },
  {
    path: '/connections/families',
    component: lazyScreen(() =>
      import('./screens/cross/families').then((m) => ({ default: m.OtherFamilies })),
    ),
  },
  {
    path: '/connections/matches',
    component: lazyScreen(() =>
      import('./screens/cross/matches').then((m) => ({ default: m.PossibleMatches })),
    ),
  },
  {
    path: '/connections/matches/compare',
    component: lazyScreen(() =>
      import('./screens/cross/compare').then((m) => ({ default: m.ComparePeople })),
    ),
  },
  {
    path: '/connections/approvals',
    component: lazyScreen(() =>
      import('./screens/cross/approvals').then((m) => ({ default: m.Approvals })),
    ),
  },
  {
    path: '/connections/links',
    component: lazyScreen(() =>
      import('./screens/cross/links').then((m) => ({ default: m.LinkStatus })),
    ),
  },
  { path: '/me/text-size', component: WritingSettings },
  { path: '/me/removed', component: Removed },
  { path: '/me/privacy', component: lazyScreen(() => import('./screens/privacy')) },
  { path: '/me/activity', component: lazyScreen(() => import('./screens/activity')) },
  { path: '/feedback', component: lazyScreen(() => import('./screens/feedback')) },
  { path: '/kit', component: lazyScreen(() => import('./screens/kit')) },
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

const CannotLoad = () => (
  <main class="cannot-open">
    <IllustrationSlot name="not-found" />
    <h1>This page did not load</h1>
    <p>The connection may have dropped. Your family is safe on this phone.</p>
    <Button onClick={() => location.reload()}>Try again</Button>
  </main>
)

const Root = (props: ParentProps) => {
  trackNavigation()
  const location = useLocation()
  const navigate = useNavigate()
  createEffect(
    () => status() === 'new' && NEEDS_ACCOUNT.test(location.pathname),
    (visitor) => {
      if (visitor) navigate('/welcome', { replace: true })
    },
  )
  createEffect(
    () => location.pathname,
    (pathname) => {
      const screen = arriveAt(pathname)
      if (screen) trackScreen(screen)
    },
  )
  return (
    <>
      <Show when={status() !== 'loading' || isPublic(location.pathname)}>
        <Show when={status() !== 'failed' || isPublic(location.pathname)} fallback={<CannotOpen />}>
          <Errored fallback={() => <CannotLoad />}>
            <Loading>
              <Show
                when={
                  status() !== 'locked' ||
                  OPEN_WHEN_LOCKED.test(location.pathname) ||
                  isPublic(location.pathname)
                }
                fallback={<Unlock />}
              >
                <Show when={TRUSTED_RECOVERY && status() === 'ready' && worthAsking()}>
                  <Errored fallback={() => null}>
                    <Loading>
                      <RecoveryNotice />
                    </Loading>
                  </Errored>
                </Show>
                {props.children}
              </Show>
            </Loading>
          </Errored>
        </Show>
      </Show>
      <Toasts />
    </>
  )
}

export const App = () => <Router>{(props) => <Root>{props.children}</Root>}</Router>
