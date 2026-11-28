import { Hono } from 'hono'

export type Env = {
  ASSETS: Fetcher
}

export const hello = (): string => 'hello from @connections/api'

const app = new Hono<{ Bindings: Env }>()

app.get('/api/health', (c) => c.json({ ok: true }))

app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404))

app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

export default app
