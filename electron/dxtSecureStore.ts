import fs from 'node:fs'
import path from 'node:path'

const STORE_VERSION = 1
const MAX_STORE_BYTES = 8 * 1024 * 1024
const MAX_CONNECTORS = 256
const MAX_VALUES = 128
const MAX_VALUE_CHARS = 64 * 1024
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
const ARG_INDEX_RE = /^(?:0|[1-9][0-9]{0,2})$/
const ARG_MARKER_RE = /^__APEX_DXT_SECRET_ARG_([0-9]{1,3})__$/
const CONTROL_RE = /[\u0000-\u001f\u007f]/

export interface DxtSecureValues {
  env: Record<string, string>
  args: Record<string, string>
  redactions: string[]
}

export interface DxtSecureRuntimeRef {
  version: 1
  envKeys: string[]
  argIndexes: number[]
}

export interface DxtSecretCrypto {
  isEncryptionAvailable: () => boolean
  encryptString: (value: string) => Buffer
  decryptString: (value: Buffer) => string
}

export interface DxtSecretStoreOptions {
  file: string
  crypto: DxtSecretCrypto
  writeAtomic: (file: string, payload: Buffer) => void
  removeFile?: (file: string) => void
}

interface StoredSecrets {
  version: 1
  connectors: Record<string, DxtSecureValues>
}

function cloneValues(input: DxtSecureValues): DxtSecureValues {
  return { env: { ...input.env }, args: { ...input.args }, redactions: [...input.redactions] }
}

function normalizedValues(input: unknown): DxtSecureValues {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('DXT secure values are invalid')
  const record = input as Record<string, unknown>
  const normalizeMap = (value: unknown, kind: 'env' | 'args'): Record<string, string> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`DXT secure ${kind} values are invalid`)
    const entries = Object.entries(value as Record<string, unknown>)
    if (entries.length > MAX_VALUES) throw new Error(`DXT secure ${kind} values exceed their entry cap`)
    const result: Record<string, string> = {}
    for (const [key, item] of entries) {
      if (kind === 'env' ? !ENV_KEY_RE.test(key) : !ARG_INDEX_RE.test(key) || Number(key) > 127) {
        throw new Error(`DXT secure ${kind} key is invalid`)
      }
      if (typeof item !== 'string' || item.length > MAX_VALUE_CHARS || CONTROL_RE.test(item)) {
        throw new Error(`DXT secure ${kind} value is invalid or too long`)
      }
      result[key] = item
    }
    return result
  }
  if (!Array.isArray(record.redactions) || record.redactions.length > MAX_VALUES) {
    throw new Error('DXT secure redaction values are invalid or exceed their entry cap')
  }
  const redactions: string[] = []
  for (const item of record.redactions) {
    if (typeof item !== 'string' || !item || item.length > MAX_VALUE_CHARS || CONTROL_RE.test(item)) {
      throw new Error('DXT secure redaction value is invalid or too long')
    }
    if (!redactions.includes(item)) redactions.push(item)
  }
  return { env: normalizeMap(record.env, 'env'), args: normalizeMap(record.args, 'args'), redactions }
}

export function redactDxtConfigText(value: string, redactions: readonly string[]): string {
  let redacted = String(value)
  const candidates = new Set<string>()
  for (const item of redactions) {
    if (!item) continue
    candidates.add(item)
    const jsonEscaped = JSON.stringify(item).slice(1, -1)
    if (jsonEscaped) candidates.add(jsonEscaped)
  }
  for (const item of [...candidates].sort((a, b) => b.length - a.length)) {
    redacted = redacted.replaceAll(item, '[REDACTED_DXT_CONFIG]')
  }
  return redacted
}

function normalizedStore(input: unknown): StoredSecrets {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('DXT secure store is invalid')
  const raw = input as Record<string, unknown>
  if (raw.version !== STORE_VERSION || !raw.connectors || typeof raw.connectors !== 'object' || Array.isArray(raw.connectors)) {
    throw new Error('DXT secure store schema is unsupported')
  }
  const entries = Object.entries(raw.connectors as Record<string, unknown>)
  if (entries.length > MAX_CONNECTORS) throw new Error('DXT secure store exceeds its connector cap')
  const connectors: Record<string, DxtSecureValues> = {}
  for (const [rawName, value] of entries) {
    const name = rawName.toLowerCase()
    if (rawName !== name || !NAME_RE.test(name)) throw new Error('DXT secure store contains an invalid connector name')
    connectors[name] = normalizedValues(value)
  }
  return { version: STORE_VERSION, connectors }
}

function requireName(value: string): string {
  const name = String(value || '').trim().toLowerCase()
  if (!NAME_RE.test(name)) throw new Error('DXT connector name is invalid')
  return name
}

export function makeDxtSecureRuntimeRef(values: DxtSecureValues): DxtSecureRuntimeRef {
  const normalized = normalizedValues(values)
  return {
    version: STORE_VERSION,
    envKeys: Object.keys(normalized.env).sort(),
    argIndexes: Object.keys(normalized.args).map(Number).sort((a, b) => a - b),
  }
}

export function hydrateDxtConnectorRuntime(
  args: readonly string[],
  ref: DxtSecureRuntimeRef,
  values: DxtSecureValues,
): { args: string[]; env: Record<string, string>; redactions: string[] } {
  const normalized = normalizedValues(values)
  if (ref?.version !== STORE_VERSION) throw new Error('DXT secure runtime reference is unsupported')
  const expectedEnv = [...ref.envKeys].sort()
  const actualEnv = Object.keys(normalized.env).sort()
  const expectedArgs = [...ref.argIndexes].sort((a, b) => a - b)
  const actualArgs = Object.keys(normalized.args).map(Number).sort((a, b) => a - b)
  if (JSON.stringify(expectedEnv) !== JSON.stringify(actualEnv) || JSON.stringify(expectedArgs) !== JSON.stringify(actualArgs)) {
    throw new Error('DXT secure runtime reference does not match encrypted values')
  }
  const hydratedArgs = args.map((value, index) => {
    const marker = value.match(ARG_MARKER_RE)
    if (!marker) {
      if (expectedArgs.includes(index)) throw new Error(`DXT secure argument ${index} is missing its marker`)
      return value
    }
    if (Number(marker[1]) !== index || !expectedArgs.includes(index)) throw new Error('DXT secure argument marker is invalid')
    return normalized.args[String(index)]
  })
  if (hydratedArgs.some((value) => value === undefined)) throw new Error('DXT secure argument is missing')
  return { args: hydratedArgs, env: { ...normalized.env }, redactions: [...normalized.redactions] }
}

export class DxtSecretStore {
  private readonly file: string
  private readonly crypto: DxtSecretCrypto
  private readonly writeAtomic: (file: string, payload: Buffer) => void
  private readonly removeFile: (file: string) => void

  constructor(options: DxtSecretStoreOptions) {
    this.file = path.resolve(options.file)
    this.crypto = options.crypto
    this.writeAtomic = options.writeAtomic
    this.removeFile = options.removeFile || ((file) => fs.unlinkSync(file))
  }

  private readStore(): StoredSecrets {
    if (!fs.existsSync(this.file)) return { version: STORE_VERSION, connectors: {} }
    if (!this.crypto.isEncryptionAvailable()) throw new Error('DXT secret storage is unavailable because OS-backed encryption is unavailable')
    const stat = fs.lstatSync(this.file)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > MAX_STORE_BYTES) {
      throw new Error('DXT secure store is missing, linked, or outside its size bound')
    }
    let plaintext: string
    try {
      plaintext = this.crypto.decryptString(fs.readFileSync(this.file))
    } catch {
      throw new Error('DXT secure store could not be decrypted')
    }
    try {
      return normalizedStore(JSON.parse(plaintext))
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('DXT secure')) throw error
      throw new Error('DXT secure store is corrupt')
    }
  }

  private writeStore(store: StoredSecrets): void {
    if (!this.crypto.isEncryptionAvailable()) throw new Error('DXT secret storage is unavailable because OS-backed encryption is unavailable')
    const normalized = normalizedStore(store)
    const plaintext = JSON.stringify(normalized)
    const ciphertext = this.crypto.encryptString(plaintext)
    if (!Buffer.isBuffer(ciphertext) || ciphertext.length < 1 || ciphertext.length > MAX_STORE_BYTES) {
      throw new Error('DXT secret encryption returned an invalid payload')
    }
    this.writeAtomic(this.file, ciphertext)
  }

  get(name: string): DxtSecureValues | null {
    const value = this.readStore().connectors[requireName(name)]
    return value ? cloneValues(value) : null
  }

  set(name: string, values: DxtSecureValues): void {
    const store = this.readStore()
    store.connectors[requireName(name)] = normalizedValues(values)
    this.writeStore(store)
  }

  remove(names: readonly string[]): void {
    if (!fs.existsSync(this.file)) return
    const store = this.readStore()
    for (const name of names) delete store.connectors[requireName(name)]
    if (!Object.keys(store.connectors).length) {
      this.removeFile(this.file)
      return
    }
    this.writeStore(store)
  }

  prune(allowedNames: readonly string[]): void {
    if (!fs.existsSync(this.file)) return
    const allowed = new Set(allowedNames.map(requireName))
    const store = this.readStore()
    for (const name of Object.keys(store.connectors)) if (!allowed.has(name)) delete store.connectors[name]
    if (!Object.keys(store.connectors).length) {
      this.removeFile(this.file)
      return
    }
    this.writeStore(store)
  }

  snapshotCiphertext(): Buffer | null {
    if (!fs.existsSync(this.file)) return null
    const stat = fs.lstatSync(this.file)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > MAX_STORE_BYTES) {
      throw new Error('DXT secure store snapshot is unsafe')
    }
    return Buffer.from(fs.readFileSync(this.file))
  }

  restoreCiphertext(snapshot: Buffer | null): void {
    if (snapshot === null) {
      if (fs.existsSync(this.file)) this.removeFile(this.file)
      return
    }
    if (!Buffer.isBuffer(snapshot) || snapshot.length < 1 || snapshot.length > MAX_STORE_BYTES) {
      throw new Error('DXT secure store rollback snapshot is invalid')
    }
    this.writeAtomic(this.file, Buffer.from(snapshot))
  }
}
