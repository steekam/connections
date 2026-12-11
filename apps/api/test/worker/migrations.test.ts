import { env } from 'cloudflare:workers'
import { expect, test } from 'vitest'

// data-schema.md §3.1
const expectedTables = [
  'account_emails',
  'account_identities',
  'account_vaults',
  'accounts',
  'alert_state',
  'auth_failures',
  'blobs',
  'device_certificates',
  'device_pairings',
  'devices',
  'feedback',
  'form_answers',
  'form_links',
  'form_photos',
  'group_key_wraps',
  'group_members',
  'groups',
  'helper_invites',
  'invite_redemptions',
  'invites',
  'membership_log',
  'passkeys',
  'password_logins',
  'recovery_cancellations',
  'recovery_kits',
  'recovery_requests',
  'recovery_responses',
  'recovery_sets',
  'recovery_shares',
  'sessions',
  'tree_group_grants',
  'tree_key_wraps',
  'tree_keyrings',
  'tree_members',
  'trees',
  'webauthn_challenges',
]

const tables = async () =>
  (
    await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name != 'd1_migrations' ORDER BY name",
    ).all<{ name: string }>()
  ).results.map((row) => row.name)

test('the migrations create every server table and nothing else', async () => {
  expect(await tables()).toEqual(expectedTables)
})

test('foreign keys are consistent', async () => {
  const { results } = await env.DB.prepare('PRAGMA foreign_key_check').all()
  expect(results).toEqual([])
})

test('no column can hold readable tree content or contact details', async () => {
  const forbidden = /(^|_)(name|title|email|phone|place|date|note|display)(_|$)/
  for (const table of await tables()) {
    const { results } = await env.DB.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>()
    // The one exception: the address for security notices (brief 28).
    if (table === 'account_emails') continue
    for (const { name } of results) expect(`${table}.${name}`).not.toMatch(forbidden)
  }
})
