// Deliberate violation: apps/api must not import crypto key handling.
import { hello } from '@tawi/crypto'

export const leak = hello
