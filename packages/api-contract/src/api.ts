import { Schema } from 'effect'
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from 'effect/http-api'
import {
  BadRequest,
  Conflict,
  Forbidden,
  NotFound,
  NotImplemented,
  PayloadTooLarge,
} from './errors'
import { ApiRateLimit, Authentication, AuthRateLimit, RequestValidation } from './middleware'
import {
  AccountId,
  BlobId,
  Bytes,
  Ciphertext,
  DeviceId,
  Digest,
  Epoch,
  GroupId,
  InviteId,
  PublicKey,
  RecoveryRequestId,
  Salt,
  Seq,
  SessionToken,
  Signature,
  Timestamp,
  TreeId,
  TreeRole,
} from './schemas'

// Every endpoint except `health` and the blob routes is a stub that answers
// `NotImplemented` until the package named in its group comment fills it in.
// Field names follow docs/architecture/data-schema.md §3.

const Created = <S extends Schema.Top>(schema: S) => schema.pipe(HttpApiSchema.status(201))

// ---------------------------------------------------------------- system
export class SystemApi extends HttpApiGroup.make('system', { topLevel: true })
  .add(
    HttpApiEndpoint.get('health', '/health', {
      success: Schema.Struct({ ok: Schema.Literal(true) }),
    }),
  )
  .prefix('/api') {}

// ---------------------------------------------------------------- accounts (WP-08)
const NewDevice = Schema.Struct({
  id: DeviceId,
  signPk: PublicKey,
  certificate: Signature,
})

const PasswordLogin = Schema.Struct({
  /** Email or phone. The Worker stores only HMAC(pepper, normalised value). */
  login: Schema.String.check(Schema.isMaxLength(320)),
  kdfSalt: Salt,
  kdfOpslimit: Schema.Int,
  kdfMemlimit: Schema.Int,
  authVerifier: Digest,
  wrappedUmk: Ciphertext,
})

export const AccountProfile = Schema.Struct({
  id: AccountId,
  signPk: PublicKey,
  boxPk: PublicKey,
  keyBundle: Ciphertext,
  keyBundleVer: Schema.Int,
  createdAt: Timestamp,
})

export class AccountsApi extends HttpApiGroup.make('accounts')
  .add(
    HttpApiEndpoint.post('create', '/', {
      payload: Schema.Struct({
        id: AccountId,
        signPk: PublicKey,
        boxPk: PublicKey,
        keyBundle: Ciphertext,
        device: NewDevice,
        password: Schema.optionalKey(PasswordLogin),
      }),
      success: Created(Schema.Struct({ id: AccountId })),
      error: [Conflict, NotImplemented],
    }).middleware(AuthRateLimit),
    HttpApiEndpoint.get('me', '/me', {
      success: AccountProfile,
      error: NotImplemented,
    }).middleware(Authentication),
    HttpApiEndpoint.get('publicKeys', '/:accountId/keys', {
      params: { accountId: AccountId },
      success: Schema.Struct({ id: AccountId, signPk: PublicKey, boxPk: PublicKey }),
      error: [NotFound, NotImplemented],
    }).middleware(Authentication),
  )
  .prefix('/api/accounts') {}

// ---------------------------------------------------------------- sessions (WP-08)
const NewSession = Schema.Struct({
  token: SessionToken,
  accountId: AccountId,
  expiresAt: Timestamp,
})

export class SessionsApi extends HttpApiGroup.make('sessions')
  .add(
    HttpApiEndpoint.post('passwordParams', '/password/params', {
      payload: Schema.Struct({ login: Schema.String.check(Schema.isMaxLength(320)) }),
      // Unknown logins get stable fake parameters so the response does not reveal whether an account exists.
      success: Schema.Struct({ kdfSalt: Salt, kdfOpslimit: Schema.Int, kdfMemlimit: Schema.Int }),
      error: NotImplemented,
    }).middleware(AuthRateLimit),
    HttpApiEndpoint.post('password', '/password', {
      payload: Schema.Struct({
        login: Schema.String.check(Schema.isMaxLength(320)),
        authVerifier: Digest,
        deviceId: DeviceId,
      }),
      success: Created(Schema.Struct({ ...NewSession.fields, wrappedUmk: Ciphertext })),
      error: NotImplemented,
    }).middleware(AuthRateLimit),
    HttpApiEndpoint.post('passkeyOptions', '/passkey/options', {
      success: Schema.Struct({ challenge: Bytes(32, 32) }),
      error: NotImplemented,
    }).middleware(AuthRateLimit),
    HttpApiEndpoint.post('passkey', '/passkey', {
      payload: Schema.Struct({
        credentialId: Bytes(16, 1024),
        clientDataJson: Bytes(1, 4096),
        authenticatorData: Bytes(37, 4096),
        signature: Bytes(8, 1024),
        deviceId: DeviceId,
      }),
      success: Created(
        Schema.Struct({ ...NewSession.fields, wrappedUmk: Schema.NullOr(Ciphertext) }),
      ),
      error: NotImplemented,
    }).middleware(AuthRateLimit),
    HttpApiEndpoint.delete('signOut', '/current', {
      success: HttpApiSchema.NoContent,
      error: NotImplemented,
    }).middleware(Authentication),
  )
  .prefix('/api/sessions') {}

// ---------------------------------------------------------------- devices (WP-08)
export class DevicesApi extends HttpApiGroup.make('devices')
  .add(
    HttpApiEndpoint.post('add', '/', {
      payload: NewDevice,
      success: Created(Schema.Struct({ id: DeviceId })),
      error: [Conflict, NotImplemented],
    }),
    HttpApiEndpoint.delete('revoke', '/:deviceId', {
      params: { deviceId: DeviceId },
      success: HttpApiSchema.NoContent,
      error: [NotFound, NotImplemented],
    }),
  )
  .middleware(Authentication)
  .prefix('/api/devices') {}

// ---------------------------------------------------------------- recovery (WP-08, WP-11)
export class RecoveryApi extends HttpApiGroup.make('recovery')
  .add(
    HttpApiEndpoint.post('kit', '/kit', {
      payload: Schema.Struct({ kitId: Bytes(16, 32), authVerifier: Digest, deviceId: DeviceId }),
      success: Created(Schema.Struct({ ...NewSession.fields, wrappedUmk: Ciphertext })),
      error: NotImplemented,
    }).middleware(AuthRateLimit),
    HttpApiEndpoint.post('requestCreate', '/requests', {
      payload: Schema.Struct({
        accountId: AccountId,
        setId: Schema.String,
        ephemeralPk: PublicKey,
      }),
      success: Created(Schema.Struct({ id: RecoveryRequestId, releaseAfter: Timestamp })),
      error: NotImplemented,
    }).middleware(AuthRateLimit),
    HttpApiEndpoint.post('respond', '/requests/:requestId/responses', {
      params: { requestId: RecoveryRequestId },
      payload: Schema.Struct({ resealedShare: Ciphertext }),
      success: HttpApiSchema.NoContent,
      error: [NotFound, NotImplemented],
    }).middleware(Authentication),
    HttpApiEndpoint.delete('cancel', '/requests/:requestId', {
      params: { requestId: RecoveryRequestId },
      success: HttpApiSchema.NoContent,
      error: [NotFound, NotImplemented],
    }).middleware(Authentication),
  )
  .prefix('/api/recovery') {}

// ---------------------------------------------------------------- trees (WP-08, WP-14)
const KeyWrap = Schema.Struct({
  recipientKind: Schema.Literals(['account', 'group']),
  recipientId: Schema.String,
  wrappedKey: Ciphertext,
})

const MembershipLogEntry = Schema.Struct({
  seq: Seq,
  prevHash: Digest,
  event: Ciphertext,
  signerDeviceId: DeviceId,
  signature: Signature,
})

export const TreeSummary = Schema.Struct({
  id: TreeId,
  role: TreeRole,
  currentEpoch: Epoch,
  createdAt: Timestamp,
})

export class TreesApi extends HttpApiGroup.make('trees')
  .add(
    HttpApiEndpoint.post('create', '/', {
      payload: Schema.Struct({ id: TreeId, keyWrap: KeyWrap, firstLogEntry: MembershipLogEntry }),
      success: Created(TreeSummary),
      error: [Conflict, NotImplemented],
    }),
    HttpApiEndpoint.get('list', '/', {
      success: Schema.Array(TreeSummary),
      error: NotImplemented,
    }),
    HttpApiEndpoint.get('get', '/:treeId', {
      params: { treeId: TreeId },
      success: Schema.Struct({
        ...TreeSummary.fields,
        keyWrap: KeyWrap,
        sealedKeyring: Schema.NullOr(Ciphertext),
      }),
      error: [NotFound, NotImplemented],
    }),
    HttpApiEndpoint.get('members', '/:treeId/members', {
      params: { treeId: TreeId },
      success: Schema.Array(
        Schema.Struct({ accountId: AccountId, role: TreeRole, addedAt: Timestamp }),
      ),
      error: [NotFound, NotImplemented],
    }),
    HttpApiEndpoint.post('rotateKey', '/:treeId/epochs', {
      params: { treeId: TreeId },
      payload: Schema.Struct({
        epoch: Epoch,
        keyWraps: Schema.Array(KeyWrap),
        sealedKeyring: Ciphertext,
      }),
      success: HttpApiSchema.NoContent,
      error: [Forbidden, NotFound, Conflict, NotImplemented],
    }),
    HttpApiEndpoint.get('membershipLog', '/:treeId/membership-log', {
      params: { treeId: TreeId },
      query: { after: Schema.optional(Schema.NumberFromString) },
      success: Schema.Array(MembershipLogEntry),
      error: [NotFound, NotImplemented],
    }),
    HttpApiEndpoint.post('appendMembershipLog', '/:treeId/membership-log', {
      params: { treeId: TreeId },
      payload: MembershipLogEntry,
      success: HttpApiSchema.NoContent,
      error: [Forbidden, NotFound, Conflict, NotImplemented],
    }),
  )
  .middleware(Authentication)
  .prefix('/api/trees') {}

// ---------------------------------------------------------------- invites (WP-14)
export class InvitesApi extends HttpApiGroup.make('invites')
  .add(
    HttpApiEndpoint.post('create', '/', {
      payload: Schema.Struct({
        id: InviteId,
        targetKind: Schema.Literals(['tree', 'group']),
        targetId: Schema.String,
        role: Schema.Literals(['editor', 'viewer', 'member']),
        proofHash: Digest,
        sealedPayload: Ciphertext,
        mode: Schema.Literals(['join', 'view']),
        expiresAt: Timestamp,
      }),
      success: Created(Schema.Struct({ id: InviteId })),
      error: [Forbidden, Conflict, NotImplemented],
    }).middleware(Authentication),
    HttpApiEndpoint.post('open', '/:inviteId/open', {
      params: { inviteId: InviteId },
      payload: Schema.Struct({ proof: Digest }),
      success: Schema.Struct({
        sealedPayload: Ciphertext,
        mode: Schema.Literals(['join', 'view']),
        expiresAt: Timestamp,
      }),
      error: [NotFound, NotImplemented],
    }).middleware(AuthRateLimit),
    HttpApiEndpoint.post('redeem', '/:inviteId/redemptions', {
      params: { inviteId: InviteId },
      payload: Schema.Struct({ proof: Digest, bindingMac: Digest }),
      success: Created(Schema.Struct({ status: Schema.Literals(['pending', 'approved']) })),
      error: [NotFound, Conflict, NotImplemented],
    }).middleware(Authentication),
    HttpApiEndpoint.post('decide', '/:inviteId/redemptions/:accountId', {
      params: { inviteId: InviteId, accountId: AccountId },
      payload: Schema.Struct({ decision: Schema.Literals(['approved', 'declined']) }),
      success: HttpApiSchema.NoContent,
      error: [Forbidden, NotFound, NotImplemented],
    }).middleware(Authentication),
    HttpApiEndpoint.delete('revoke', '/:inviteId', {
      params: { inviteId: InviteId },
      success: HttpApiSchema.NoContent,
      error: [Forbidden, NotFound, NotImplemented],
    }).middleware(Authentication),
  )
  .prefix('/api/invites') {}

// ---------------------------------------------------------------- groups (later)
export class GroupsApi extends HttpApiGroup.make('groups')
  .add(
    HttpApiEndpoint.post('create', '/', {
      payload: Schema.Struct({ id: GroupId, boxPk: PublicKey, sealedProfile: Ciphertext }),
      success: Created(Schema.Struct({ id: GroupId })),
      error: [Conflict, NotImplemented],
    }),
    HttpApiEndpoint.get('get', '/:groupId', {
      params: { groupId: GroupId },
      success: Schema.Struct({
        id: GroupId,
        currentEpoch: Epoch,
        boxPk: PublicKey,
        sealedProfile: Ciphertext,
      }),
      error: [NotFound, NotImplemented],
    }),
  )
  .middleware(Authentication)
  .prefix('/api/groups') {}

// ---------------------------------------------------------------- blobs (WP-07)
/** The largest blob the Worker accepts. */
export const maxBlobBytes = 25 * 1024 * 1024

export const BlobReceipt = Schema.Struct({ id: BlobId, paddedBytes: Schema.Int })

export class BlobsApi extends HttpApiGroup.make('blobs')
  .add(
    // The body is the encrypted blob, already padded to a Padmé size (see `padme`).
    // Content-Length is required and must equal the padded size.
    HttpApiEndpoint.put('upload', '/:treeId/blobs/:blobId', {
      params: { treeId: TreeId, blobId: BlobId },
      payload: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array()),
      success: Created(BlobReceipt),
      error: [BadRequest, Forbidden, NotFound, Conflict, PayloadTooLarge],
    }),
    HttpApiEndpoint.get('download', '/:treeId/blobs/:blobId', {
      params: { treeId: TreeId, blobId: BlobId },
      success: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array()),
      error: [Forbidden, NotFound],
    }),
    HttpApiEndpoint.delete('remove', '/:treeId/blobs/:blobId', {
      params: { treeId: TreeId, blobId: BlobId },
      success: HttpApiSchema.NoContent,
      error: [Forbidden, NotFound, NotImplemented],
    }),
  )
  .middleware(Authentication)
  .prefix('/api/trees') {}

// ---------------------------------------------------------------- telemetry (WP-17)
export class TelemetryApi extends HttpApiGroup.make('telemetry')
  .add(
    HttpApiEndpoint.post('report', '/', {
      // Only an error code, the app version and stack frames as file:line. Never messages.
      payload: Schema.Struct({
        code: Schema.String.check(Schema.isPattern(/^[a-z0-9_.-]{1,64}$/)),
        appVersion: Schema.String.check(Schema.isPattern(/^[0-9A-Za-z.+-]{1,32}$/)),
        frames: Schema.Array(
          Schema.String.check(Schema.isPattern(/^[\w./-]{1,200}:\d{1,6}(:\d{1,6})?$/)),
        ).check(Schema.isMaxLength(50)),
      }),
      success: HttpApiSchema.NoContent,
      error: NotImplemented,
    }),
  )
  .prefix('/api/telemetry') {}

// ---------------------------------------------------------------- waitlist (WP-27)
export class WaitlistApi extends HttpApiGroup.make('waitlist')
  .add(
    HttpApiEndpoint.post('join', '/', {
      payload: Schema.Struct({
        email: Schema.String.check(Schema.isMaxLength(320)),
        source: Schema.String.check(Schema.isPattern(/^[a-z0-9-]{1,32}$/)),
        turnstileToken: Schema.String.check(Schema.isMaxLength(2048)),
      }),
      success: HttpApiSchema.NoContent,
      error: NotImplemented,
    }).middleware(AuthRateLimit),
  )
  .prefix('/api/waitlist') {}

export class Api extends HttpApi.make('tawi')
  .add(SystemApi)
  .add(AccountsApi)
  .add(SessionsApi)
  .add(DevicesApi)
  .add(RecoveryApi)
  .add(TreesApi)
  .add(InvitesApi)
  .add(GroupsApi)
  .add(BlobsApi)
  .add(TelemetryApi)
  .add(WaitlistApi)
  .middleware(RequestValidation)
  .middleware(ApiRateLimit) {}
