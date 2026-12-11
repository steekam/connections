export const hello = (): string => 'hello from @tawi/sync'

export {
  createTreeDocs,
  isNewerThanApp,
  noteBody,
  readTree,
  schemaVersionOf,
  settleDetails,
  writeTreeChange,
  type TreeDocs,
  type WriteError,
  type WriteOptions,
} from './mapping'
export * from './doc'
