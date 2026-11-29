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
import {
  ApiRateLimit,
  Authentication,
  AuthRateLimit,
  EnrolmentAuthentication,
  RequestValidation,
} from './middleware'
import {
  AccountId,
  AuthKey,
  BlobId,
  Bytes,
  Ciphertext,
  DeviceCertificate,
  DeviceId,
  Digest,
  Epoch,
  GroupId,
  InviteId,
  KdfMemlimit,
  KdfOpslimit,
  PublicKey,
  RecoveryRequestId,
  Salt,
  Seq,
  SessionToken,
  // Account public keys are never served to other accounts: there is no key directory. Clients
  // take them from the verified membership log, an invite binding or a QR scan.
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
/**
 * The Worker parses `certificate` with `parseDeviceCertificate` from `@tawi/crypto/wire`, checks
 * that its account id, device id and device key match the request, and verifies its signature with
 * the account's `signPk`.
 */
export const NewDevice = Schema.Struct({
  id: DeviceId,
  signPk: PublicKey,
  certificate: DeviceCertificate,
})

/** Email or phone. The Worker stores only HMAC(pepper, normalised value). */
const Login = Schema.String.check(Schema.isMaxLength(320))

export const PasswordLogin = Schema.Struct({
  login: Login,
  kdfSalt: Salt,
  kdfOpslimit: KdfOpslimit,
  kdfMemlimit: KdfMemlimit,
  authKey: AuthKey,
  wrappedUmk: Ciphertext,
})

export const RotateAccountKeys = Schema.Struct({
  // The version being replaced, plus one.
  keyBundleVer: Schema.Int,
  keyBundle: Ciphertext,
  // The same keys as before for routine rotation; new ones whenever access is revoked (brief 31).
  signPk: PublicKey,
  boxPk: PublicKey,
  deviceCertificate: DeviceCertificate,
  password: Schema.optionalKey(
    Schema.Struct({
      kdfSalt: Salt,
      kdfOpslimit: KdfOpslimit,
      kdfMemlimit: KdfMemlimit,
      authKey: AuthKey,
      wrappedUmk: Ciphertext,
    }),
  ),
  passkeys: Schema.Array(Schema.Struct({ credentialId: Bytes(16, 1024), wrappedUmk: Ciphertext })),
  recoveryKit: Schema.optionalKey(
    Schema.Struct({ kitId: Bytes(16, 16), authKey: AuthKey, wrappedUmk: Ciphertext }),
  ),
  // A trusted-relative set is not carried over: `configureSocial` makes the new one.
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
    // Master key rotation (`rotateMasterKey`), applied in one transaction with compare-and-set on
    // the bundle version. Wraps not listed are deleted and every other session ends. When the
    // identity changed, the server keeps the old public key (old certificates and log entries
    // verify against it) and the request carries this device's certificate under the new one.
    HttpApiEndpoint.put('rotateKeys', '/me/master-key', {
      payload: RotateAccountKeys,
      success: HttpApiSchema.NoContent,
      error: [Conflict, NotImplemented],
    }).middleware(Authentication),
  )
  .prefix('/api/accounts') {}

// ---------------------------------------------------------------- sessions (WP-08)
const NewSession = Schema.Struct({
  token: SessionToken,
  accountId: AccountId,
  expiresAt: Timestamp,
})

/**
 * What every sign-in returns. The client unwraps the master key, opens the key bundle, creates or
 * reloads its device key, certifies it and registers it with `devices.enrol`, which returns a full
 * session. `token` works for nothing else.
 */
export const EnrolmentSession = Schema.Struct({
  token: SessionToken,
  accountId: AccountId,
  expiresAt: Timestamp,
  keyBundle: Ciphertext,
  keyBundleVer: Schema.Int,
})

export class SessionsApi extends HttpApiGroup.make('sessions')
  .add(
    HttpApiEndpoint.post('passwordParams', '/password/params', {
      payload: Schema.Struct({ login: Login }),
      // Unknown logins get stable fake parameters of the same shape, so the response does not
      // reveal whether an account exists.
      success: Schema.Struct({
        kdfSalt: Salt,
        kdfOpslimit: KdfOpslimit,
        kdfMemlimit: KdfMemlimit,
      }),
      error: NotImplemented,
    }).middleware(AuthRateLimit),
    HttpApiEndpoint.post('password', '/password', {
      // The server also counts failures per account, not only per client address.
      payload: Schema.Struct({ login: Login, authKey: AuthKey }),
      success: Created(Schema.Struct({ ...EnrolmentSession.fields, wrappedUmk: Ciphertext })),
      error: NotImplemented,
    }).middleware(AuthRateLimit),
    // Challenges are single use. There is no PRF salt here: every passkey uses the app-wide salt
    // `passkeyPrfSalt()` from @tawi/crypto, and the output still differs per credential.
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
      }),
      success: Created(
        Schema.Struct({ ...EnrolmentSession.fields, wrappedUmk: Schema.NullOr(Ciphertext) }),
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
/** The 16 random bytes of a device-link request, in base64url. */
export const PairingId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{22}$/))

export class DevicesApi extends HttpApiGroup.make('devices')
  .add(
    // Registers a device for an enrolment session. Repeating it with the same id and key is
    // allowed; a revoked device id or key is refused.
    HttpApiEndpoint.post('enrol', '/enrol', {
      payload: NewDevice,
      success: Created(NewSession),
      error: [BadRequest, Conflict, NotImplemented],
    }).middleware(EnrolmentAuthentication),
    HttpApiEndpoint.delete('revoke', '/:deviceId', {
      params: { deviceId: DeviceId },
      success: HttpApiSchema.NoContent,
      error: [NotFound, NotImplemented],
    }).middleware(Authentication),
    // Another certificate for a registered device, under one of the account's identity keys,
    // current or earlier. The server keeps every one, keyed by device and identity key: a device
    // uses the old one in a tree until that tree's log records the new identity.
    HttpApiEndpoint.post('certify', '/:deviceId/certificates', {
      params: { deviceId: DeviceId },
      payload: Schema.Struct({ identityPk: PublicKey, certificate: DeviceCertificate }),
      success: HttpApiSchema.NoContent,
      error: [BadRequest, NotFound, NotImplemented],
    }).middleware(Authentication),
    // Adding a phone by QR (data-schema §4). Before it shows the code, the new phone registers the
    // request id with SHA-256 of `deviceLinkProof`; an id is taken once.
    HttpApiEndpoint.post('pairingCreate', '/pairings', {
      payload: Schema.Struct({ requestId: PairingId, proofHash: Digest }),
      success: HttpApiSchema.NoContent,
      error: [Conflict, NotImplemented],
    }).middleware(AuthRateLimit),
    // The old phone posts the box from `sealDeviceLink`;
    // one answer per request id, deleted after 2 minutes. The new phone's public key is never sent.
    HttpApiEndpoint.post('pairingAnswer', '/pairings/:requestId', {
      params: { requestId: PairingId },
      payload: Schema.Struct({ sealed: Ciphertext }),
      success: HttpApiSchema.NoContent,
      error: [Conflict, NotImplemented],
    }).middleware(Authentication),
    // The new phone, which has no session yet. The request id is in the QR code, so knowing it must
    // get nothing: the server compares SHA-256(proof) first. The phone needs the key bundle to show whose account it
    // is joining before it uses it.
    HttpApiEndpoint.post('pairingCollect', '/pairings/:requestId/collect', {
      params: { requestId: PairingId },
      payload: Schema.Struct({ proof: Digest }),
      success: Schema.Struct({ sealed: Ciphertext, ...EnrolmentSession.fields }),
      error: [NotFound, NotImplemented],
    }).middleware(AuthRateLimit),
  )
  .prefix('/api/devices') {}

// ---------------------------------------------------------------- recovery (WP-08, WP-11)
/** Names one set of trustee shares (`createSocialRecovery` in @tawi/crypto). */
export const SetId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{22}$/))
/** Three is the fewest the person recovering will accept. */
export const Threshold = Schema.Int.check(Schema.isBetween({ minimum: 3, maximum: 255 }))
export const DelaySeconds = Schema.Int.check(
  Schema.isBetween({ minimum: 0, maximum: 30 * 24 * 60 * 60 }),
)

/** Rises with every new set; the server refuses one that is not higher than the last. */
export const Generation = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 0xffffffff }))

export const SocialRecoveryConfig = Schema.Struct({
  setId: SetId,
  generation: Generation,
  threshold: Threshold,
  delaySeconds: DelaySeconds,
  wrappedUmk: Ciphertext,
  shares: Schema.Array(Schema.Struct({ trusteeId: AccountId, sealedShare: Ciphertext })).check(
    Schema.isBetweenLength(3, 255),
    Schema.makeFilter(
      (shares: ReadonlyArray<{ readonly trusteeId: string }>) =>
        new Set(shares.map((share) => share.trusteeId)).size === shares.length,
      { message: 'each trustee once' },
    ),
  ),
})

const RecoveryStatus = Schema.Literals(['waiting', 'ready', 'cancelled', 'completed', 'expired'])

const PendingRequest = Schema.Struct({
  id: RecoveryRequestId,
  accountId: AccountId,
  setId: SetId,
  requestPk: PublicKey,
  status: RecoveryStatus,
  createdAt: Timestamp,
  releaseAfter: Timestamp,
})

/**
 * Nothing leaves before enough distinct listed trustees have responded, the delay has passed and
 * nobody has cancelled. The server enforces this gate; it is the only thing that stops colluding
 * trustees from using the app, so it matters even though they could combine shares without it.
 */
export const CollectedRecovery = Schema.Union([
  Schema.Struct({
    status: Schema.Literal('waiting'),
    responses: Schema.Int,
    releaseAfter: Timestamp,
  }),
  Schema.Struct({
    status: Schema.Literal('ready'),
    ...EnrolmentSession.fields,
    wrappedUmk: Ciphertext,
    resealedShares: Schema.Array(Ciphertext),
  }),
])

export class RecoveryApi extends HttpApiGroup.make('recovery')
  .add(
    HttpApiEndpoint.post('kit', '/kit', {
      payload: Schema.Struct({ kitId: Bytes(16, 16), authKey: AuthKey }),
      success: Created(Schema.Struct({ ...EnrolmentSession.fields, wrappedUmk: Ciphertext })),
      error: NotImplemented,
    }).middleware(AuthRateLimit),
    // Replaces any earlier set and deletes its wrap and open requests.
    HttpApiEndpoint.put('configureSocial', '/social', {
      payload: SocialRecoveryConfig,
      success: HttpApiSchema.NoContent,
      error: [Conflict, NotImplemented],
    }).middleware(Authentication),
    HttpApiEndpoint.delete('removeSocial', '/social', {
      success: HttpApiSchema.NoContent,
      error: NotImplemented,
    }).middleware(Authentication),
    // The shares sealed to the caller as a trustee.
    HttpApiEndpoint.get('heldShares', '/shares', {
      success: Schema.Array(
        Schema.Struct({ accountId: AccountId, setId: SetId, sealedShare: Ciphertext }),
      ),
      error: NotImplemented,
    }).middleware(Authentication),
    // Unauthenticated: the person has no device left. They know their login, or the account id a
    // trustee sent with the identity check. The answer has the same shape for unknown accounts,
    // and the server limits requests per account as well as per client.
    HttpApiEndpoint.post('requestCreate', '/requests', {
      payload: Schema.Struct({
        account: Schema.Union([
          Schema.Struct({ login: Login }),
          Schema.Struct({ accountId: AccountId }),
        ]),
        requestPk: PublicKey,
        // SHA-256 of `recoveryRequestProof`.
        proofHash: Digest,
      }),
      success: Created(Schema.Struct({ id: RecoveryRequestId, releaseAfter: Timestamp })),
      error: NotImplemented,
    }).middleware(AuthRateLimit),
    // Requests for the caller's own account, and for accounts whose shares the caller holds.
    HttpApiEndpoint.get('requests', '/requests', {
      success: Schema.Array(PendingRequest),
      error: NotImplemented,
    }).middleware(Authentication),
    HttpApiEndpoint.post('respond', '/requests/:requestId/responses', {
      params: { requestId: RecoveryRequestId },
      payload: Schema.Struct({ resealedShare: Ciphertext }),
      success: HttpApiSchema.NoContent,
      error: [Forbidden, NotFound, NotImplemented],
    }).middleware(Authentication),
    // The requester proves they created the request; knowing its id is not enough.
    HttpApiEndpoint.post('collect', '/requests/:requestId/collect', {
      params: { requestId: RecoveryRequestId },
      payload: Schema.Struct({ proof: Digest }),
      success: CollectedRecovery,
      error: [NotFound, NotImplemented],
    }).middleware(AuthRateLimit),
    // Any device of the account cancels alone. A listed trustee's call counts as one of the two
    // trustee cancellations it takes (`recoveryCancelled` in @tawi/crypto/wire).
    HttpApiEndpoint.delete('cancel', '/requests/:requestId', {
      params: { requestId: RecoveryRequestId },
      success: HttpApiSchema.NoContent,
      error: [NotFound, NotImplemented],
    }).middleware(Authentication),
  )
  .prefix('/api/recovery') {}

// ---------------------------------------------------------------- trees (WP-08, WP-14)
/** `details` is the key for the restricted fields of living people (brief 29). */
export const KeyScope = Schema.Literals(['main', 'details'])

export const KeyWrap = Schema.Struct({
  recipientKind: Schema.Literals(['account', 'group']),
  recipientId: Schema.String,
  scope: KeyScope,
  wrappedKey: Ciphertext,
})

/**
 * Room for the largest `key rotated` entry (MAX_LOG_ENTRY_BYTES in @tawi/crypto: 4096 cutoffs).
 */
export const maxLogEntryBytes = 320 * 1024
/** The largest JSON body the Worker accepts: a full rotation of a large tree. */
export const maxJsonBodyBytes = 1024 * 1024

/**
 * One signed membership log entry (`createLogEntry` in @tawi/crypto), plaintext: the Worker parses
 * it with `parseLogEntry` from `@tawi/crypto/wire` and checks sequence, previous hash, signature
 * and that the signer is an owner. It holds only facts the server already knows.
 */
export const LogEntry = Bytes(100, maxLogEntryBytes)

const SealedKeyrings = Schema.Struct({ main: Ciphertext, details: Ciphertext })

export const TreeSummary = Schema.Struct({
  id: TreeId,
  role: TreeRole,
  currentEpoch: Epoch,
  createdAt: Timestamp,
})

export const CreateTree = Schema.Struct({
  id: TreeId,
  // The creator's wraps of both keys, and the `tree created` entry.
  keyWraps: Schema.Array(KeyWrap),
  logEntry: LogEntry,
})

/**
 * Every removal, demotion, device revocation and identity change comes with its key rotation. The
 * tree's Durable Object runs it: it stops accepting pushes, checks `seenSeq` and the cutoffs
 * (`checkRotation`), applies the entries, wraps and keyrings in one D1 batch with compare-and-set
 * on the log position and the epoch, adopts the new epoch and only then accepts pushes again. A
 * conflict means someone else wrote first: sync and rebuild.
 */
export const RotateKey = Schema.Struct({
  // The last sync sequence number the owner had processed. The Durable Object refuses the rotation
  // if it has accepted anything since (data-schema §2.4).
  seenSeq: Seq,
  logEntries: Schema.Array(LogEntry).check(Schema.isBetweenLength(1, 16)),
  keyWraps: Schema.Array(KeyWrap),
  sealedKeyrings: SealedKeyrings,
})

export class TreesApi extends HttpApiGroup.make('trees')
  .add(
    HttpApiEndpoint.post('create', '/', {
      payload: CreateTree,
      success: Created(TreeSummary),
      error: [Conflict, NotImplemented],
    }),
    HttpApiEndpoint.get('list', '/', {
      success: Schema.Array(TreeSummary),
      error: NotImplemented,
    }),
    HttpApiEndpoint.get('get', '/:treeId', {
      params: { treeId: TreeId },
      // The caller's wraps for the current epoch; no details entry without details access.
      success: Schema.Struct({
        ...TreeSummary.fields,
        keyWraps: Schema.Array(KeyWrap),
        sealedKeyrings: Schema.Struct({
          main: Schema.NullOr(Ciphertext),
          details: Schema.NullOr(Ciphertext),
        }),
      }),
      error: [NotFound, NotImplemented],
    }),
    // Who the server lets in. Never a source of recipients or keys: those come from the log.
    HttpApiEndpoint.get('members', '/:treeId/members', {
      params: { treeId: TreeId },
      success: Schema.Array(
        Schema.Struct({ accountId: AccountId, role: TreeRole, addedAt: Timestamp }),
      ),
      error: [NotFound, NotImplemented],
    }),
    // Certificates of every device that has written, current and past members, revoked included,
    // and every certificate of each: one per identity it was certified under. Clients verify each
    // against the identity the log records for the epoch.
    HttpApiEndpoint.get('devices', '/:treeId/devices', {
      params: { treeId: TreeId },
      success: Schema.Array(
        Schema.Struct({
          accountId: AccountId,
          deviceId: DeviceId,
          identityPk: PublicKey,
          certificate: DeviceCertificate,
        }),
      ),
      error: [NotFound, NotImplemented],
    }),
    HttpApiEndpoint.post('rotateKey', '/:treeId/epochs', {
      params: { treeId: TreeId },
      payload: RotateKey,
      success: HttpApiSchema.NoContent,
      error: [Forbidden, NotFound, Conflict, NotImplemented],
    }),
    HttpApiEndpoint.get('membershipLog', '/:treeId/membership-log', {
      params: { treeId: TreeId },
      query: { after: Schema.optional(Schema.NumberFromString) },
      success: Schema.Array(LogEntry),
      error: [NotFound, NotImplemented],
    }),
    // For changes that take nothing away (a member added, a promotion). Anything else goes through
    // `rotateKey`.
    HttpApiEndpoint.post('appendMembershipLog', '/:treeId/membership-log', {
      params: { treeId: TreeId },
      payload: Schema.Struct({ logEntry: LogEntry, keyWraps: Schema.Array(KeyWrap) }),
      success: HttpApiSchema.NoContent,
      error: [Forbidden, NotFound, Conflict, NotImplemented],
    }),
  )
  .middleware(Authentication)
  .prefix('/api/trees') {}

// ---------------------------------------------------------------- invites (WP-14)
/** Approving adds the member: the log entry and the wraps arrive with the decision, atomically. */
export const RedemptionDecision = Schema.Union([
  Schema.Struct({ decision: Schema.Literal('declined') }),
  Schema.Struct({
    decision: Schema.Literal('approved'),
    logEntry: LogEntry,
    keyWraps: Schema.Array(KeyWrap),
  }),
])

export class InvitesApi extends HttpApiGroup.make('invites')
  .add(
    // Owners and editors may create a join invite, with a role no higher than their own
    // (brief 30); only owners create view links.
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
    // For the invite's creator, who alone can check the binding MACs. The keys here count for
    // nothing until a MAC verifies. An editor then posts an attestation to the tree's inbox.
    HttpApiEndpoint.get('redemptions', '/:inviteId/redemptions', {
      params: { inviteId: InviteId },
      success: Schema.Array(
        Schema.Struct({
          accountId: AccountId,
          signPk: PublicKey,
          boxPk: PublicKey,
          bindingMac: Digest,
        }),
      ),
      error: [Forbidden, NotFound, NotImplemented],
    }).middleware(Authentication),
    // An owner of the tree, who need not be the invite's creator.
    HttpApiEndpoint.post('decide', '/:inviteId/redemptions/:accountId', {
      params: { inviteId: InviteId, accountId: AccountId },
      payload: RedemptionDecision,
      success: HttpApiSchema.NoContent,
      error: [Forbidden, NotFound, Conflict, NotImplemented],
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
      // No group box key here: clients take it from the group's signed membership log.
      success: Schema.Struct({ id: GroupId, currentEpoch: Epoch, sealedProfile: Ciphertext }),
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
