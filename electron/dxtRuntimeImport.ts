import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export const DXT_RUNTIME_SCHEMA_VERSION = 'apex_uv_runtime_v1'

const MAX_RUNTIME_MANIFEST_BYTES = 256 * 1024
const MAX_RUNTIME_BINARY_BYTES = 128 * 1024 * 1024
const MAX_ARGS = 128
const MAX_ARG_CHARS = 4096
const MAX_ENV = 64
const MAX_ENV_VALUE_CHARS = 64 * 1024
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
const USER_CONFIG_KEY_RE = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/
const SHA256_RE = /^[a-f0-9]{64}$/
const CONTROL_RE = /[\u0000-\u001f\u007f]/
const USER_CONFIG_TOKEN_RE = /\$\{user_config\.([A-Za-z_][A-Za-z0-9_.-]{0,127})\}/g
const DXT_SECRET_ARG_PREFIX = '__APEX_DXT_SECRET_ARG_'

interface RuntimeFileLock {
  file?: unknown
  sha256?: unknown
}

interface RuntimeTargetLock {
  uv?: RuntimeFileLock
  uvx?: RuntimeFileLock
}

interface RuntimeManifest {
  schemaVersion?: unknown
  version?: unknown
  targets?: Record<string, RuntimeTargetLock>
}

export interface ResolvePackagedUvInput {
  command: unknown
  resourcesPath: string
  platform?: NodeJS.Platform
  arch?: string
  pathValue?: string
}

export interface DxtConnectorRegistration {
  name: string
  transport: 'stdio'
  command: string
  args: string[]
  env: Record<string, string>
  secure: DxtConnectorSecureValues
  autostart: false
  replace: false
}

export interface DxtConnectorSecureValues {
  env: Record<string, string>
  args: Record<string, string>
  redactions: string[]
}

export type DxtUserConfigValue = string | number | boolean | string[]

export interface DxtUserConfigField {
  key: string
  type: 'string' | 'number' | 'boolean' | 'directory' | 'file'
  title: string
  description?: string
  required: boolean
  sensitive: boolean
  multiple: boolean
  min?: number
  max?: number
  defaultValue?: DxtUserConfigValue
}

export interface PrepareDxtConnectorInput {
  manifest: unknown
  extensionDir: string
  resourcesPath: string
  platform?: NodeJS.Platform
  arch?: string
  existingConnectorNames?: readonly string[]
  userConfig?: Record<string, unknown>
  homeDir?: string
}

function plainObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function targetKey(platform: NodeJS.Platform, arch: string): string {
  return `${platform}-${arch}`
}

function inside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))
}

async function regularNonLink(file: string, label: string, maxBytes: number): Promise<void> {
  const stat = await lstat(file).catch(() => null)
  if (!stat || !stat.isFile() || stat.isSymbolicLink()) throw new Error(`${label} is missing or not a regular file`)
  if (stat.size < 1 || stat.size > maxBytes) throw new Error(`${label} exceeds its runtime size bound`)
}

function digest(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export async function resolvePackagedUvExecutable(input: ResolvePackagedUvInput): Promise<string> {
  const command = String(input.command || '').trim().toLowerCase()
  if (command !== 'uv' && command !== 'uvx') throw new Error('unsupported DXT runtime command; expected uv or uvx')
  const resourcesRoot = path.resolve(input.resourcesPath)
  const uvRoot = path.join(resourcesRoot, 'uv')
  const manifestPath = path.join(uvRoot, 'runtime-manifest.json')
  await regularNonLink(manifestPath, 'packaged uv runtime manifest', MAX_RUNTIME_MANIFEST_BYTES)
  const manifestBytes = await readFile(manifestPath)
  let manifest: RuntimeManifest
  try {
    manifest = JSON.parse(manifestBytes.toString('utf8')) as RuntimeManifest
  } catch {
    throw new Error('packaged uv runtime manifest is invalid JSON')
  }
  if (manifest.schemaVersion !== DXT_RUNTIME_SCHEMA_VERSION) throw new Error('packaged uv runtime schema is unsupported')
  if (!/^\d+\.\d+\.\d+$/.test(String(manifest.version || ''))) throw new Error('packaged uv runtime version is invalid')
  const target = targetKey(input.platform || process.platform, input.arch || process.arch)
  const entry = manifest.targets?.[target]?.[command]
  if (!entry) throw new Error(`packaged uv runtime target ${target} is unavailable`)
  const expectedFile = `${command}${(input.platform || process.platform) === 'win32' ? '.exe' : ''}`
  if (entry.file !== expectedFile || !SHA256_RE.test(String(entry.sha256 || ''))) {
    throw new Error('packaged uv runtime file or digest metadata is invalid')
  }
  const targetRoot = path.join(uvRoot, target)
  const executable = path.resolve(targetRoot, expectedFile)
  if (!inside(targetRoot, executable)) throw new Error('packaged uv runtime path escapes its target directory')
  await regularNonLink(executable, `packaged ${command} runtime`, MAX_RUNTIME_BINARY_BYTES)
  const actualDigest = digest(await readFile(executable))
  if (actualDigest !== entry.sha256) throw new Error(`packaged ${command} runtime digest mismatch; runtime may be tampered`)
  return executable
}

function homeVariables(homeDir = os.homedir()): Record<string, string> {
  const home = path.resolve(homeDir)
  return {
    HOME: home,
    DESKTOP: path.join(home, 'Desktop'),
    DOCUMENTS: path.join(home, 'Documents'),
    DOWNLOADS: path.join(home, 'Downloads'),
    pathSeparator: path.sep,
    '/': path.sep,
  }
}

function expandPortableVariables(raw: string, extensionRoot: string, homeDir?: string): string {
  let value = raw.replaceAll('${__dirname}', extensionRoot)
  for (const [key, replacement] of Object.entries(homeVariables(homeDir))) {
    value = value.replaceAll(`\${${key}}`, replacement)
  }
  return value
}

function expandDefaultVariables(raw: string, homeDir?: string): string {
  let value = raw
  for (const [key, replacement] of Object.entries(homeVariables(homeDir))) {
    value = value.replaceAll(`\${${key}}`, replacement)
  }
  return value
}

function normalizedUserConfigFields(manifestInput: unknown, homeDir?: string): DxtUserConfigField[] {
  const manifest = plainObject(manifestInput)
  const raw = manifest?.user_config
  if (raw == null) return []
  const object = plainObject(raw)
  if (!object || Object.keys(object).length > MAX_ENV) throw new Error('DXT user configuration is invalid or exceeds its entry cap')
  const fields: DxtUserConfigField[] = []
  for (const key of Object.keys(object).sort()) {
    if (!USER_CONFIG_KEY_RE.test(key)) throw new Error(`DXT user configuration key ${key} is invalid`)
    const spec = plainObject(object[key])
    if (!spec) throw new Error(`DXT user configuration ${key} is invalid`)
    const type = String(spec.type || '').trim()
    if (type !== 'string' && type !== 'number' && type !== 'boolean' && type !== 'directory' && type !== 'file') {
      throw new Error(`DXT user configuration ${key} has an unsupported type`)
    }
    const sensitive = spec.sensitive === true
    if (sensitive && type !== 'string') throw new Error(`DXT sensitive configuration ${key} must be a string`)
    const multiple = spec.multiple === true
    if (multiple && type !== 'directory' && type !== 'file') throw new Error(`DXT multiple configuration ${key} must be a file or directory`)
    const title = typeof spec.title === 'string' && spec.title.trim() ? spec.title.trim().slice(0, 160) : key
    const description = typeof spec.description === 'string' && spec.description.trim()
      ? spec.description.trim().slice(0, 1_000)
      : undefined
    const min = typeof spec.min === 'number' && Number.isFinite(spec.min) ? spec.min : undefined
    const max = typeof spec.max === 'number' && Number.isFinite(spec.max) ? spec.max : undefined
    if (min !== undefined && max !== undefined && min > max) throw new Error(`DXT user configuration ${key} has an invalid numeric range`)
    const field: DxtUserConfigField = {
      key,
      type,
      title,
      ...(description ? { description } : {}),
      required: spec.required === true,
      sensitive,
      multiple,
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
    }
    if (!sensitive && Object.prototype.hasOwnProperty.call(spec, 'default')) {
      field.defaultValue = normalizeUserConfigValue(field, spec.default, homeDir)
    }
    fields.push(field)
  }
  return fields
}

function normalizeUserConfigValue(field: DxtUserConfigField, raw: unknown, homeDir?: string): DxtUserConfigValue {
  if (field.type === 'boolean') {
    if (typeof raw !== 'boolean') throw new Error(`DXT user configuration ${field.key} must be true or false`)
    return raw
  }
  if (field.type === 'number') {
    const value = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : Number.NaN
    if (!Number.isFinite(value)) throw new Error(`DXT user configuration ${field.key} must be a number`)
    if (field.min !== undefined && value < field.min) throw new Error(`DXT user configuration ${field.key} is below its minimum`)
    if (field.max !== undefined && value > field.max) throw new Error(`DXT user configuration ${field.key} exceeds its maximum`)
    return value
  }
  const normalizeString = (value: unknown): string => {
    if (typeof value !== 'string') throw new Error(`DXT user configuration ${field.key} must be text`)
    const expanded = expandDefaultVariables(value, homeDir)
    if (expanded.length > MAX_ENV_VALUE_CHARS || CONTROL_RE.test(expanded)) {
      throw new Error(`DXT user configuration ${field.key} is invalid or too long`)
    }
    return expanded
  }
  if (field.multiple) {
    if (!Array.isArray(raw) || raw.length > MAX_ENV) throw new Error(`DXT user configuration ${field.key} must be a bounded list`)
    return raw.map(normalizeString)
  }
  return normalizeString(raw)
}

export function describeDxtUserConfig(manifest: unknown, opts?: { homeDir?: string }): DxtUserConfigField[] {
  return normalizedUserConfigFields(manifest, opts?.homeDir).map((field) => ({
    ...field,
    ...(Array.isArray(field.defaultValue) ? { defaultValue: [...field.defaultValue] } : {}),
  }))
}

export function sanitizeDxtManifestForPublic(manifestInput: unknown): Record<string, unknown> | null {
  const manifest = plainObject(manifestInput)
  if (!manifest) return null
  const copy = JSON.parse(JSON.stringify(manifest)) as Record<string, unknown>
  const userConfig = plainObject(copy.user_config)
  if (userConfig) {
    for (const value of Object.values(userConfig)) {
      const field = plainObject(value)
      if (field?.sensitive === true) delete field.default
    }
  }
  const server = plainObject(copy.server)
  const config = plainObject(server?.mcp_config)
  const redactEnv = (candidate: Record<string, unknown> | null) => {
    const env = plainObject(candidate?.env)
    if (!env) return
    for (const key of Object.keys(env)) env[key] = '[configured at install]'
  }
  redactEnv(config)
  const overrides = plainObject(config?.platform_overrides)
  if (overrides) for (const value of Object.values(overrides)) redactEnv(plainObject(value))
  return copy
}

interface ResolvedConfigValue {
  values: string[]
  sensitive: boolean
  multiple: boolean
}

function resolveUserConfig(manifest: unknown, supplied: Record<string, unknown> | undefined, homeDir?: string): Map<string, ResolvedConfigValue> {
  const fields = normalizedUserConfigFields(manifest, homeDir)
  const fieldKeys = new Set(fields.map((field) => field.key))
  for (const key of Object.keys(supplied || {})) {
    if (!fieldKeys.has(key)) throw new Error(`DXT user configuration ${key} is not declared by this package`)
  }
  const resolved = new Map<string, ResolvedConfigValue>()
  for (const field of fields) {
    const hasSupplied = Object.prototype.hasOwnProperty.call(supplied || {}, field.key)
    const raw = hasSupplied ? supplied?.[field.key] : field.defaultValue
    if (raw === undefined || raw === null || (typeof raw === 'string' && !raw && field.required)) {
      if (field.required) throw new Error(`DXT user configuration ${field.key} is required`)
      resolved.set(field.key, { values: field.multiple ? [] : [''], sensitive: field.sensitive, multiple: field.multiple })
      continue
    }
    const normalized = normalizeUserConfigValue(field, raw, homeDir)
    const values = Array.isArray(normalized) ? normalized : [String(normalized)]
    if (field.required && (!values.length || values.some((value) => !value))) {
      throw new Error(`DXT user configuration ${field.key} is required`)
    }
    resolved.set(field.key, { values, sensitive: field.sensitive, multiple: field.multiple })
  }
  return resolved
}

function substituteTemplate(
  raw: string,
  config: ReadonlyMap<string, ResolvedConfigValue>,
  extensionRoot: string,
  homeDir?: string,
): { values: string[]; sensitive: boolean; redactions: string[] } {
  if (raw.length > MAX_ENV_VALUE_CHARS || CONTROL_RE.test(raw)) throw new Error('DXT template is invalid or too long')
  const exact = raw.match(/^\$\{user_config\.([A-Za-z_][A-Za-z0-9_.-]{0,127})\}$/)
  if (exact) {
    const item = config.get(exact[1])
    if (!item) throw new Error(`DXT template references undeclared user configuration ${exact[1]}`)
    return {
      values: item.values.map((value) => expandPortableVariables(value, extensionRoot, homeDir)),
      sensitive: item.sensitive,
      redactions: item.sensitive ? [...item.values] : [],
    }
  }
  let sensitive = false
  const redactions = new Set<string>()
  let expanded = raw.replace(USER_CONFIG_TOKEN_RE, (_token, key: string) => {
    const item = config.get(key)
    if (!item) throw new Error(`DXT template references undeclared user configuration ${key}`)
    if (item.multiple || item.values.length !== 1) throw new Error(`DXT multiple user configuration ${key} must occupy a complete argument`)
    sensitive ||= item.sensitive
    if (item.sensitive) for (const value of item.values) if (value) redactions.add(value)
    return item.values[0]
  })
  expanded = expandPortableVariables(expanded, extensionRoot, homeDir)
  if (expanded.includes('${user_config.') || /\$\{(?:__dirname|HOME|DESKTOP|DOCUMENTS|DOWNLOADS|pathSeparator|\/)\}/.test(expanded)) {
    throw new Error('DXT template contains an unresolved variable')
  }
  return { values: [expanded], sensitive, redactions: [...redactions] }
}

function validateExtensionArgument(raw: string, expanded: string, extensionRoot: string): string {
  if (expanded.length > MAX_ARG_CHARS || CONTROL_RE.test(expanded)) throw new Error('DXT argument is invalid or too long')
  if (!raw.includes('${__dirname}')) return expanded
  const pathPart = expanded.includes('=') ? expanded.slice(expanded.indexOf('=') + 1) : expanded
  const resolved = path.resolve(pathPart)
  if (!inside(extensionRoot, resolved)) throw new Error('DXT argument path escapes the installed extension directory')
  return expanded.includes('=') ? `${expanded.slice(0, expanded.indexOf('=') + 1)}${resolved}` : resolved
}

function effectiveMcpConfig(server: Record<string, unknown>, platform: NodeJS.Platform): Record<string, unknown> {
  const entryPoint = String(server.entry_point || '').trim()
  const declared = server.mcp_config == null
    ? { command: 'uv', args: ['run', '--directory', '${__dirname}', `\${__dirname}/${entryPoint}`], env: {} }
    : plainObject(server.mcp_config)
  if (!declared) throw new Error('DXT MCP configuration is invalid')
  const overrides = plainObject(declared.platform_overrides)
  const rawOverride = overrides?.[platform]
  if (rawOverride !== undefined && !plainObject(rawOverride)) throw new Error(`DXT ${platform} platform override is invalid`)
  const override = plainObject(rawOverride) || {}
  const baseEnv = declared.env == null ? {} : plainObject(declared.env)
  const overrideEnv = override.env == null ? {} : plainObject(override.env)
  if (!baseEnv || !overrideEnv) throw new Error('DXT environment is invalid')
  return { ...declared, ...override, env: { ...baseEnv, ...overrideEnv } }
}

export async function prepareDxtConnectorImport(input: PrepareDxtConnectorInput): Promise<{
  output: string
  takeRegistration: () => DxtConnectorRegistration | null
}> {
  const manifest = plainObject(input.manifest)
  const server = plainObject(manifest?.server)
  if (manifest?.manifest_version !== '0.4') throw new Error('unsupported DXT manifest version; expected 0.4')
  const name = String(manifest.name || '').trim()
  if (!NAME_RE.test(name)) throw new Error('DXT connector name is invalid')
  if (server?.type !== 'uv') throw new Error('DXT v0.4 package does not declare a uv server')
  const platform = input.platform || process.platform
  const compatiblePlatforms = plainObject(manifest.compatibility)?.platforms
  if (compatiblePlatforms !== undefined && (!Array.isArray(compatiblePlatforms) || !compatiblePlatforms.includes(platform))) {
    throw new Error(`DXT package does not support ${platform}`)
  }
  const extensionRoot = path.resolve(input.extensionDir)
  const collision = new Set((input.existingConnectorNames || []).map((row) => String(row).toLowerCase())).has(name.toLowerCase())
  if (collision) {
    return {
      output: JSON.stringify({ ok: true, name, transport: 'stdio', alreadyExists: true, installed: false }),
      takeRegistration: () => null,
    }
  }
  const config = effectiveMcpConfig(server, platform)
  const commandName = String(config.command || server.type || '').trim().toLowerCase()
  const command = await resolvePackagedUvExecutable({
    command: commandName,
    resourcesPath: input.resourcesPath,
    platform,
    arch: input.arch,
  })
  if (!Array.isArray(config.args) || config.args.length > MAX_ARGS) throw new Error('DXT args must be a bounded string array')
  const entryPoint = String(server.entry_point || '').trim()
  if (!entryPoint || path.isAbsolute(entryPoint)) throw new Error('DXT entry point must be a relative extension path')
  const entryPath = path.resolve(extensionRoot, entryPoint)
  if (!inside(extensionRoot, entryPath)) throw new Error('DXT entry point escapes the installed extension directory')
  await regularNonLink(entryPath, 'DXT server entry point', 16 * 1024 * 1024)
  const userConfig = resolveUserConfig(manifest, input.userConfig, input.homeDir)
  const args: string[] = []
  const secureArgs: Record<string, string> = {}
  const secretRedactions = new Set<string>()
  for (const value of config.args) {
    if (typeof value !== 'string') throw new Error('DXT argument must be a string')
    const resolved = substituteTemplate(value, userConfig, extensionRoot, input.homeDir)
    for (const secretValue of resolved.redactions) if (secretValue) secretRedactions.add(secretValue)
    for (const expanded of resolved.values) {
      if (args.length >= MAX_ARGS) throw new Error('DXT expanded args exceed their entry cap')
      const checked = validateExtensionArgument(value, expanded, extensionRoot)
      const index = args.length
      if (resolved.sensitive) {
        args.push(`${DXT_SECRET_ARG_PREFIX}${index}__`)
        secureArgs[String(index)] = checked
      } else {
        args.push(checked)
      }
    }
  }
  const rawEnv = plainObject(config.env)
  if (!rawEnv || Object.keys(rawEnv).length > MAX_ENV) throw new Error('DXT environment is invalid or exceeds its entry cap')
  const secureEnv: Record<string, string> = {}
  for (const [key, value] of Object.entries(rawEnv)) {
    if (!ENV_KEY_RE.test(key) || typeof value !== 'string') throw new Error('DXT environment contains an invalid key or value')
    const resolved = substituteTemplate(value, userConfig, extensionRoot, input.homeDir)
    for (const secretValue of resolved.redactions) if (secretValue) secretRedactions.add(secretValue)
    if (resolved.values.length !== 1) throw new Error(`DXT environment ${key} cannot expand a multiple value`)
    const envValue = resolved.values[0]
    if (envValue.length > MAX_ENV_VALUE_CHARS || CONTROL_RE.test(envValue)) throw new Error('DXT environment contains an invalid key or value')
    secureEnv[key] = envValue
  }
  const env: Record<string, string> = {}
  let registration: DxtConnectorRegistration | null = {
    name,
    transport: 'stdio',
    command,
    args,
    env,
    secure: { env: secureEnv, args: secureArgs, redactions: [...secretRedactions].sort() },
    autostart: false,
    replace: false,
  }
  return {
    output: JSON.stringify({
      ok: true,
      name,
      transport: 'stdio',
      envKeys: Object.keys(secureEnv).sort(),
      configuredKeys: [...userConfig.keys()].sort(),
      autostart: false,
      alreadyExists: false,
    }),
    takeRegistration: () => {
      const taken = registration
      registration = null
      return taken
    },
  }
}
