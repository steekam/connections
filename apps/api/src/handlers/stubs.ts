import { Api, NotImplemented } from '@tawi/api-contract'
import { Effect, Layer } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'

// Groups whose endpoints later packages implement. Each one answers 501 after
// authentication, rate limiting and request validation have run, so the
// contract is enforced from day one.

const notImplemented = () => Effect.fail(new NotImplemented())

export const SystemHandlers = HttpApiBuilder.group(Api, 'system', (handlers) =>
  handlers.handle('health', () => Effect.succeed({ ok: true } as const)),
)

export const AccountsHandlers = HttpApiBuilder.group(Api, 'accounts', (handlers) =>
  handlers.handleAll({ create: notImplemented, me: notImplemented, rotateKeys: notImplemented }),
)

export const SessionsHandlers = HttpApiBuilder.group(Api, 'sessions', (handlers) =>
  handlers.handleAll({
    passwordParams: notImplemented,
    password: notImplemented,
    passkeyOptions: notImplemented,
    passkey: notImplemented,
    signOut: notImplemented,
  }),
)

export const DevicesHandlers = HttpApiBuilder.group(Api, 'devices', (handlers) =>
  handlers.handleAll({
    enrol: notImplemented,
    revoke: notImplemented,
    certify: notImplemented,
    pairingCreate: notImplemented,
    pairingAnswer: notImplemented,
    pairingCollect: notImplemented,
  }),
)

export const RecoveryHandlers = HttpApiBuilder.group(Api, 'recovery', (handlers) =>
  handlers.handleAll({
    kit: notImplemented,
    configureSocial: notImplemented,
    removeSocial: notImplemented,
    heldShares: notImplemented,
    requestCreate: notImplemented,
    requests: notImplemented,
    respond: notImplemented,
    collect: notImplemented,
    cancel: notImplemented,
  }),
)

export const TreesHandlers = HttpApiBuilder.group(Api, 'trees', (handlers) =>
  handlers.handleAll({
    create: notImplemented,
    list: notImplemented,
    get: notImplemented,
    members: notImplemented,
    devices: notImplemented,
    rotateKey: notImplemented,
    membershipLog: notImplemented,
    appendMembershipLog: notImplemented,
  }),
)

export const InvitesHandlers = HttpApiBuilder.group(Api, 'invites', (handlers) =>
  handlers.handleAll({
    create: notImplemented,
    open: notImplemented,
    redeem: notImplemented,
    redemptions: notImplemented,
    decide: notImplemented,
    revoke: notImplemented,
  }),
)

export const GroupsHandlers = HttpApiBuilder.group(Api, 'groups', (handlers) =>
  handlers.handleAll({ create: notImplemented, get: notImplemented }),
)

export const TelemetryHandlers = HttpApiBuilder.group(Api, 'telemetry', (handlers) =>
  handlers.handleAll({ report: notImplemented }),
)

export const WaitlistHandlers = HttpApiBuilder.group(Api, 'waitlist', (handlers) =>
  handlers.handleAll({ join: notImplemented }),
)

export const StubHandlers = Layer.mergeAll(
  SystemHandlers,
  AccountsHandlers,
  SessionsHandlers,
  DevicesHandlers,
  RecoveryHandlers,
  TreesHandlers,
  InvitesHandlers,
  GroupsHandlers,
  TelemetryHandlers,
  WaitlistHandlers,
)
