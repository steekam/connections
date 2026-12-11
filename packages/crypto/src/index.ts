// Public API of @tawi/crypto. Secret keys are opaque handles (see handles.ts); nothing exported
// here returns raw key bytes. Values that must leave the device by design are documented where
// they are returned: recovery words and QR text, invite fragments and spoken codes, auth keys and
// invite proofs sent to the server. FORMATS.md documents every byte layout.

export { init, loadSumo } from './sodium'
export { CryptoError, type CryptoErrorCode } from './errors'
export type { SecretHandle } from './handles'

export {
  type DeviceCertificateFields,
  type DeviceKey,
  type Identity,
  type IdentityHistory,
  type PublicIdentity,
  generateDeviceKey,
  type OpenedKeyBundle,
  generateIdentity,
  identityFingerprint,
  issueDeviceCertificate,
  openKeyBundle,
  safetyCode,
  sealKeyBundle,
  sign,
  signMasterKeyRotation,
  unwrapDeviceKey,
  verify,
  verifyDeviceCertificate,
  wrapDeviceKey,
} from './identity'

export {
  IDENTITY_CHECK_WORDS,
  type ConfirmedIdentityRecord,
  type IdentityCheck,
  type IdentitySource,
  type VerifiedIdentity,
  confirmSafetyCode,
  exportConfirmedIdentity,
  importConfirmedIdentity,
  identityCheckFromText,
  identityCheckFromWords,
  identityQrText,
  verifyNewcomerCode,
  verifyScannedIdentity,
} from './verified-identity'

export { type QrTextKind, qrTextKind } from './qr'

export {
  MIN_PASSWORD_LENGTH,
  PASSPHRASE_WORDS,
  type PasswordWeakness,
  createPasswordUnlock,
  generatePassphrase,
  passwordWeakness,
} from './password'

export {
  type AccountVault,
  emptyAccountVault,
  mergeAccountVaults,
  openAccountVault,
  sameAccountVault,
  sealAccountVault,
  vaultAnchor,
  withOpenTree,
  withTreeHead,
  withTreeMe,
} from './account-vault'

export { type MasterKeyRotation, type RotationReason, rotateMasterKey } from './rotate'

export {
  type LocalKey,
  type UnlockKey,
  type UnlockMethod,
  type UserMasterKey,
  type VaultKey,
  decryptLocal,
  deriveVaultKey,
  encryptLocal,
  generateLocalKey,
  generateUserMasterKey,
  unwrapLocalKey,
  unwrapUserMasterKey,
  wrapLocalKey,
  wrapUserMasterKey,
} from './umk'

export {
  MAX_MEMLIMIT,
  MAX_OPSLIMIT,
  MIN_MEMLIMIT,
  MIN_OPSLIMIT,
  type PasswordParams,
  type PasswordUnlock,
  derivePasskeyUnlock,
  derivePasswordUnlock,
  passkeyPrfSalt,
} from './unlock'

export {
  type BlobKey,
  type KeyCommitments,
  type TreeKey,
  type TreeKeyring,
  type UnwrapExpectation,
  generateBlobKey,
  generateDetailsKey,
  generateTreeKey,
  keyringOf,
  openBlobKey,
  openKeyring,
  sealBlobKey,
  sealKeyring,
  treeKeyCommitment,
  unwrapTreeKey,
  wrapTreeKey,
} from './tree-keys'

export {
  type EnvelopeContent,
  type EnvelopeSigner,
  type OpenedEnvelope,
  NO_LOG_HEAD,
  ReplayGuard,
  type ReplayGuardState,
  type SealEnvelopeInput,
  type StreamPosition,
  chainPositionOf,
  envelopeHash,
  sealChain,
  sealEnvelope,
} from './envelope'
export {
  ClientIdRegistry,
  type ConfirmedEnvelopes,
  type EnvelopeVerdict,
  type TreeEnvelopeContext,
  confirmClosedEnvelopes,
  openTreeEnvelope,
  openVaultEnvelope,
} from './acceptance'
export {
  type EpochGrant,
  type ForeignKeyRecord,
  type IdentityChange,
  type LogAnchor,
  type LogHead,
  type LogReader,
  type LogRules,
  type Member,
  type MembershipView,
  type NewLogEvent,
  createLogEntry,
  identityForTree,
  logHeadOf,
  replayMembershipLog,
  retireMovedIdentities,
} from './membership'
export { type PlannedRotation, type RotationChange, planRotation } from './tree-rotation'
export {
  CHAIN_START,
  type ChainPosition,
  type Cutoff,
  type EnvelopeHeader,
  type EnvelopeKind,
  type KeyScope,
  type MemberRole,
  envelopeScope,
  mayWrite,
  parseEnvelopeHeader,
} from './wire'

export type { MasterKeyRotationRequest, StreamName } from './server-rules'

export { type BlobContext, type EncryptedBlob, blobHash, decryptBlob, encryptBlob } from './blob'

export {
  RECOVERY_WORD_COUNT,
  type RecoveryKit,
  type RecoveryKitKeys,
  type RecoveryWordCheck,
  checkRecoveryWords,
  generateRecoveryKit,
  recoveryKitFromQrText,
  recoveryKitFromWords,
  recoveryKitKeys,
  recoveryKitQrText,
  recoveryKitWords,
  suggestRecoveryWords,
} from './recovery-kit'

export {
  DEFAULT_RECOVERY_DELAY_SECONDS,
  DEFAULT_THRESHOLD,
  MIN_IDENTITY_CHECKS,
  MAX_TRUSTEES,
  MIN_THRESHOLD,
  MIN_TRUSTEES,
  REQUEST_WORD_COUNT,
  type HeldRecoveryShare,
  type RecoveredAccount,
  type RecoveryRequest,
  type RecoverySighting,
  type SocialRecoverySetup,
  acceptRecoveryShare,
  allowedSetShape,
  approveRecoveryRequest,
  combineRecoveryShares,
  createRecoveryRequest,
  createSocialRecovery,
  observeRecoveryRequest,
  recoveryIdentityCheck,
  recoveryRequestFromSecret,
  recoveryRequestProof,
  recoveryRequestProofHash,
  recoveryRequestSecret,
  recoveryRequestWords,
  resealShareForRequest,
  signOwnerApproval,
  verifyOwnerApproval,
} from './social-recovery'

export {
  type CreatedHelperInvite,
  type HelperInviteNote,
  createHelperInvite,
  openHelperNote,
} from './helper-invite'

export { type ApprovalKind, recoveryApprovalMessage } from './recovery-approval'

export {
  DEVICE_LINK_TTL_MS,
  type DeviceLinkRequest,
  type LinkedAccount,
  type LinkedTree,
  type PendingDeviceLink,
  type Reauthentication,
  type ScannedDeviceLink,
  createDeviceLinkRequest,
  deviceLinkProof,
  deviceLinkProofHash,
  deviceLinkQrText,
  openDeviceLink,
  parseDeviceLinkQrText,
  sealDeviceLink,
} from './device-link'

export {
  type CreateInviteOptions,
  type CreatedInvite,
  type InviteDetails,
  type InviteKeys,
  type InviteLink,
  type InviteMode,
  type InvitePayload,
  type InviteRole,
  createInvite,
  inviteBindingMac,
  inviteProofHash,
  inviteSignPublicKey,
  openInvitePayload,
  parseInviteFragment,
  signRedemption,
  unlockInvite,
  verifyInviteBinding,
} from './invite'

export { type InviteeKeys, type SignedRedemption, isSignedRedemption } from './invite-signature'

export {
  type InviteAttestation,
  admitInvitee,
  createInviteAttestation,
  readInviteAttestation,
} from './invite-attestation'

export {
  type BackupInfo,
  type BackupSecret,
  decryptBackup,
  encryptBackup,
  inspectBackup,
} from './backup'
export {
  refKeysOf,
  sealRemoteRef,
  openRemoteRef,
  type RefKeys,
  type RemoteRef,
} from './same-as-ref'
export {
  type CreatedFormLink,
  type FormLink,
  createFormLink,
  formSuggestionId,
  openFormAnswer,
  openFormPhoto,
  parseFormLink,
  sealFormAnswer,
  sealFormPhoto,
} from './form-link'
export { type FormLinkRecordFields, openFormLinkRecord, sealFormLinkRecord } from './form-record'
