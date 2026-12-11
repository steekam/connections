import { Schema } from 'effect'
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from 'effect/http-api'
import {
  BadRequest,
  Conflict,
  Forbidden,
  NotFound,
  NotImplemented,
  OmittedStreams,
  PayloadTooLarge,
  PhotoSpaceFull,
  RateLimited,
  TooManyUploadsToday,
  Unauthorized,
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
  FormLinkId,
  GroupId,
  InviteId,
  KdfMemlimit,
  KdfOpslimit,
  PublicKey,
  RecoveryRequestId,
  Salt,
  Seq,
  Signature,
  // Account public keys are never served to other accounts: there is no key directory. Clients
  // take them from the verified membership log, an invite binding or a QR scan.
  Timestamp,
  TreeId,
  TreeRole,
} from './schemas'
import { FeedbackApi, TelemetryApi } from './telemetry'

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

const PasskeyAssertion = Schema.Struct({
  credentialId: Bytes(16, 1024),
  clientDataJson: Bytes(1, 4096),
  authenticatorData: Bytes(37, 4096),
  signature: Bytes(8, 1024),
})

const KitProof = { kitId: Bytes(16, 16), authKey: AuthKey }

/**
 * Proof that the person is there now, not only a session: a passkey assertion over a fresh,
 * single-use challenge from `sessions.passkeyOptions`, or the password or recovery kit `authKey`.
 */
export const FreshProof = Schema.Union([
  Schema.Struct({ method: Schema.Literal('passkey'), ...PasskeyAssertion.fields }),
  Schema.Struct({ method: Schema.Literal('password'), authKey: AuthKey }),
  Schema.Struct({ method: Schema.Literal('recovery-kit'), ...KitProof }),
  // A recovery by trusted people that has just finished: the new phone proves it made the request.
  Schema.Struct({
    method: Schema.Literal('recovery-request'),
    requestId: RecoveryRequestId,
    proof: Digest,
  }),
])

export const RotateAccountKeys = Schema.Struct({
  proof: FreshProof,
  // `signMasterKeyRotation` by the identity the account has before this request. The Worker
  // verifies it over `masterKeyRotationMessage` (@tawi/crypto/wire) with `accounts.sign_pk`.
  identitySignature: Bytes(64, 64),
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

export const NewPasskey = Schema.Struct({
  clientDataJson: Bytes(1, 4096),
  attestationObject: Bytes(1, 8192),
  /** Absent when the authenticator has no PRF: the passkey then only signs in. */
  wrappedUmk: Schema.optionalKey(Ciphertext),
})

export const RecoveryKitWrap = Schema.Struct({
  kitId: Bytes(16, 16),
  authKey: AuthKey,
  wrappedUmk: Ciphertext,
})

/** The session itself travels in an HttpOnly cookie; scripts never see it. */
const NewSession = Schema.Struct({
  accountId: AccountId,
  expiresAt: Timestamp,
})

export const AccountProfile = Schema.Struct({
  hasRecoveryKit: Schema.Boolean,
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
        passkey: Schema.optionalKey(NewPasskey),
        /** For security notices only (brief 28). */
        email: Schema.optionalKey(Login),
      }),
      success: Created(NewSession),
      error: [BadRequest, Conflict],
    }).middleware(AuthRateLimit),
    HttpApiEndpoint.get('me', '/me', { success: AccountProfile }).middleware(Authentication),
    // The first kit needs only the session; replacing one needs a fresh proof.
    HttpApiEndpoint.put('recoveryKit', '/me/recovery-kit', {
      payload: Schema.Struct({ ...RecoveryKitWrap.fields, proof: Schema.optionalKey(FreshProof) }),
      success: HttpApiSchema.NoContent,
      error: [Forbidden, Conflict],
    }).middleware(Authentication),
    // Master key rotation (`rotateMasterKey`), applied in one transaction with compare-and-set on
    // the bundle version. Wraps not listed are deleted and every other session ends. When the
    // identity changed, the server keeps the old public key (old certificates and log entries
    // verify against it) and the request carries this device's certificate under the new one.
    // A session is not enough (review 3, M5): `Forbidden` unless both the fresh proof and the
    // identity signature verify. The account is emailed afterwards.
    HttpApiEndpoint.put('rotateKeys', '/me/master-key', {
      payload: RotateAccountKeys,
      success: HttpApiSchema.NoContent,
      error: [Forbidden, Conflict],
    }).middleware(Authentication),
  )
  .prefix('/api/accounts') {}

// ---------------------------------------------------------------- sessions (WP-08)
/**
 * What every sign-in returns. The client unwraps the master key, opens the key bundle, creates or
 * reloads its device key, certifies it and registers it with `devices.enrol`, which returns a full
 * session. `token` works for nothing else.
 */
export const EnrolmentSession = Schema.Struct({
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
    }).middleware(AuthRateLimit),
    HttpApiEndpoint.post('password', '/password', {
      // The server also counts failures per account, not only per client address.
      payload: Schema.Struct({ login: Login, authKey: AuthKey }),
      success: Created(Schema.Struct({ ...EnrolmentSession.fields, wrappedUmk: Ciphertext })),
      error: [Unauthorized, RateLimited],
    }).middleware(AuthRateLimit),
    // Challenges are single use. There is no PRF salt here: every passkey uses the app-wide salt
    // `passkeyPrfSalt()` from @tawi/crypto, and the output still differs per credential.
    HttpApiEndpoint.post('passkeyOptions', '/passkey/options', {
      success: Schema.Struct({ challenge: Bytes(32, 32) }),
    }).middleware(AuthRateLimit),
    HttpApiEndpoint.post('passkey', '/passkey', {
      payload: PasskeyAssertion,
      success: Created(
        Schema.Struct({ ...EnrolmentSession.fields, wrappedUmk: Schema.NullOr(Ciphertext) }),
      ),
      error: Unauthorized,
    }).middleware(AuthRateLimit),
    // An enrolled phone signs in again by signing a challenge from passkeyOptions with its device
    // key, which only the unlocked app can use.
    HttpApiEndpoint.post('device', '/device', {
      payload: Schema.Struct({
        deviceId: DeviceId,
        challenge: Bytes(32, 32),
        signature: Signature,
      }),
      success: Created(NewSession),
      error: Unauthorized,
    }).middleware(AuthRateLimit),
    HttpApiEndpoint.delete('signOut', '/current', {
      success: HttpApiSchema.NoContent,
    }).middleware(Authentication),
  )
  .prefix('/api/sessions') {}

// ---------------------------------------------------------------- devices (WP-08)
/** The 16 random bytes of a device-link request, in base64url. */
export const PairingId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{22}$/))

export class DevicesApi extends HttpApiGroup.make('devices')
  .add(
    HttpApiEndpoint.get('list', '/', {
      success: Schema.Array(
        Schema.Struct({
          deviceId: DeviceId,
          createdAt: Timestamp,
          revokedAt: Schema.NullOr(Timestamp),
          current: Schema.Boolean,
        }),
      ),
    }).middleware(Authentication),
    // Registers a device for an enrolment session. Repeating it with the same id and key is
    // allowed; a revoked device id or key, and any id or key another account has registered, are
    // refused (`checkDeviceRegistration` in @tawi/crypto/wire).
    HttpApiEndpoint.post('enrol', '/enrol', {
      payload: NewDevice,
      success: Created(NewSession),
      error: [BadRequest, Conflict],
    }).middleware(EnrolmentAuthentication),
    HttpApiEndpoint.delete('revoke', '/:deviceId', {
      params: { deviceId: DeviceId },
      success: HttpApiSchema.NoContent,
      error: [NotFound],
    }).middleware(Authentication),
    // Another certificate for a registered device, under one of the account's identity keys,
    // current or earlier. The server keeps every one, keyed by device and identity key: a device
    // uses the old one in a tree until that tree's log records the new identity. Only for a device
    // of the signed-in account (review 3, M1; `checkDeviceRegistration`).
    HttpApiEndpoint.post('certify', '/:deviceId/certificates', {
      params: { deviceId: DeviceId },
      payload: Schema.Struct({ identityPk: PublicKey, certificate: DeviceCertificate }),
      success: HttpApiSchema.NoContent,
      error: [BadRequest, NotFound, Conflict],
    }).middleware(Authentication),
    // Adding a phone by QR (data-schema §4). Before it shows the code, the new phone registers the
    // request id with SHA-256 of `deviceLinkProof`; an id is taken once.
    HttpApiEndpoint.post('pairingCreate', '/pairings', {
      payload: Schema.Struct({ requestId: PairingId, proofHash: Digest }),
      success: HttpApiSchema.NoContent,
      error: [Conflict],
    }).middleware(AuthRateLimit),
    // The old phone posts the box from `sealDeviceLink`;
    // one answer per request id, deleted after 2 minutes. The new phone's public key is never sent.
    HttpApiEndpoint.post('pairingAnswer', '/pairings/:requestId', {
      params: { requestId: PairingId },
      payload: Schema.Struct({ sealed: Ciphertext }),
      success: HttpApiSchema.NoContent,
      error: [Conflict],
    }).middleware(Authentication),
    // The new phone, which has no session yet. The request id is in the QR code, so knowing it must
    // get nothing: the server compares SHA-256(proof) first. The phone needs the key bundle to show whose account it
    // is joining before it uses it.
    // Polled while the old phone answers, so only the API-wide limit: the proof is 256 bits.
    HttpApiEndpoint.post('pairingCollect', '/pairings/:requestId/collect', {
      params: { requestId: PairingId },
      payload: Schema.Struct({ proof: Digest }),
      success: Schema.Struct({ sealed: Ciphertext, ...EnrolmentSession.fields }),
      error: [NotFound],
    }),
  )
  .prefix('/api/devices') {}

// ---------------------------------------------------------------- recovery (WP-08, WP-11)
/** Names one set of trustee shares (`createSocialRecovery` in @tawi/crypto). */
export const SetId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{22}$/))
/** Two is the fewest the person recovering will accept; the most is three of five people. */
export const Threshold = Schema.Int.check(Schema.isBetween({ minimum: 2, maximum: 5 }))
export const DelaySeconds = Schema.Int.check(
  Schema.isBetween({ minimum: 0, maximum: 30 * 24 * 60 * 60 }),
)
/** Fewest and most people a set can name (trusted-recovery.md). */
export const MIN_TRUSTEES = 3
export const MAX_TRUSTEES = 5

/** Rises with every new set; the server refuses one that is not higher than the last. */
export const Generation = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 0xffffffff }))

export const SocialRecoveryConfig = Schema.Struct({
  setId: SetId,
  generation: Generation,
  threshold: Threshold,
  delaySeconds: DelaySeconds,
  wrappedUmk: Ciphertext,
  shares: Schema.Array(Schema.Struct({ trusteeId: AccountId, sealedShare: Ciphertext })).check(
    Schema.isBetweenLength(MIN_TRUSTEES, MAX_TRUSTEES),
    Schema.makeFilter(
      (shares: ReadonlyArray<{ readonly trusteeId: string }>) =>
        new Set(shares.map((share) => share.trusteeId)).size === shares.length,
      { message: 'each trustee once' },
    ),
  ),
  proof: FreshProof,
})

/** A person's answer to a request: nothing leaves before enough of them have answered. */
const RecoveryStatus = Schema.Literals(['waiting', 'cancelled', 'completed', 'expired'])

const OwnerRequest = Schema.Struct({
  role: Schema.Literal('owner'),
  id: RecoveryRequestId,
  accountId: AccountId,
  setId: SetId,
  /** What the owner's phone signs to say "this is me" (`signOwnerApproval`). */
  requestPk: PublicKey,
  status: RecoveryStatus,
  createdAt: Timestamp,
  releaseAfter: Timestamp,
  ownerConfirmed: Schema.Boolean,
  responses: Schema.Int,
  needed: Schema.Int,
})

const TrusteeRequest = Schema.Struct({
  role: Schema.Literal('trustee'),
  id: RecoveryRequestId,
  accountId: AccountId,
  setId: SetId,
  requestPk: PublicKey,
  status: RecoveryStatus,
  createdAt: Timestamp,
  releaseAfter: Timestamp,
  delaySeconds: DelaySeconds,
  /** The owner's own "this is me", when an owner phone confirmed. */
  ownerApproval: Schema.NullOr(Signature),
  answered: Schema.Boolean,
})

export const PendingRequest = Schema.Union([OwnerRequest, TrusteeRequest])

/**
 * What the new phone gets back. Nothing leaves before `needed` distinct accepted trustees have
 * answered, the wait has passed and nobody has cancelled. The server enforces this gate; it is the
 * only thing that stops colluding trustees from using the app, so it matters even though they
 * could combine shares without it.
 */
export const CollectedRecovery = Schema.Union([
  Schema.Struct({
    status: Schema.Literal('waiting'),
    responses: Schema.Int,
    needed: Schema.Int,
    releaseAfter: Timestamp,
    ownerConfirmed: Schema.Boolean,
  }),
  Schema.Struct({ status: Schema.Literals(['cancelled', 'expired', 'completed']) }),
  Schema.Struct({
    status: Schema.Literal('ready'),
    ...EnrolmentSession.fields,
    wrappedUmk: Ciphertext,
    setId: SetId,
    generation: Generation,
    resealedShares: Schema.Array(Ciphertext),
  }),
])

export class RecoveryApi extends HttpApiGroup.make('recovery')
  .add(
    HttpApiEndpoint.post('kit', '/kit', {
      payload: Schema.Struct({ kitId: Bytes(16, 16), authKey: AuthKey }),
      success: Created(
        Schema.Struct({
          ...EnrolmentSession.fields,
          wrappedUmk: Ciphertext,
        }),
      ),
      error: [Unauthorized, RateLimited],
    }).middleware(AuthRateLimit),
  )
  .prefix('/api/recovery') {}

const HelperInviteState = Schema.Struct({
  id: InviteId,
  expiresAt: Timestamp,
  /** Set once somebody opened the link, typed the spoken code and redeemed it. */
  redeemed: Schema.NullOr(
    Schema.Struct({
      accountId: AccountId,
      signPk: PublicKey,
      boxPk: PublicKey,
      bindingMac: Digest,
    }),
  ),
})

/**
 * Trusted-relative recovery (docs/architecture/trusted-recovery.md). The server holds sealed shares
 * and a wrap it cannot open; it enforces the gate (threshold, wait, cancel) and never sees keys.
 */
export class SocialRecoveryApi extends HttpApiGroup.make('socialRecovery')
  .add(
    // Replaces any earlier set (shares, wrap and open requests). A passkey, password or recovery
    // page proves the person is there; so does a finished recovery (`recovery-request`).
    HttpApiEndpoint.put('configureSocial', '/social', {
      payload: SocialRecoveryConfig,
      success: HttpApiSchema.NoContent,
      error: [BadRequest, Conflict, Forbidden],
    }).middleware(Authentication),
    HttpApiEndpoint.post('removeSocial', '/social/remove', {
      payload: Schema.Struct({ proof: FreshProof }),
      success: HttpApiSchema.NoContent,
      error: Forbidden,
    }).middleware(Authentication),
    HttpApiEndpoint.get('mySocial', '/social', {
      success: Schema.Struct({
        /** The number of the newest set ever made, 0 for none. The next set takes one more. */
        lastGeneration: Schema.Int,
        set: Schema.NullOr(
          Schema.Struct({
            setId: SetId,
            generation: Generation,
            threshold: Threshold,
            delaySeconds: DelaySeconds,
            createdAt: Timestamp,
            trustees: Schema.Array(
              Schema.Struct({ trusteeId: AccountId, accepted: Schema.Boolean }),
            ),
          }),
        ),
      }),
    }).middleware(Authentication),
    // The shares sealed to the caller as a trustee.
    HttpApiEndpoint.get('heldShares', '/shares', {
      success: Schema.Array(
        Schema.Struct({
          accountId: AccountId,
          setId: SetId,
          generation: Generation,
          threshold: Threshold,
          delaySeconds: DelaySeconds,
          sealedShare: Ciphertext,
          accepted: Schema.Boolean,
        }),
      ),
    }).middleware(Authentication),
    // The trustee's phone checked the owner's signature and keeps the share.
    HttpApiEndpoint.post('acceptShare', '/shares/:accountId/accept', {
      params: { accountId: AccountId },
      payload: Schema.Struct({ setId: SetId }),
      success: HttpApiSchema.NoContent,
      error: NotFound,
    }).middleware(Authentication),
    // The trustee steps down: their share row goes, and the owner is told when they next look.
    HttpApiEndpoint.post('leaveShare', '/shares/:accountId/leave', {
      params: { accountId: AccountId },
      success: HttpApiSchema.NoContent,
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
      success: Created(Schema.Struct({ id: RecoveryRequestId, createdAt: Timestamp })),
      error: RateLimited,
    }).middleware(AuthRateLimit),
    // Open requests for the caller's own account, and for accounts whose shares the caller holds.
    HttpApiEndpoint.get('requests', '/requests', {
      success: Schema.Array(PendingRequest),
    }).middleware(Authentication),
    // A phone of the account says the request is the owner's own. `approval` is
    // `signOwnerApproval`, checked here with the account's identity key and again by each trustee.
    HttpApiEndpoint.post('confirm', '/requests/:requestId/confirm', {
      params: { requestId: RecoveryRequestId },
      payload: Schema.Struct({ approval: Signature }),
      success: HttpApiSchema.NoContent,
      error: [Forbidden, NotFound],
    }).middleware(Authentication),
    HttpApiEndpoint.post('respond', '/requests/:requestId/responses', {
      params: { requestId: RecoveryRequestId },
      // `approval` is the trustee's `recovery-approval` signature, checked with their account key.
      payload: Schema.Struct({ resealedShare: Ciphertext, approval: Signature }),
      success: HttpApiSchema.NoContent,
      error: [Forbidden, NotFound, Conflict],
    }).middleware(Authentication),
    // The requester proves they created the request; knowing its id is not enough.
    HttpApiEndpoint.post('collect', '/requests/:requestId/collect', {
      params: { requestId: RecoveryRequestId },
      payload: Schema.Struct({ proof: Digest }),
      success: CollectedRecovery,
      error: [NotFound, RateLimited],
    }).middleware(AuthRateLimit),
    // Any device of the account cancels alone. A listed trustee's call counts as one of the two
    // trustee cancellations it takes (`recoveryCancelled` in @tawi/crypto/wire).
    HttpApiEndpoint.delete('cancel', '/requests/:requestId', {
      params: { requestId: RecoveryRequestId },
      success: HttpApiSchema.NoContent,
      error: NotFound,
    }).middleware(Authentication),
  )
  .prefix('/api/recovery') {}

/** The link that asks someone to be a trusted person (`createHelperInvite` in @tawi/crypto). */
export class HelperInvitesApi extends HttpApiGroup.make('helperInvites')
  .add(
    HttpApiEndpoint.post('create', '/', {
      payload: Schema.Struct({
        id: InviteId,
        proofHash: Digest,
        sealedNote: Ciphertext,
        expiresAt: Timestamp,
      }),
      success: Created(Schema.Struct({ id: InviteId })),
      error: [Conflict, Forbidden],
    }).middleware(Authentication),
    HttpApiEndpoint.get('list', '/', {
      success: Schema.Array(HelperInviteState),
    }).middleware(Authentication),
    HttpApiEndpoint.delete('revoke', '/:inviteId', {
      params: { inviteId: InviteId },
      success: HttpApiSchema.NoContent,
    }).middleware(Authentication),
    HttpApiEndpoint.post('open', '/:inviteId/open', {
      params: { inviteId: InviteId },
      payload: Schema.Struct({ proof: Digest }),
      success: Schema.Struct({ sealedNote: Ciphertext, expiresAt: Timestamp }),
      error: NotFound,
    }).middleware(Authentication),
    HttpApiEndpoint.post('redeem', '/:inviteId/redeem', {
      params: { inviteId: InviteId },
      payload: Schema.Struct({ proof: Digest, bindingMac: Digest }),
      success: HttpApiSchema.NoContent,
      error: [Conflict, NotFound],
    }).middleware(Authentication),
  )
  .prefix('/api/helper-invites') {}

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
 * One signed membership log entry (`createLogEntry` in @tawi/crypto), plaintext. The Worker checks
 * every entry of a request with `checkLogAppend` from `@tawi/crypto/wire`, which runs the same
 * rules as readers (so `identity changed` is refused in the pilot), and verifies the signatures it
 * returns. It holds only facts the server already knows.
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
 * Every removal, demotion and device revocation comes with its key rotation. The
 * tree's Durable Object runs it: it stops accepting pushes, checks `seenSeq` and the cutoffs
 * (`checkRotation`), applies the entries, wraps and keyrings in one D1 batch with compare-and-set
 * on the log position and the epoch, adopts the new epoch and only then accepts pushes again. A
 * conflict means someone else wrote first: sync and rebuild.
 */
const StreamKind = Schema.Literals([
  'update',
  'snapshot',
  'inbox',
  'details-update',
  'details-snapshot',
  'details-inbox',
])

/** One device's stream of one kind, named by the device's signing key. */
export const StreamName = Schema.Struct({ devicePk: PublicKey, kind: StreamKind })

export const RotateKey = Schema.Struct({
  // The last sync sequence number the owner had processed. The Durable Object refuses the rotation
  // if it has accepted anything since (data-schema §2.4).
  seenSeq: Seq,
  // Streams the owner was shown and chose to leave behind. Any other stream with an envelope in the
  // closing epoch needs a cutoff at its newest one, or the answer is `OmittedStreams` (review 3,
  // H1). The envelopes left behind are kept.
  dropped: Schema.Array(StreamName).check(Schema.isMaxLength(4096)),
  logEntries: Schema.Array(LogEntry).check(Schema.isBetweenLength(1, 16)),
  keyWraps: Schema.Array(KeyWrap),
  sealedKeyrings: SealedKeyrings,
})

export class TreesApi extends HttpApiGroup.make('trees')
  .add(
    HttpApiEndpoint.post('create', '/', {
      payload: CreateTree,
      success: Created(TreeSummary),
      error: [Forbidden, Conflict, NotImplemented],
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
    // For owners: who used a link to this tree and waits, whoever made the link. None of it counts
    // until it agrees with the invite record in the tree's inbox (crypto-design §7).
    HttpApiEndpoint.get('newcomers', '/:treeId/newcomers', {
      params: { treeId: TreeId },
      success: Schema.Array(
        Schema.Struct({
          inviteId: InviteId,
          accountId: AccountId,
          signPk: PublicKey,
          boxPk: PublicKey,
          role: TreeRole,
          /** Null from an app too old to sign. */
          signature: Schema.NullOr(Signature),
        }),
      ),
      error: [Forbidden, NotFound, NotImplemented],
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
      error: [Forbidden, NotFound, Conflict, OmittedStreams, NotImplemented],
    }),
    HttpApiEndpoint.get('membershipLog', '/:treeId/membership-log', {
      params: { treeId: TreeId },
      query: { after: Schema.optional(Schema.NumberFromString) },
      success: Schema.Array(LogEntry),
      error: [NotFound, NotImplemented],
    }),
    // For changes that take nothing away (a member added, a promotion). Anything else goes through
    // `rotateKey`; the Worker refuses a `key rotated` entry here.
    HttpApiEndpoint.post('appendMembershipLog', '/:treeId/membership-log', {
      params: { treeId: TreeId },
      payload: Schema.Struct({ logEntry: LogEntry, keyWraps: Schema.Array(KeyWrap) }),
      success: HttpApiSchema.NoContent,
      error: [Forbidden, NotFound, Conflict, NotImplemented],
    }),
  )
  .middleware(Authentication)
  .prefix('/api/trees') {}

// ---------------------------------------------------------------- vault
/**
 * The account's vault: one sealed record under the vault key, with the newest membership log head
 * the account has verified for each tree. The server cannot read it and holds one version number;
 * a write names the version it replaces, and the new version is that number plus one (the record
 * itself carries the new number, so the server cannot show one record under another).
 */
const VaultVersion = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 0xffffffff }))
export const VaultRecord = Schema.Struct({ version: VaultVersion, sealed: Ciphertext })

export class VaultApi extends HttpApiGroup.make('vault')
  .add(
    // `null` until the first write: an expected answer, not a failed request.
    HttpApiEndpoint.get('get', '/', { success: Schema.NullOr(VaultRecord) }),
    HttpApiEndpoint.put('put', '/', {
      payload: Schema.Struct({
        expectedVersion: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 0xfffffffe })),
        sealed: Ciphertext,
      }),
      success: Schema.Struct({ version: VaultVersion }),
      error: Conflict,
    }),
  )
  .middleware(Authentication)
  .prefix('/api/vault') {}

// ---------------------------------------------------------------- invites (WP-14)
/** `view` joins this list after the pilot. */
const InviteMode = Schema.Literals(['join'])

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
    // Pilot (brief 32): join invites only, created by owners only (`mayCreateInvite` in
    // @tawi/crypto/wire). Editor invites (brief 30) and view links (brief 21) are deferred; until
    // then `mode: 'view'` is refused as a bad request.
    HttpApiEndpoint.post('create', '/', {
      payload: Schema.Struct({
        id: InviteId,
        targetKind: Schema.Literals(['tree', 'group']),
        targetId: Schema.String,
        role: Schema.Literals(['owner', 'editor', 'viewer', 'member']),
        proofHash: Digest,
        sealedPayload: Ciphertext,
        mode: InviteMode,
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
        mode: InviteMode,
        expiresAt: Timestamp,
      }),
      error: [NotFound, NotImplemented],
    }).middleware(AuthRateLimit),
    HttpApiEndpoint.post('redeem', '/:inviteId/redemptions', {
      params: { inviteId: InviteId },
      payload: Schema.Struct({
        proof: Digest,
        bindingMac: Digest,
        /** `signRedemption` in @tawi/crypto. Older apps leave it out. */
        signature: Schema.optionalKey(Signature),
      }),
      success: Created(
        Schema.Struct({ status: Schema.Literals(['pending', 'approved', 'declined']) }),
      ),
      error: [NotFound, Conflict, NotImplemented],
    }).middleware(Authentication),
    // For the invite's creator, who alone can check the binding MACs. The keys here count for
    // nothing until a MAC verifies. (After the pilot an editor then posts an attestation to the
    // tree's inbox.)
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

// ---------------------------------------------------------------- forms
/** The largest body a relative may send: one sealed answer and the link's token. */
export const maxFormAnswerBodyBytes = 96 * 1024
/** The most photos one answer may come with. Each is one file of up to `maxBlobBytes`. */
export const maxAnswerPhotos = 3

/**
 * "Ask for their side": a keeper makes a link, a relative with no account leaves a sealed answer,
 * and the keeper collects it. The server never learns which person a link is about.
 */
export class FormsApi extends HttpApiGroup.make('forms')
  .add(
    // Owners and editors of the tree. The link works for 14 days.
    HttpApiEndpoint.post('create', '/', {
      // `record` is what the keeper's phones need to use the answers, sealed so that the server
      // cannot read it.
      payload: Schema.Struct({
        id: FormLinkId,
        treeId: TreeId,
        tokenHash: Digest,
        record: Bytes(1, 512),
      }),
      success: Created(Schema.Struct({ expiresAt: Timestamp })),
      error: [Forbidden, NotFound, Conflict],
    }).middleware(Authentication),
    // Answers to the caller's own links, in trees the caller may still change.
    HttpApiEndpoint.get('collect', '/answers', {
      success: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          linkId: FormLinkId,
          sealed: Ciphertext,
          receivedAt: Timestamp,
          record: Schema.NullOr(Ciphertext),
        }),
      ),
    }).middleware(Authentication),
    // The ids of what `collect` would return, for asking often whether anything new has come.
    HttpApiEndpoint.get('waiting', '/answers/waiting', {
      success: Schema.Array(Schema.String),
    }).middleware(Authentication),
    // Public. An unknown, a cancelled and an expired link look the same; `Conflict` means the link
    // is full. Limited per address and per token. The Worker counts the body as it reads it, up to
    // `maxFormAnswerBodyBytes`.
    HttpApiEndpoint.post('submit', '/answers', {
      // `photos` are the ids `sendPhoto` gave. `BadRequest` if one of them is no longer held.
      payload: Schema.Struct({
        token: Digest,
        sealed: Ciphertext,
        photos: Schema.optionalKey(
          Schema.Array(Schema.String).check(Schema.isMaxLength(maxAnswerPhotos)),
        ),
      }),
      success: HttpApiSchema.NoContent,
      error: [BadRequest, NotFound, Conflict, PayloadTooLarge, RateLimited],
    }).middleware(AuthRateLimit),
    // Public, with the limits of `submit`. Takes one sealed photo, before the answer it goes with.
    // It is deleted if no answer claims it. The header keeps the token out of the URL.
    HttpApiEndpoint.post('sendPhoto', '/photos', {
      headers: Schema.Struct({ 'x-tawi-form-token': Digest }),
      payload: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array()),
      success: Created(Schema.Struct({ id: Schema.String })),
      error: [BadRequest, NotFound, PayloadTooLarge, PhotoSpaceFull, RateLimited],
    }).middleware(AuthRateLimit),
    // For whoever `collect` gives the answer to.
    HttpApiEndpoint.get('photo', '/answers/:answerId/photos/:photoId', {
      params: { answerId: Schema.String, photoId: Schema.String },
      success: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array()),
      error: [NotFound],
    }).middleware(Authentication),
    // Public. Says whether `submit` would take an answer, with the same refusals and limits, so that
    // a relative is told before typing. A POST keeps the token out of the URL.
    HttpApiEndpoint.post('check', '/check', {
      payload: Schema.Struct({ token: Digest }),
      success: HttpApiSchema.NoContent,
      error: [NotFound, Conflict, RateLimited],
    }).middleware(AuthRateLimit),
    // Whoever made the link, once the answer is safely in the family's inbox and any photos with
    // it are decided on. `NotFound` for anyone else, and for an answer already deleted.
    HttpApiEndpoint.delete('deleteAnswer', '/answers/:answerId', {
      params: { answerId: Schema.String },
      success: HttpApiSchema.NoContent,
      error: [NotFound],
    }).middleware(Authentication),
    // Whoever made the link. Its answers and photos are deleted with it. Succeeds if there is nothing to cancel.
    HttpApiEndpoint.delete('cancel', '/:linkId', {
      params: { linkId: FormLinkId },
      success: HttpApiSchema.NoContent,
    }).middleware(Authentication),
  )
  .prefix('/api/forms') {}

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
export const maxBlobBytes = 150 * 1024
/** The most one family's blobs may take up together. */
export const maxFamilyBlobBytes = 100 * 1024 * 1024
/** Blobs one account may upload in any 24 hours, across its families. A photo is two blobs. */
export const maxUploadsPerDay = 500

/** How long a blob marked unused is kept, so that the photo can come back. */
export const unusedBlobDays = 30
/** The most blobs one request may mark each way. */
export const maxMarkedBlobs = 500

export const BlobReceipt = Schema.Struct({ id: BlobId, paddedBytes: Schema.Int })
/** A stored blob, and whether it is marked unused. */
export const BlobListed = Schema.Struct({ id: BlobId, unused: Schema.Boolean })
const MarkedBlobs = Schema.Array(BlobId).check(Schema.isMaxLength(maxMarkedBlobs))

export class BlobsApi extends HttpApiGroup.make('blobs')
  .add(
    // The body is the encrypted blob, already padded to a Padmé size (see `padme`).
    // Content-Length is required and must equal the padded size.
    HttpApiEndpoint.put('upload', '/:treeId/blobs/:blobId', {
      params: { treeId: TreeId, blobId: BlobId },
      payload: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array()),
      success: Created(BlobReceipt),
      error: [
        BadRequest,
        Forbidden,
        NotFound,
        Conflict,
        PayloadTooLarge,
        PhotoSpaceFull,
        TooManyUploadsToday,
      ],
    }),
    HttpApiEndpoint.get('download', '/:treeId/blobs/:blobId', {
      params: { treeId: TreeId, blobId: BlobId },
      success: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array()),
      error: [Forbidden, NotFound],
    }),
    HttpApiEndpoint.get('list', '/:treeId/blobs', {
      params: { treeId: TreeId },
      success: Schema.Array(BlobListed),
      error: [Forbidden, NotFound],
    }),
    // The server cannot read the tree, so an editor's phone says which blobs nothing in it points
    // to, and which something does. An unused one is kept for `unusedBlobDays`, then deleted.
    HttpApiEndpoint.post('mark', '/:treeId/blobs/marks', {
      params: { treeId: TreeId },
      payload: Schema.Struct({ unused: MarkedBlobs, inUse: MarkedBlobs }),
      success: HttpApiSchema.NoContent,
      error: [Forbidden, NotFound],
    }),
  )
  .middleware(Authentication)
  .prefix('/api/trees') {}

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
  .add(SocialRecoveryApi)
  .add(HelperInvitesApi)
  .add(TreesApi)
  .add(VaultApi)
  .add(InvitesApi)
  .add(FormsApi)
  .add(GroupsApi)
  .add(BlobsApi)
  .add(TelemetryApi)
  .add(FeedbackApi)
  .add(WaitlistApi)
  .middleware(RequestValidation)
  .middleware(ApiRateLimit) {}
