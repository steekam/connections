/** "Save a backup" and "Restore from backup" (brief 25). The file is ciphertext. */
import {
  decryptBackup,
  encryptBackup,
  init,
  inspectBackup,
  recoveryKitFromQrText,
  type BackupSecret,
} from '@tawi/crypto'
import type { TreeId } from '@tawi/domain'
import { deviceRecord, exportTree, importTree } from '../state/family'

type BackupData = {
  version: 1
  treeId: TreeId
  main: string
  details: string
  meId?: string
  recent: string[]
  hidden: string[]
}

const encode = (data: Uint8Array): string => {
  let binary = ''
  for (const byte of data) binary += String.fromCharCode(byte)
  return btoa(binary)
}
const decode = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

/** The secret this phone can use without asking: the saved recovery page. */
export const storedSecret = async (): Promise<BackupSecret | undefined> => {
  await init()
  const kit = deviceRecord()?.kit
  return kit ? { recoveryKit: recoveryKitFromQrText(kit) } : undefined
}

export const makeBackup = async (secret: BackupSecret): Promise<File> => {
  await init()
  const tree = exportTree()
  if (!tree) throw new Error('nothing-to-back-up')
  const { meId, recent, hidden } = deviceRecord()!
  const data: BackupData = {
    version: 1,
    treeId: tree.treeId,
    main: encode(tree.main),
    details: encode(tree.details),
    ...(meId ? { meId } : {}),
    recent,
    hidden,
  }
  const createdAt = Date.now()
  const file = await encryptBackup(secret, new TextEncoder().encode(JSON.stringify(data)), {
    createdAt,
  })
  const day = new Date(createdAt).toISOString().slice(0, 10)
  return new File([file as BlobPart], `tawi-backup-${day}.tawi`, {
    type: 'application/octet-stream',
  })
}

/** The share sheet where there is one, otherwise a download. */
export const handOver = async (file: File): Promise<'shared' | 'downloaded'> => {
  if (navigator.canShare?.({ files: [file] }) && /Android|iPhone|iPad/.test(navigator.userAgent)) {
    try {
      await navigator.share({ files: [file], title: 'Tawi backup' })
      return 'shared'
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw error
    }
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  return 'downloaded'
}

export const backupKind = async (file: File) => {
  await init()
  return inspectBackup(new Uint8Array(await file.arrayBuffer()))
}

/** Resolves with how many people were added when the family is shared, otherwise nothing. */
export const restoreBackup = async (
  secret: BackupSecret,
  file: File,
): Promise<number | undefined> => {
  await init()
  const { data } = await decryptBackup(secret, new Uint8Array(await file.arrayBuffer()))
  const backup = JSON.parse(new TextDecoder().decode(data)) as BackupData
  return importTree(
    { treeId: backup.treeId, main: decode(backup.main), details: decode(backup.details) },
    {
      meId: backup.meId as never,
      recent: backup.recent as never,
      hidden: backup.hidden,
    },
  )
}
