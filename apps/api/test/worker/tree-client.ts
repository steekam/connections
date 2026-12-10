// Phones that make trees and share them through the real routes, with real signatures.
import {
  encodeLogBody,
  logSigningMessage,
  type LogEvent,
} from '../../../../packages/crypto/src/log-wire'
import {
  GENESIS_PREV_HASH,
  logEntryHash,
  type ChainPosition,
  type EnvelopeKind,
} from '@tawi/crypto/wire'
import type { AccountId, DeviceId } from '@tawi/api-contract'
import { expect } from 'vitest'
import { b64url, newId } from './helpers'
import { browser, certificate, concat, passwordLogin, random, signingKey } from './soft-client'

export const user = async () => {
  const accountId = newId() as AccountId
  const deviceId = newId() as DeviceId
  const identity = await signingKey()
  const device = await signingKey()
  const boxPk = random(32)
  const cert = await certificate(identity, accountId, deviceId, device.publicKey)
  const phone = browser()
  const created = await phone.call('POST', '/api/accounts', {
    id: accountId,
    signPk: b64url(identity.publicKey),
    boxPk: b64url(boxPk),
    keyBundle: b64url(random(120)),
    device: { id: deviceId, signPk: b64url(device.publicKey), certificate: b64url(cert) },
    password: passwordLogin(`${accountId}@example.org`),
  })
  expect(created.status).toBe(201)
  return {
    accountId,
    deviceId,
    identity,
    device,
    boxPk,
    cert,
    phone,
    chains: new Map<EnvelopeKind, ChainPosition>(),
  }
}
export type User = Awaited<ReturnType<typeof user>>

// --- The membership log ------------------------------------------------------------------------

export const commitments = {
  commitment: new Uint8Array(32).fill(1),
  detailsCommitment: new Uint8Array(32).fill(2),
}

export const subject = (who: User) => ({
  accountId: who.accountId,
  signPublicKey: who.identity.publicKey,
  boxPublicKey: who.boxPk,
})

export const wraps = (who: User, details = true) =>
  (details ? ['main', 'details'] : ['main']).map((scope) => ({
    recipientKind: 'account',
    recipientId: who.accountId,
    scope,
    wrappedKey: b64url(random(80)),
  }))

export const newTree = async (owner: User) => {
  const treeId = newId()
  const entries: Uint8Array[] = []
  const entry = async (signer: User, event: LogEvent): Promise<Uint8Array> => {
    const last = entries.at(-1)
    const body = encodeLogBody({
      treeId,
      seq: entries.length,
      prevHash: last ? await logEntryHash(last) : GENESIS_PREV_HASH,
      at: Date.now(),
      certificate: signer.cert,
      event,
    })
    return concat(body, await signer.device.sign(logSigningMessage(body)))
  }
  const genesis = await entry(owner, { type: 'tree-created', ...subject(owner), ...commitments })
  const created = await owner.phone.call('POST', '/api/trees', {
    id: treeId,
    keyWraps: wraps(owner),
    logEntry: b64url(genesis),
  })
  expect(created.status).toBe(201)
  entries.push(genesis)
  return { treeId, entries, entry }
}
export type Tree = Awaited<ReturnType<typeof newTree>>

// --- Invites -----------------------------------------------------------------------------------

export const invite = async (
  owner: User,
  tree: Tree,
  role: string,
  expiresAt = Date.now() + 86_400_000,
) => {
  const id = newId()
  const proof = random(32)
  const proofHash = new Uint8Array(await crypto.subtle.digest('SHA-256', proof))
  const response = await owner.phone.call('POST', '/api/invites', {
    id,
    targetKind: 'tree',
    targetId: tree.treeId,
    role,
    proofHash: b64url(proofHash),
    sealedPayload: b64url(random(200)),
    mode: 'join',
    expiresAt,
  })
  return { id, proof: b64url(proof), status: response.status }
}

export const redeem = (who: User, made: { id: string; proof: string }, signature?: string) =>
  who.phone.call('POST', `/api/invites/${made.id}/redemptions`, {
    proof: made.proof,
    bindingMac: b64url(random(32)),
    ...(signature ? { signature } : {}),
  })

export const approval = async (
  owner: User,
  tree: Tree,
  who: User,
  role: 'owner' | 'editor' | 'viewer',
  epoch = 1,
) => {
  const details = role !== 'viewer'
  const logEntry = await tree.entry(owner, {
    type: 'member-added',
    ...subject(who),
    ...commitments,
    role,
    details,
    epoch,
  })
  return {
    logEntry,
    body: { decision: 'approved', logEntry: b64url(logEntry), keyWraps: wraps(who, details) },
  }
}

export const join = async (
  owner: User,
  tree: Tree,
  who: User,
  role: 'owner' | 'editor' | 'viewer',
  epoch = 1,
) => {
  const made = await invite(owner, tree, role)
  expect(made.status).toBe(201)
  expect((await redeem(who, made)).body).toEqual({ status: 'pending' })
  const { logEntry, body } = await approval(owner, tree, who, role, epoch)
  const decided = await owner.phone.call(
    'POST',
    `/api/invites/${made.id}/redemptions/${who.accountId}`,
    body,
  )
  expect(decided.status).toBe(204)
  tree.entries.push(logEntry)
  return made
}

/** An owner, a second owner, and an editor and a viewer without details access. */
export const family = async () => {
  const owner = await user()
  const tree = await newTree(owner)
  const second = await user()
  await join(owner, tree, second, 'owner')
  const editor = await user()
  await join(owner, tree, editor, 'editor')
  const viewer = await user()
  await join(owner, tree, viewer, 'viewer')
  return { owner, second, editor, viewer, tree }
}
