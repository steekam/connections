// Every screen in docs/product/screens.md that is not built yet. WP-11/12/13 and later replace
// an entry with a real component in app.tsx and delete it here.
import type { TabId } from '../shell/tab-bar'
import type { IllustrationName } from '../ui/illustration'
import { family, personName, suggestion } from '../data/sample'

export type Params = Record<string, string | undefined>
export type Link = { href: string; title: string; detail?: string }
type Action = { label: string; href: string | ((params: Params) => string) }

export type ScreenSpec = {
  /** Number in screens.md's inventory, when the screen has one. */
  spec?: string
  path: string
  title: string | ((params: Params) => string)
  crumbs?: string[]
  parent: string | ((params: Params) => string)
  tab?: TabId
  /** What the person will do here, in plain words. */
  purpose: string
  links?: Link[] | ((params: Params) => Link[])
  primary: Action
  secondary?: Action
  /** Set on screens that can be empty. */
  illustration?: IllustrationName
}

const person = (params: Params) => `/family/person/${params.personId}`
const inFamily = [family.name]
const inConnections = ['Connections']
const inSettings = ['Me']

export const familyMenu = [
  { label: 'Share this tree', href: '/family/share' },
  { label: 'Who can see this', href: '/family/access' },
  { label: 'Print', href: '/family/print' },
  { label: 'Switch family', href: '/family/switch' },
]

export const screens: ScreenSpec[] = [
  {
    spec: '1',
    path: '/welcome/who',
    title: 'Who is this for?',
    parent: '/welcome',
    purpose: 'Are you setting this up for yourself, or helping someone else?',
    primary: { label: 'It is for me', href: '/sign-up' },
    secondary: { label: 'I am helping someone', href: '/sign-up' },
  },
  {
    spec: '2',
    path: '/sign-up',
    title: 'Create your account',
    parent: '/welcome',
    purpose: 'Give your name, then use your fingerprint or face to lock your family.',
    primary: { label: 'Create my account', href: '/recovery-kit' },
    secondary: { label: 'I already have an account', href: '/sign-in' },
  },
  {
    path: '/sign-in',
    title: 'Sign in',
    parent: '/welcome',
    purpose: 'Open your family with your fingerprint, face or password.',
    primary: { label: 'Sign in', href: '/' },
    secondary: { label: 'I cannot get in', href: '/recover' },
  },
  {
    spec: '3',
    path: '/recovery-kit',
    title: 'Make your recovery page',
    parent: '/',
    purpose:
      'Your family is locked so well that we cannot open it. If you lose this phone, this page is the way back in.',
    primary: { label: 'Make my recovery page', href: '/first-person' },
    secondary: { label: 'Remind me later', href: '/' },
  },
  {
    path: '/first-person',
    illustration: 'empty-family',
    title: 'Let’s start with you',
    parent: '/recovery-kit',
    purpose: 'Type your name the way your family says it. Then add your parents and children.',
    primary: { label: 'Next', href: '/' },
  },
  {
    spec: '5',
    path: '/family/tree',
    title: family.name,
    parent: '/',
    tab: 'family',
    purpose: 'See the shape of your family. Tap a person to open their page.',
    primary: { label: 'Add someone', href: '/family/add' },
    secondary: { label: 'Show as a list', href: '/family/list' },
  },
  {
    spec: '8',
    path: '/family/add',
    title: 'Add someone',
    crumbs: inFamily,
    parent: '/family',
    tab: 'family',
    purpose: 'A first name is enough. Everything else can come later.',
    primary: { label: 'Save', href: '/family' },
  },
  {
    spec: '7',
    path: '/family/person/:personId',
    title: (params) => personName(params.personId),
    crumbs: inFamily,
    parent: '/family',
    tab: 'family',
    purpose: 'Everything about this person: dates, places, relatives and notes.',
    links: (params) => [
      { href: `${person(params)}/edit`, title: 'Change their details' },
      { href: `${person(params)}/relationship`, title: 'Link to someone already here' },
      { href: '/connections/matches/sample', title: 'Is this the same person as someone else?' },
    ],
    primary: { label: 'Add a relative', href: (params) => `${person(params)}/add-relative` },
  },
  {
    spec: '8',
    path: '/family/person/:personId/edit',
    title: (params) => `Change ${personName(params.personId)}`,
    crumbs: inFamily,
    parent: person,
    tab: 'family',
    purpose: 'Change names, dates and places. You can undo any change.',
    primary: { label: 'Save', href: person },
  },
  {
    path: '/family/person/:personId/add-relative',
    title: (params) => `Add a relative of ${personName(params.personId)}`,
    crumbs: inFamily,
    parent: person,
    tab: 'family',
    purpose: 'Who would you like to add?',
    links: [
      { href: '/family/add', title: 'A parent' },
      { href: '/family/add', title: 'A husband, wife or partner' },
      { href: '/family/add', title: 'A child' },
      { href: '/family/add', title: 'A brother or sister' },
    ],
    primary: { label: 'Done', href: person },
  },
  {
    spec: '9',
    path: '/family/person/:personId/relationship',
    title: 'Link two people',
    crumbs: inFamily,
    parent: person,
    tab: 'family',
    purpose: 'Choose a husband, wife, parent or child who is already in your family.',
    primary: { label: 'Link them', href: person },
  },
  {
    spec: '10',
    path: '/family/review',
    illustration: 'nothing-waiting',
    title: `${suggestion.from} suggested ${suggestion.count} changes`,
    crumbs: inFamily,
    parent: '/',
    tab: 'family',
    purpose: 'Say yes or no to each change. Nothing changes until you do.',
    primary: { label: 'Add the ones I said yes to', href: '/' },
  },
  {
    spec: '13',
    path: '/family/share',
    title: 'Share this family',
    crumbs: inFamily,
    parent: '/family',
    tab: 'family',
    purpose: 'Choose who can see your family, and what they can do.',
    primary: { label: 'Send invite', href: '/family/access' },
    secondary: { label: 'Who can see this', href: '/family/access' },
  },
  {
    spec: '14',
    path: '/invite/:token',
    title: 'You are invited',
    parent: '/welcome',
    purpose: 'A relative has shared their family with you. Check it is the person you expected.',
    primary: { label: 'Open the family', href: '/' },
  },
  {
    spec: '15',
    path: '/family/access',
    title: 'Who can see this',
    crumbs: inFamily,
    parent: '/family',
    tab: 'family',
    purpose: 'See everyone you have shared with, and stop sharing whenever you like.',
    primary: { label: 'Share with a relative', href: '/family/share' },
  },
  {
    path: '/family/switch',
    title: 'Switch family',
    parent: '/family',
    tab: 'family',
    purpose: 'Choose which family to look at.',
    primary: { label: 'Open the family', href: '/family' },
  },
  {
    spec: '19',
    path: '/family/print',
    title: 'Print your family',
    crumbs: inFamily,
    parent: '/family',
    tab: 'family',
    purpose: 'Make a wall chart or a family book on this phone.',
    links: [
      { href: '/family/print/wall-chart', title: 'Wall chart' },
      { href: '/family/print/flipbook', title: 'Family book', detail: 'One family on each page' },
    ],
    primary: { label: 'Choose the wall chart', href: '/family/print/wall-chart' },
  },
  {
    spec: '19',
    path: '/family/print/:templateId',
    title: 'Check before printing',
    crumbs: inFamily,
    parent: '/family/print',
    tab: 'family',
    purpose: 'Look it over, choose the paper size, then save it.',
    primary: { label: 'Save PDF', href: '/family' },
  },
  {
    path: '/connections',
    title: 'Connections',
    parent: '/',
    tab: 'connections',
    purpose: 'Find how you are related to people in families shared with you.',
    links: [
      { href: '/connections/matches', title: 'Possible matches' },
      { href: '/connections/approvals', title: 'Waiting for you' },
      { href: '/connections/groups', title: 'Groups', detail: 'Church, clan and friends' },
      { href: '/connections/shared', title: 'Shared with me' },
    ],
    primary: { label: 'How are we related?', href: '/connections/finder' },
  },
  {
    spec: '16',
    path: '/connections/groups',
    illustration: 'empty-family',
    title: 'Groups',
    crumbs: inConnections,
    parent: '/connections',
    tab: 'connections',
    purpose: 'Groups let a church, clan or friends find how they are related.',
    links: [{ href: '/connections/groups/sample', title: 'St. Peter’s Guild' }],
    primary: { label: 'Create a group', href: '/connections/groups/sample' },
    secondary: { label: 'Join with a link', href: '/group/sample' },
  },
  {
    spec: '16',
    path: '/connections/groups/:groupId',
    title: 'St. Peter’s Guild',
    crumbs: [...inConnections, 'Groups'],
    parent: '/connections/groups',
    tab: 'connections',
    purpose: 'See who is in this group and which families they have shared.',
    primary: { label: 'Share my family with this group', href: '/family/share' },
  },
  {
    spec: '16',
    path: '/group/:token',
    title: 'Join a group',
    parent: '/welcome',
    purpose: 'You have a link to join a group.',
    primary: { label: 'Join the group', href: '/connections/groups/sample' },
  },
  {
    spec: '17',
    path: '/connections/finder',
    title: 'How are we related?',
    crumbs: inConnections,
    parent: '/',
    tab: 'connections',
    purpose: 'Choose two people. Tawi shows how they are connected.',
    primary: { label: 'Check', href: '/connections' },
  },
  {
    spec: '18',
    path: '/connections/matches',
    illustration: 'nothing-waiting',
    title: 'Possible matches',
    crumbs: inConnections,
    parent: '/connections',
    tab: 'connections',
    purpose: 'People who may appear in two families.',
    primary: { label: 'Check the first one', href: '/connections/matches/sample' },
  },
  {
    spec: '18',
    path: '/connections/matches/:matchId',
    title: 'Is this the same person?',
    crumbs: inConnections,
    parent: '/connections/matches',
    tab: 'connections',
    purpose: 'Compare the two records side by side.',
    primary: { label: 'Same person', href: '/connections/matches' },
    secondary: { label: 'Not the same', href: '/connections/matches' },
  },
  {
    spec: '18a',
    path: '/connections/approvals',
    illustration: 'nothing-waiting',
    title: 'Waiting for you',
    crumbs: inConnections,
    parent: '/connections',
    tab: 'connections',
    purpose: 'Links that relatives ask you to approve.',
    primary: { label: 'Open the first one', href: '/connections/approvals/sample' },
  },
  {
    spec: '18a',
    path: '/connections/approvals/:proposalId',
    title: 'Is this the same person?',
    crumbs: inConnections,
    parent: '/connections/approvals',
    tab: 'connections',
    purpose: 'A relative thinks two records are one person. Nothing changes until you say yes.',
    primary: { label: 'Yes, same person', href: '/connections/approvals' },
    secondary: { label: 'Ask me later', href: '/connections/approvals' },
  },
  {
    path: '/connections/shared',
    illustration: 'no-shared',
    title: 'Shared with me',
    crumbs: inConnections,
    parent: '/connections',
    tab: 'connections',
    purpose: 'Families that others have shared with you.',
    primary: { label: 'Back to connections', href: '/connections' },
  },
  {
    spec: '20',
    path: '/me',
    title: 'Me',
    parent: '/',
    tab: 'me',
    purpose: 'Your settings.',
    links: [
      { href: '/me/profile', title: 'My name' },
      { href: '/me/text-size', title: 'Writing size and simple mode' },
      { href: '/me/security', title: 'Security and recovery page' },
      { href: '/me/devices', title: 'My phones' },
      { href: '/me/removed', title: 'Recently removed' },
      { href: '/me/export', title: 'Save a backup' },
      { href: '/me/delete', title: 'Delete my account' },
    ],
    primary: { label: 'Done', href: '/' },
  },
  ...(
    [
      ['profile', 'My name', 'Change how your name appears to relatives.'],
      ['security', 'Security and recovery page', 'Check your recovery page and passwords.'],
      ['devices', 'My phones', 'See which phones can open your family.'],
      ['removed', 'Recently removed', 'Bring back anything removed in the last 30 days.'],
      ['export', 'Save a backup', 'Save a locked copy to keep somewhere safe.'],
      ['delete', 'Delete my account', 'Remove your account and your family from Tawi.'],
    ] as const
  ).map(([slug, title, purpose]): ScreenSpec => ({
    spec: '20',
    path: `/me/${slug}`,
    title,
    crumbs: inSettings,
    parent: '/me',
    tab: 'me',
    purpose,
    primary: { label: 'Back to settings', href: '/me' },
  })),
  {
    spec: '21',
    path: '/recover',
    title: 'Get back in',
    parent: '/sign-in',
    purpose: 'We cannot reset this for you, because we never have your key. Choose another way.',
    links: [
      { href: '/sign-in', title: 'Use my recovery page' },
      { href: '/sign-in', title: 'Ask my trusted relatives' },
    ],
    primary: { label: 'Use my other phone', href: '/sign-in' },
  },
]
