import { expect, test } from 'vitest'
import { familyMenu, screens, type Params } from '../src/screens/registry'

// The routes app.tsx adds beside the placeholders.
const built = [
  '/',
  '/welcome',
  '/first-person',
  '/family',
  '/family/list',
  '/family/tree',
  '/family/add',
  '/family/person/:personId',
  '/search',
  '/connections/finder',
  '/connections/couple',
  '/me/text-size',
  '/me/removed',
  '/kit',
  '/sign-up',
  '/sign-in',
  '/recovery-kit',
  '/recover',
  '/me',
  '/family/share',
  '/family/access',
  '/j',
]
const routes = [...built, ...screens.map((screen) => screen.path)].map(
  (path) => new RegExp(`^${path.replace(/:\w+/g, '[^/]+')}$`),
)
const params: Params = { personId: 'njoroge' }
const resolve = (href: string | ((params: Params) => string)) =>
  typeof href === 'function' ? href(params) : href

test('each screen has its own address', () => {
  const paths = screens.map((screen) => screen.path)
  expect(new Set(paths).size).toBe(paths.length)
})

test('no screen links to a page that does not exist', () => {
  const links = screens.flatMap((screen) => {
    const own = typeof screen.links === 'function' ? screen.links(params) : (screen.links ?? [])
    return [
      resolve(screen.parent),
      resolve(screen.primary.href),
      ...(screen.secondary ? [resolve(screen.secondary.href)] : []),
      ...own.map((link) => link.href),
    ]
  })
  const missing = [...links, ...familyMenu.map((item) => item.href)].filter(
    (href) => !routes.some((route) => route.test(href)),
  )
  expect(missing).toEqual([])
})
