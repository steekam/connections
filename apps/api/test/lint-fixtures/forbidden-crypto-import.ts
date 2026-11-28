// Deliberate violation: apps/api must not import crypto key handling.
import { hello } from '@connections/crypto'

export const leak = hello
