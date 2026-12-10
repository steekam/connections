// Fixed test vectors for every format (vectors.json). Deterministic formats are re-encoded and
// compared byte for byte. Formats whose randomness lives inside libsodium or the Shamir library
// (sealed boxes, secretstream, shares) are stored once and checked by decoding them.
// Regenerate with `pnpm --filter @tawi/crypto vectors:generate`; a diff means a format changed.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, test } from 'vitest'
import { decryptBackup, encryptBackup } from '../src/backup'
import { blobHash, decryptBlob, encryptBlob } from '../src/blob'
import {
  createDeviceLinkRequest,
  deviceLinkProof,
  deviceLinkQrText,
  openDeviceLink,
  parseDeviceLinkQrText,
  sealDeviceLink,
} from '../src/device-link'
import { ReplayGuard, envelopeHash, openEnvelope, sealEnvelope } from '../src/envelope'
import { reveal } from '../src/handles'
import { logEntryHash } from '../src/log-wire'
import { createLogEntry, logHeadOf, replayMembershipLog } from '../src/membership'
import {
  type Identity,
  deviceKeySeed,
  generateDeviceKey,
  generateIdentity,
  identityFingerprint,
  identitySignSecret,
  issueDeviceCertificate,
  openKeyBundle,
  safetyCode,
  sealKeyBundle,
  sign,
  unwrapDeviceKey,
  verify,
  verifyDeviceCertificate,
  wrapDeviceKey,
} from '../src/identity'
import {
  createInvite,
  inviteBindingMac,
  inviteSignPublicKey,
  openInvitePayload,
  parseInviteFragment,
  signRedemption,
  unlockInvite,
} from '../src/invite'
import { isSignedRedemption } from '../src/invite-signature'
import {
  generateRecoveryKit,
  recoveryKitFromQrText,
  recoveryKitKeys,
  recoveryKitQrText,
  recoveryKitWords,
} from '../src/recovery-kit'
import { init } from '../src/sodium'
import {
  acceptRecoveryShare,
  combineRecoveryShares,
  createRecoveryRequest,
  createSocialRecovery,
  observeRecoveryRequest,
  recoveryRequestProof,
  recoveryRequestWords,
  resealShareForRequest,
  signOwnerApproval,
} from '../src/social-recovery'
import {
  identityCheckFromText,
  identityCheckFromWords,
  identityCheckText,
  identityCheckWords,
  identityQrText,
} from '../src/verified-identity'
import {
  generateBlobKey,
  generateDetailsKey,
  generateTreeKey,
  keyringOf,
  openBlobKey,
  openKeyring,
  rotateTreeKey,
  sealBlobKey,
  treeKeyCommitment,
  treeKeyFromBytes,
  treeSubkey,
  unwrapTreeKey,
  wrapTreeKey,
} from '../src/tree-keys'
import {
  decryptLocal,
  deriveVaultKey,
  encryptLocal,
  generateLocalKey,
  generateUserMasterKey,
  unwrapLocalKey,
  unwrapUserMasterKey,
  wrapLocalKey,
  wrapUserMasterKey,
} from '../src/umk'
import { createHelperInvite, openHelperNote } from '../src/helper-invite'
import { recoveryApprovalMessage } from '../src/recovery-approval'
import { signDetached, verifyDetached } from '../src/primitives'
import { createPasswordParams, derivePasskeyUnlock, derivePasswordUnlock } from '../src/unlock'
import { bytes, hex, skipping, unhex, useDeterministicRandom, verified } from './helpers'

const FILE = join(import.meta.dirname, 'vectors.json')
const WRITE = process.env['TAWI_WRITE_VECTORS'] === '1'

const PASSWORD = 'mango-river-1948'
const BACKUP_PASSWORD = 'backup password é'
const CREATED_AT = 1_795_000_000_000
const BODY = bytes('a merged Yjs update')
const SEALED_PLAINTEXT = bytes('Wanjiru, daughter of Njeri')
const BLOB_CONTEXT = { treeId: 'tree-1', blobId: 'blob-1' }

async function build() {
  const restore = useDeterministicRandom('tawi-vectors-v1')
  try {
    const umk = generateUserMasterKey()
    const identity = generateIdentity()
    const device = generateDeviceKey()
    const localKey = generateLocalKey()
    const certificate = issueDeviceCertificate(identity, {
      accountId: 'account-1',
      deviceId: 'device-1',
      devicePublicKey: device.publicKey,
      createdAt: CREATED_AT,
    })

    const passwordParams = createPasswordParams()
    const password = await derivePasswordUnlock(PASSWORD, passwordParams)
    const prfOutput = unhex('11'.repeat(32))
    const passkey = derivePasskeyUnlock(prfOutput)
    const kit = generateRecoveryKit()
    const kitKeys = recoveryKitKeys(kit)

    const tree = generateTreeKey('tree-1')
    const ring1 = keyringOf(tree)
    const rotation = rotateTreeKey(ring1, [verified(identity, 'account-1')])
    const tree2 = rotation.keyring.current
    const blobKey = generateBlobKey()
    const vaultKey = deriveVaultKey(umk, 'account-1')

    const content = {
      authorAccountId: 'account-1',
      createdAt: CREATED_AT,
      clientIds: [1, 4_294_967_295],
      body: BODY,
      deviceId: 'device-1',
      after: { counter: 6, hash: unhex('33'.repeat(32)) },
      logHead: { seq: 2, hash: unhex('22'.repeat(32)) },
      stateVector: bytes('state vector'),
    }
    const envelopes = {
      update: sealEnvelope(tree, device, { ...content, kind: 'update' }),
      snapshot: sealEnvelope(tree2, device, { ...content, kind: 'snapshot' }),
      inbox: sealEnvelope(tree, device, { ...content, kind: 'inbox' }),
      vault: sealEnvelope(vaultKey, device, { ...content, kind: 'vault' }),
    }

    const linkRequest = createDeviceLinkRequest(CREATED_AT)
    const recoveryRequest = createRecoveryRequest()

    const details = generateDetailsKey('tree-1')
    const detailsEnvelope = sealEnvelope(details, device, { ...content, kind: 'details-update' })

    const genesis = createLogEntry({
      treeId: 'tree-1',
      after: undefined,
      deviceKey: device,
      certificate,
      at: CREATED_AT,
      event: {
        type: 'tree-created',
        accountId: 'account-1',
        owner: identity,
        treeKey: tree,
        detailsKey: details,
      },
    })
    const secondEntry = createLogEntry({
      treeId: 'tree-1',
      after: await logHeadOf(genesis),
      deviceKey: device,
      certificate,
      at: CREATED_AT,
      event: {
        type: 'key-rotated',
        treeKey: tree2,
        detailsKey: rotateTreeKey(keyringOf(details), [verified(identity, 'account-1')]).keyring
          .current,
        cutoffs: [
          {
            devicePublicKey: device.publicKey,
            kind: 'update',
            counter: 7,
            hash: envelopeHash(envelopes.update),
          },
        ],
      },
    })

    const inviteBase = {
      logHead: { seq: 2, hash: unhex('22'.repeat(32)) },
      treeId: 'tree-1',
      inviter: identity,
      inviterAccountId: 'account-1',
      inviterName: 'Wanjiru',
      treeTitleHint: 'Kamau family',
    }
    const join = await createInvite({
      ...inviteBase,
      inviteId: 'invite-join',
      mode: 'join',
      role: 'editor',
    })
    const view = await createInvite({
      ...inviteBase,
      inviteId: 'invite-view',
      mode: 'view',
      role: 'viewer',
      treeKey: tree,
    })
    const spoken = await createInvite({
      ...inviteBase,
      inviteId: 'invite-code',
      mode: 'join',
      role: 'viewer',
      withSpokenCode: true,
    })
    const invitee = {
      accountId: 'account-2',
      signPublicKey: identity.signPublicKey,
      boxPublicKey: identity.boxPublicKey,
    }

    const base = {
      identity: {
        signPublicKey: hex(identity.signPublicKey),
        boxPublicKey: hex(identity.boxPublicKey),
        safetyCode: safetyCode(identity.signPublicKey, identity.boxPublicKey),
        fingerprint: hex(identityFingerprint(identity.signPublicKey, identity.boxPublicKey)),
      },
      keyBundle: hex(sealKeyBundle(umk, identity, 'account-1', 1)),
      device: {
        publicKey: hex(device.publicKey),
        certificate: hex(certificate),
        signature: hex(sign(device, 'note', bytes('event'))),
      },
      umkWraps: {
        password: hex(wrapUserMasterKey(password.unlockKey, umk, 'account-1')),
        passkey: hex(wrapUserMasterKey(passkey, umk, 'account-1')),
        recoveryKit: hex(wrapUserMasterKey(kitKeys.unlockKey, umk, 'account-1')),
      },
      password: {
        password: PASSWORD,
        salt: hex(passwordParams.salt),
        opslimit: passwordParams.opslimit,
        memlimit: passwordParams.memlimit,
        authKey: hex(password.authKey),
      },
      passkey: { prfOutput: hex(prfOutput) },
      keyWraps: {
        localKey: hex(wrapLocalKey(umk, localKey, 'device-1')),
        deviceKey: hex(wrapDeviceKey(localKey, device, 'device-1')),
      },
      localData: hex(encryptLocal(localKey, 'docs:tree-1', SEALED_PLAINTEXT)),
      detailsEnvelope: hex(detailsEnvelope),
      envelopeHash: hex(envelopeHash(envelopes.update)),
      membershipLog: {
        entries: [hex(genesis), hex(secondEntry)],
        hashes: [hex(await logEntryHash(genesis)), hex(await logEntryHash(secondEntry))],
      },
      treeKey: {
        commitment: hex(treeKeyCommitment(tree)),
        subkeys: {
          doc: hex(treeSubkey(tree, 'doc')),
          inbox: hex(treeSubkey(tree, 'inbox')),
          ref: hex(treeSubkey(tree, 'ref')),
          ring: hex(treeSubkey(tree, 'ring')),
          blobKey: hex(treeSubkey(tree, 'blob-key')),
        },
      },
      rotation: {
        sealedKeyring: hex(rotation.sealedKeyring),
        commitment: hex(rotation.commitment),
      },
      blobKey: hex(sealBlobKey(tree, blobKey, 'blob-1')),
      envelopes: {
        update: hex(envelopes.update),
        snapshot: hex(envelopes.snapshot),
        inbox: hex(envelopes.inbox),
        vault: hex(envelopes.vault),
      },
      recoveryKit: {
        words: (await recoveryKitWords(kit)).join(' '),
        qrText: recoveryKitQrText(kit),
        kitId: hex(kitKeys.kitId),
        authKey: hex(kitKeys.authKey),
      },
      deviceLinkQrText: deviceLinkQrText(linkRequest),
      deviceLinkProof: hex(deviceLinkProof(linkRequest)),
      recoveryRequestWords: recoveryRequestWords(recoveryRequest.publicKey).join(' '),
      recoveryRequestProof: hex(recoveryRequestProof(recoveryRequest)),
      identityQrText: identityQrText('account-1', identity),
      identityCheck: {
        text: identityCheckText(
          'account-1',
          identityFingerprint(identity.signPublicKey, identity.boxPublicKey),
        ),
        words: identityCheckWords(
          identityFingerprint(identity.signPublicKey, identity.boxPublicKey),
        ).join(' '),
      },
      invites: {
        join: {
          fragment: join.fragment,
          proofHash: hex(join.proofHash),
          sealedPayload: hex(join.sealedPayload),
          bindingMac: hex(inviteBindingMac(join.keys, invitee)),
          signPublicKey: hex(inviteSignPublicKey(join.keys)),
          redemptionSignature: hex(signRedemption(join.keys, invitee)),
        },
        view: {
          fragment: view.fragment,
          proofHash: hex(view.proofHash),
          sealedPayload: hex(view.sealedPayload),
        },
        spokenCode: {
          fragment: spoken.fragment,
          spokenCode: spoken.spokenCode!,
          proofHash: hex(spoken.proofHash),
          sealedPayload: hex(spoken.sealedPayload),
        },
      },
    }

    // Secrets of the vectors above, so that another implementation can reproduce them.
    const testSecrets = {
      umk: hex(reveal(umk)),
      deviceSeed: hex(deviceKeySeed(device)),
      localKey: hex(reveal(localKey)),
      treeKeyEpoch1: hex(reveal(tree)),
      treeKeyEpoch2: hex(reveal(tree2)),
      detailsKeyEpoch1: hex(reveal(details)),
      blobKey: hex(reveal(blobKey)),
      recoveryKit: hex(reveal(kit)),
    }

    const trustees = [1, 2, 3, 4, 5].map((n) => ({
      trusteeId: `trustee-${n}`,
      identity: generateIdentity(),
    }))

    // After every other random draw, so that the vectors above do not move.
    const helper = await createHelperInvite({
      inviteId: 'helper-1',
      ownerAccountId: 'account-1',
      ownerName: 'Wanjiru',
      owner: identity,
    })
    const approvalFields = {
      accountId: 'account-1',
      setId: 'AAAAAAAAAAAAAAAAAAAAAA',
      requestPublicKey: recoveryRequest.publicKey,
    }
    const ownerApprovalMessage = recoveryApprovalMessage('owner', {
      ...approvalFields,
      signerAccountId: 'account-1',
    })
    const trusteeApprovalMessage = recoveryApprovalMessage('trustee', {
      ...approvalFields,
      signerAccountId: 'trustee-1',
    })
    const deterministic = {
      ...base,
      recoveryApprovals: {
        setId: approvalFields.setId,
        ownerMessage: hex(ownerApprovalMessage),
        ownerApproval: hex(signOwnerApproval(identity, approvalFields)),
        trusteeMessage: hex(trusteeApprovalMessage),
        trusteeApproval: hex(
          signDetached(trusteeApprovalMessage, identitySignSecret(trustees[0]!.identity)),
        ),
        trusteeSignPublicKey: hex(trustees[0]!.identity.signPublicKey),
      },
      helperInvite: {
        fragment: helper.fragment,
        spokenCode: helper.spokenCode,
        proofHash: hex(helper.proofHash),
        sealedNote: hex(helper.sealedNote),
      },
    }

    const reseal = (trustee: Identity, sealedShare: Uint8Array) =>
      resealShareForRequest(trustee, {
        share: acceptRecoveryShare(
          trustee,
          sealedShare,
          verified(identity, 'account-1'),
          undefined,
        ),
        sealedShare,
        requestPublicKey: recoveryRequest.publicKey,
        heardWords: recoveryRequestWords(recoveryRequest.publicKey),
        sighting: observeRecoveryRequest(recoveryRequest.publicKey, CREATED_AT),
        now: CREATED_AT,
      })

    async function createSealed() {
      const social = await createSocialRecovery({
        accountId: 'account-1',
        owner: identity,
        generation: 1,
        threshold: 3,
        delaySeconds: 0,
        trustees: trustees.map((t) => verified(t.identity, t.trusteeId)),
      })
      const backupData = SEALED_PLAINTEXT
      return {
        treeKeyWrap: hex(wrapTreeKey(tree, verified(identity, 'account-1'))),
        deviceLink: hex(
          await sealDeviceLink({
            scanned: parseDeviceLinkQrText(deviceLinkQrText(linkRequest), CREATED_AT),
            accountId: 'account-1',
            accountName: 'Wanjiru',
            reauthenticate: () =>
              Promise.resolve({
                unlockKey: derivePasskeyUnlock(prfOutput),
                wrappedUmk: wrapUserMasterKey(passkey, umk, 'account-1'),
              }),
            now: () => CREATED_AT,
          }),
        ),
        social: {
          wrappedUmk: hex(wrapUserMasterKey(social.unlockKey, umk, 'account-1')),
          sealedShares: social.shares.map((share) => hex(share.sealedShare)),
          keyBundle: hex(sealKeyBundle(umk, identity, 'account-1', 1)),
          resealedShares: social.shares.map((share, i) =>
            hex(reseal(trustees[i]!.identity, share.sealedShare)),
          ),
        },
        blob: hex(encryptBlob(blobKey, SEALED_PLAINTEXT, BLOB_CONTEXT).encrypted),
        backupWithKit: hex(
          await encryptBackup({ recoveryKit: kit }, backupData, { createdAt: CREATED_AT }),
        ),
        backupWithPassword: hex(
          await encryptBackup({ password: BACKUP_PASSWORD }, backupData, {
            createdAt: CREATED_AT,
          }),
        ),
      }
    }

    return {
      deterministic,
      testSecrets,
      createSealed,
      reseal,
      handles: {
        umk,
        identity,
        device,
        localKey,
        certificate,
        password,
        passwordParams,
        passkey,
        kit,
        tree,
        blobKey,
        vaultKey,
        linkRequest,
        recoveryRequest,
        trustees,
        invitee,
      },
    }
  } finally {
    restore()
  }
}

type Built = Awaited<ReturnType<typeof build>>

interface Vectors {
  deterministic: Built['deterministic']
  testSecrets: Built['testSecrets']
  sealed: Awaited<ReturnType<Built['createSealed']>>
}

let built: Built
let vectors: Vectors

beforeAll(async () => {
  await init()
  built = await build()
  if (WRITE) {
    const { deterministic, testSecrets } = built
    const sealed = await built.createSealed()
    writeFileSync(FILE, `${JSON.stringify({ deterministic, testSecrets, sealed }, null, 2)}\n`)
  }
  vectors = JSON.parse(readFileSync(FILE, 'utf8')) as Vectors
})

test('deterministic formats are byte for byte stable', () => {
  expect(built.deterministic).toEqual(vectors.deterministic)
  expect(built.testSecrets).toEqual(vectors.testSecrets)
})

describe('committed bytes still decode', () => {
  test('key bundle, certificate, signatures and UMK wraps', () => {
    const v = vectors.deterministic
    const { umk, identity, device, password, passkey, kit } = built.handles
    const { identity: opened } = openKeyBundle(umk, unhex(v.keyBundle), 'account-1')
    expect(hex(opened.signPublicKey)).toBe(v.identity.signPublicKey)
    expect(hex(opened.boxPublicKey)).toBe(v.identity.boxPublicKey)
    expect(
      verifyDeviceCertificate(unhex(v.device.certificate), identity.signPublicKey),
    ).toMatchObject({ accountId: 'account-1', deviceId: 'device-1', createdAt: CREATED_AT })
    expect(verify(device.publicKey, 'note', bytes('event'), unhex(v.device.signature))).toBe(true)
    for (const [unlockKey, wrapped] of [
      [password.unlockKey, v.umkWraps.password],
      [passkey, v.umkWraps.passkey],
      [recoveryKitKeys(kit).unlockKey, v.umkWraps.recoveryKit],
    ] as const) {
      expect(hex(reveal(unwrapUserMasterKey(unlockKey, unhex(wrapped), 'account-1')))).toBe(
        vectors.testSecrets.umk,
      )
    }
  })

  test('local formats', () => {
    const v = vectors.deterministic
    const { umk } = built.handles
    const localKey = unwrapLocalKey(umk, unhex(v.keyWraps.localKey), 'device-1')
    expect(hex(reveal(localKey))).toBe(vectors.testSecrets.localKey)
    const device = unwrapDeviceKey(localKey, unhex(v.keyWraps.deviceKey), 'device-1')
    expect(hex(device.publicKey)).toBe(v.device.publicKey)
    expect(decryptLocal(localKey, 'docs:tree-1', unhex(v.localData))).toEqual(SEALED_PLAINTEXT)
  })

  test('keyring, blob key and envelopes', () => {
    const v = vectors.deterministic
    const { device, tree, vaultKey } = built.handles
    const tree2 = treeKeyFromBytes('tree-1', 2, unhex(vectors.testSecrets.treeKeyEpoch2))
    const keyring = openKeyring(tree2, unhex(v.rotation.sealedKeyring), {
      commitment: () => treeKeyCommitment(tree),
    })
    expect(keyring.epochs).toEqual([1, 2])
    expect(hex(reveal(keyring.require(1)))).toBe(vectors.testSecrets.treeKeyEpoch1)
    expect(hex(treeKeyCommitment(tree2))).toBe(v.rotation.commitment)
    expect(hex(reveal(openBlobKey(keyring, unhex(v.blobKey), 'blob-1')))).toBe(
      vectors.testSecrets.blobKey,
    )
    const signer = { deviceId: 'device-1', publicKey: device.publicKey, accountId: 'account-1' }
    // The vectors carry counter 7.
    const options = (kind: 'update' | 'snapshot' | 'inbox' | 'vault') => {
      const replayGuard = skipping(new ReplayGuard(), unhex(v.envelopes[kind]), signer.publicKey)
      return { keys: keyring, signer, kinds: [kind], replayGuard }
    }
    for (const kind of ['update', 'snapshot', 'inbox'] as const) {
      const opened = openEnvelope(unhex(v.envelopes[kind]), options(kind))
      expect(opened.body).toEqual(BODY)
      expect(opened.clientIds).toEqual([1, 4_294_967_295])
      expect(opened.header).toMatchObject({
        kind,
        streamId: 'tree-1',
        epoch: kind === 'snapshot' ? 2 : tree.epoch,
        counter: 7,
      })
    }
    expect(
      openEnvelope(unhex(v.envelopes.vault), { ...options('vault'), keys: vaultKey }).body,
    ).toEqual(BODY)
  })

  test('membership log and details envelope', async () => {
    const v = vectors.deterministic
    const { identity, device } = built.handles
    const view = await replayMembershipLog(v.membershipLog.entries.map(unhex), {
      treeId: 'tree-1',
      anchor: { type: 'created-by-me' },
      me: { accountId: 'account-1', identities: [identity] },
    })
    expect(view.epoch).toBe(2)
    expect(hex(view.head.hash)).toBe(v.membershipLog.hashes[1])
    expect(view.cutoff(1, device.publicKey, 'update')).toMatchObject({ counter: 7 })
    expect(hex(view.cutoff(1, device.publicKey, 'update')!.hash)).toBe(v.envelopeHash)
    const details = treeKeyFromBytes(
      'tree-1',
      1,
      unhex(vectors.testSecrets.detailsKeyEpoch1),
      'details',
    )
    const replayGuard = skipping(new ReplayGuard(), unhex(v.detailsEnvelope), device.publicKey)
    const opened = openEnvelope(unhex(v.detailsEnvelope), {
      keys: keyringOf(generateTreeKey('tree-1')),
      detailsKeys: keyringOf(details),
      signer: { deviceId: 'device-1', publicKey: device.publicKey, accountId: 'account-1' },
      kinds: ['details-update'],
      replayGuard,
    })
    expect(opened.body).toEqual(BODY)
    expect(opened.logHead.seq).toBe(2)
  })

  test('sealed tree key and device link', () => {
    const { identity, tree, linkRequest } = built.handles
    const unwrapped = unwrapTreeKey(identity, unhex(vectors.sealed.treeKeyWrap), {
      treeId: 'tree-1',
      epoch: 1,
      commitment: treeKeyCommitment(tree),
    })
    expect(hex(reveal(unwrapped))).toBe(vectors.testSecrets.treeKeyEpoch1)
    const pending = openDeviceLink(linkRequest, unhex(vectors.sealed.deviceLink), {
      keyBundle: unhex(vectors.deterministic.keyBundle),
      now: CREATED_AT,
    })
    expect(pending).toMatchObject({ accountId: 'account-1', accountName: 'Wanjiru' })
    expect(pending.safetyCode).toBe(vectors.deterministic.identity.safetyCode)
    expect(hex(reveal(pending.confirm().userMasterKey))).toBe(vectors.testSecrets.umk)
  })

  test('trusted-relative shares: any 3 of the stored 5 rebuild the account', async () => {
    const { recoveryRequest, trustees } = built.handles
    const { social } = vectors.sealed
    const recovered = await combineRecoveryShares(recoveryRequest, {
      accountId: 'account-1',
      identityChecks: [
        identityCheckFromText(vectors.deterministic.identityCheck.text),
        identityCheckFromWords(vectors.deterministic.identityCheck.words),
      ],
      resealedShares: [4, 1, 2].map((i) => unhex(social.resealedShares[i]!)),
      wrappedUmk: unhex(social.wrappedUmk),
      keyBundle: unhex(social.keyBundle),
    })
    expect(hex(reveal(recovered.userMasterKey))).toBe(vectors.testSecrets.umk)
    // The sealed (not yet resealed) shares still open for their trustee.
    const resealed = built.reseal(trustees[0]!.identity, unhex(social.sealedShares[0]!))
    expect(resealed.length).toBe(unhex(social.resealedShares[0]!).length)
  })

  test('approvals and the helper link: the stored bytes still verify and open', async () => {
    const v = vectors.deterministic
    const { identity, recoveryRequest } = built.handles
    const fields = {
      accountId: 'account-1',
      setId: v.recoveryApprovals.setId,
      requestPublicKey: recoveryRequest.publicKey,
    }
    expect(hex(recoveryApprovalMessage('owner', { ...fields, signerAccountId: 'account-1' }))).toBe(
      v.recoveryApprovals.ownerMessage,
    )
    expect(
      verifyDetached(
        unhex(v.recoveryApprovals.ownerApproval),
        unhex(v.recoveryApprovals.ownerMessage),
        identity.signPublicKey,
      ),
    ).toBe(true)
    expect(
      verifyDetached(
        unhex(v.recoveryApprovals.trusteeApproval),
        unhex(v.recoveryApprovals.trusteeMessage),
        unhex(v.recoveryApprovals.trusteeSignPublicKey),
      ),
    ).toBe(true)
    const keys = await unlockInvite(
      parseInviteFragment(v.helperInvite.fragment),
      v.helperInvite.spokenCode,
    )
    const note = openHelperNote(keys, unhex(v.helperInvite.sealedNote))
    expect(note).toMatchObject({ ownerAccountId: 'account-1', ownerName: 'Wanjiru' })
    expect(note.owner.sameKeys(identity)).toBe(true)
  })

  test('blob and backups', async () => {
    const { blobKey, kit } = built.handles
    const encrypted = unhex(vectors.sealed.blob)
    const context = { ...BLOB_CONTEXT, hash: blobHash(encrypted) }
    expect(decryptBlob(blobKey, encrypted, context)).toEqual(SEALED_PLAINTEXT)
    const expected = { data: SEALED_PLAINTEXT, createdAt: CREATED_AT }
    expect(await decryptBackup({ recoveryKit: kit }, unhex(vectors.sealed.backupWithKit))).toEqual(
      expected,
    )
    expect(
      await decryptBackup({ password: BACKUP_PASSWORD }, unhex(vectors.sealed.backupWithPassword)),
    ).toEqual(expected)
  })

  test('recovery kit text and invites', async () => {
    const v = vectors.deterministic
    const fromQr = recoveryKitFromQrText(v.recoveryKit.qrText)
    expect(hex(reveal(fromQr))).toBe(vectors.testSecrets.recoveryKit)
    for (const invite of [v.invites.join, v.invites.view]) {
      const keys = await unlockInvite(parseInviteFragment(invite.fragment))
      expect(openInvitePayload(keys, unhex(invite.sealedPayload)).inviterName).toBe('Wanjiru')
    }
    const { join } = v.invites
    const signed = {
      inviteId: 'invite-join',
      invitePublicKey: unhex(join.signPublicKey),
      signature: unhex(join.redemptionSignature),
    }
    expect(isSignedRedemption(built.handles.invitee, signed)).toBe(true)
    const spoken = v.invites.spokenCode
    const keys = await unlockInvite(parseInviteFragment(spoken.fragment), spoken.spokenCode)
    expect(openInvitePayload(keys, unhex(spoken.sealedPayload)).role).toBe('viewer')
  })
})
