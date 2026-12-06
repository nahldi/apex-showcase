import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ConnectorConfig, ConnectorTransport } from '../connectorRegistry.js';

const CONFIG_MAX_BYTES = 2 * 1024 * 1024;
const CANDIDATE_PATH_CAP = 12;
const SERVER_CAP = 128;
const EXTENSION_ENTRY_CAP = 128;
const ARGUMENT_CAP = 128;
const ARGUMENT_MAX_CHARS = 4096;
const COMMAND_MAX_CHARS = 2048;
const MAP_ENTRY_CAP = 64;
const SECRET_VALUE_MAX_CHARS = 64 * 1024;
const SOURCE_NAME_MAX_CHARS = 512;
const ERROR_MAX_CHARS = 300;
const CONTROL_RE = /[\u0000-\u001F\u007F]/;
const APEX_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const HEADER_KEY_RE = /^[!#$%&'*+.^_\x60|~0-9A-Za-z-]{1,128}$/;
const RESERVED_REMOTE_HEADERS = new Set([
  'accept',
  'connection',
  'content-length',
  'content-type',
  'host',
  'mcp-protocol-version',
  'mcp-session-id',
  'transfer-encoding',
]);
const SECRET_SHAPE_PATTERNS = [
  /(?:bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\b(?:sk|xai|gh[pousr])[-_][A-Za-z0-9_-]{12,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{12,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
] as const;

type ImportAction = 'preview' | 'import';

interface ClaudeDesktopServer {
  type?: unknown;
  command?: unknown;
  args?: unknown;
  env?: unknown;
  url?: unknown;
  headers?: unknown;
  [key: string]: unknown;
}
interface ClaudeDesktopConfig {
  mcpServers?: unknown;
}
export interface McpConfigImportCtx {
  candidatePaths?: readonly string[];
  existingConnectorNames?: readonly string[];
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
}
export interface McpConfigCandidateProbe {
  path: string;
  exists: boolean;
  regularFile: boolean;
  bytes?: number;
  error?: string;
}
export interface McpConfigImportRegistration {
  record: ConnectorConfig;
  alreadyExists: boolean;
}
export interface McpConfigImportExecution {
  output: string;
  takeRegistrations?: () => McpConfigImportRegistration[];
}
interface ParsedServer {
  sourceName: string;
  publicRow: Record<string, unknown>;
  record?: ConnectorConfig;
  secretValues: string[];
}
interface StableRead {
  text: string;
  bytes: number;
}
interface StringMapResult {
  map?: Record<string, string>;
  keys: string[];
  secretValues: string[];
  issue?: string;
}

function boundedError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  const clean = text.replace(CONTROL_RE, ' ').trim();
  return clean.length > ERROR_MAX_CHARS ? clean.slice(0, ERROR_MAX_CHARS) + '[truncated]' : clean;
}
function uniquePaths(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (out.length >= CANDIDATE_PATH_CAP) break;
    if (typeof value !== 'string' || !value.trim()) continue;
    const resolved = path.resolve(value);
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(resolved);
  }
  return out;
}
export function claudeDesktopConfigCandidates(ctx: McpConfigImportCtx = {}): string[] {
  if (ctx.candidatePaths) return uniquePaths(ctx.candidatePaths);
  const env = ctx.env || process.env;
  const home = typeof ctx.homeDir === 'string' && ctx.homeDir.trim()
    ? path.resolve(ctx.homeDir)
    : os.homedir();
  const platform = ctx.platform || process.platform;
  const windows = env.APPDATA
    ? [path.join(env.APPDATA, 'Claude', 'claude_desktop_config.json')]
    : [];
  const mac = home
    ? [path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')]
    : [];
  const linux = [
    ...(env.XDG_CONFIG_HOME
      ? [path.join(env.XDG_CONFIG_HOME, 'Claude', 'claude_desktop_config.json')]
      : []),
    ...(home ? [path.join(home, '.config', 'Claude', 'claude_desktop_config.json')] : []),
  ];
  if (platform === 'win32') return uniquePaths(windows);
  if (platform === 'darwin') return uniquePaths(mac);
  if (platform === 'linux') return uniquePaths(linux);
  return uniquePaths([...windows, ...mac, ...linux]);
}
function probeCandidate(file: string): McpConfigCandidateProbe {
  try {
    const stat = fs.lstatSync(file);
    const regularFile = stat.isFile() && !stat.isSymbolicLink();
    return {
      path: file,
      exists: true,
      regularFile,
      ...(regularFile ? { bytes: stat.size } : {}),
      ...(!regularFile ? { error: 'candidate is not a non-link regular file' } : {}),
    };
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { path: file, exists: false, regularFile: false };
    }
    return { path: file, exists: false, regularFile: false, error: boundedError(error) };
  }
}
export function detectClaudeDesktopConfig(
  ctx: McpConfigImportCtx = {},
): { probes: McpConfigCandidateProbe[]; selected?: McpConfigCandidateProbe } {
  const probes = claudeDesktopConfigCandidates(ctx).map(probeCandidate);
  const selected = probes.find((row) => row.exists && row.regularFile);
  return { probes, ...(selected ? { selected } : {}) };
}
function stableRead(file: string): StableRead {
  let fd: number | null = null;
  try {
    const linkStat = fs.lstatSync(file);
    if (!linkStat.isFile() || linkStat.isSymbolicLink()) {
      throw new Error('config must be a non-link regular file');
    }
    fd = fs.openSync(file, 'r');
    const before = fs.fstatSync(fd);
    if (!before.isFile()) throw new Error('opened config is not a regular file');
    if (linkStat.dev !== before.dev || linkStat.ino !== before.ino) {
      throw new Error('config path changed before its read handle opened; retry preview');
    }
    if (before.size > CONFIG_MAX_BYTES) {
      throw new Error('config exceeds the ' + CONFIG_MAX_BYTES + ' byte read cap');
    }
    const buffer = Buffer.alloc(before.size);
    let offset = 0;
    while (offset < buffer.length) {
      const read = fs.readSync(fd, buffer, offset, buffer.length - offset, offset);
      if (read <= 0) break;
      offset += read;
    }
    const after = fs.fstatSync(fd);
    if (
      offset !== before.size
      || before.size !== after.size
      || before.mtimeMs !== after.mtimeMs
      || before.dev !== after.dev
      || before.ino !== after.ino
    ) {
      throw new Error('config changed while it was being read; retry preview');
    }
    return {
      text: buffer.subarray(0, offset).toString('utf8').replace(/^\uFEFF/, ''),
      bytes: offset,
    };
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}
function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}
function cleanedSourceName(value: string): string {
  const clean = value.replace(CONTROL_RE, ' ').trim();
  return clean.length > SOURCE_NAME_MAX_CHARS ? clean.slice(0, SOURCE_NAME_MAX_CHARS) : clean;
}
function uniqueApexName(sourceName: string, used: Set<string>, index: number): string {
  let base = sourceName.trim().replace(/[^A-Za-z0-9._-]+/g, '-');
  base = base.replace(/^[^A-Za-z0-9]+/, '').replace(/-+$/g, '');
  if (!base) base = 'claude-server-' + (index + 1);
  base = base.slice(0, 64);
  if (!APEX_NAME_RE.test(base)) base = 'claude-server-' + (index + 1);
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const ending = '-' + suffix++;
    candidate = base.slice(0, 64 - ending.length) + ending;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}
function classifyTransport(server: ClaudeDesktopServer): ConnectorTransport | null {
  const hasCommand = Object.prototype.hasOwnProperty.call(server, 'command');
  const hasUrl = Object.prototype.hasOwnProperty.call(server, 'url');
  const declaredType = typeof server.type === 'string' ? server.type.trim().toLowerCase() : '';
  if (hasCommand) {
    if (hasUrl) return null;
    if (declaredType && declaredType !== 'stdio') return null;
    return 'stdio';
  }
  if (!hasUrl) return null;
  if (declaredType === 'sse') return 'sse'; // EXPLICIT_REMOTE_TRANSPORT
  if (declaredType === 'http' || declaredType === 'streamable-http' || declaredType === 'streamable_http') {
    return 'http';
  }
  return null;
}
function normalizedArgs(value: unknown): { args?: string[]; issue?: string } {
  if (value == null) return {};
  if (!Array.isArray(value)) return { issue: 'args must be an array of strings' };
  if (value.length > ARGUMENT_CAP) return { issue: 'args exceeds the ' + ARGUMENT_CAP + ' item cap' };
  const args: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || item.length > ARGUMENT_MAX_CHARS || CONTROL_RE.test(item)) {
      return { issue: 'each arg must be a control-free string of at most ' + ARGUMENT_MAX_CHARS + ' characters' };
    }
    args.push(item);
  }
  return { ...(args.length ? { args } : {}) };
}
function normalizedStringMap(value: unknown, target: 'env' | 'header'): StringMapResult {
  if (value == null) return { keys: [], secretValues: [] };
  const object = asObject(value);
  if (!object) return { keys: [], secretValues: [], issue: target + ' must be an object' };
  const entries = Object.entries(object);
  if (entries.length > MAP_ENTRY_CAP) {
    return { keys: [], secretValues: [], issue: target + ' exceeds the ' + MAP_ENTRY_CAP + ' entry cap' };
  }
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  const keys: string[] = [];
  const secretValues: string[] = [];
  const seenHeaders = new Set<string>();
  for (const [rawKey, rawValue] of entries) {
    const key = rawKey.trim();
    const keyPattern = target === 'env' ? ENV_KEY_RE : HEADER_KEY_RE;
    if (!keyPattern.test(key)) {
      return { keys: [], secretValues: [], issue: 'invalid ' + target + ' key' };
    }
    const lower = key.toLowerCase();
    if (target === 'header' && RESERVED_REMOTE_HEADERS.has(lower)) {
      return { keys: [], secretValues: [], issue: 'header key is reserved by the MCP transport' };
    }
    if (target === 'header' && seenHeaders.has(lower)) {
      return { keys: [], secretValues: [], issue: 'header keys differ only by case' };
    }
    if (target === 'header') seenHeaders.add(lower);
    if (
      typeof rawValue !== 'string'
      || rawValue.length > SECRET_VALUE_MAX_CHARS
      || CONTROL_RE.test(rawValue)
    ) {
      return { keys: [], secretValues: [], issue: target + ' values must be bounded control-free strings' };
    }
    out[key] = rawValue;
    keys.push(key);
    secretValues.push(rawValue);
  }
  keys.sort((a, b) => a.localeCompare(b));
  return { ...(entries.length ? { map: out } : {}), keys, secretValues };
}
function privateMcpHost(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host === '::1' || host === '0.0.0.0' || host.startsWith('127.')) return true;
  if (host.startsWith('10.') || host.startsWith('192.168.') || host.startsWith('169.254.')) return true;
  const match = host.match(/^172\.(\d+)\./);
  return !!match && Number(match[1]) >= 16 && Number(match[1]) <= 31;
}
function normalizedRemoteUrl(value: unknown): { url?: string; issue?: string } {
  if (typeof value !== 'string' || !value.trim()) return { issue: 'remote url must be a non-empty string' };
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    return { issue: 'remote url must be a valid absolute URL' };
  }
  if (parsed.username || parsed.password) return { issue: 'url credentials are not allowed; use headers' };
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { issue: 'remote url must use http or https' };
  }
  if (parsed.protocol === 'http:' && !privateMcpHost(parsed.hostname)) {
    return { issue: 'public remote connectors must use https' };
  }
  return { url: parsed.toString() };
}
function summarizeUrl(value: string): string {
  try {
    const parsed = new URL(value);
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return '[invalid url]';
  }
}
function parseServer(
  rawSourceName: string,
  value: unknown,
  index: number,
  usedNames: Set<string>,
  existingNames: ReadonlySet<string>,
): ParsedServer {
  const sourceName = cleanedSourceName(rawSourceName);
  const name = uniqueApexName(sourceName, usedNames, index);
  const object = asObject(value);
  const sourceFields = object ? Object.keys(object).sort() : [];
  const issues: string[] = [];
  const server = (object || {}) as ClaudeDesktopServer;
  if (!object) issues.push('server entry must be an object');
  const transport = object ? classifyTransport(server) : null;
  if (!transport) {
    const hasUrl = object && Object.prototype.hasOwnProperty.call(server, 'url');
    const hasCommand = object && Object.prototype.hasOwnProperty.call(server, 'command');
    issues.push(hasUrl && !hasCommand
      ? 'remote entry requires explicit type http, streamable-http, or sse'
      : 'entry must define one unambiguous command or url transport');
  }
  const args = normalizedArgs(server.args);
  if (args.issue) issues.push(args.issue);
  const env = normalizedStringMap(server.env, 'env');
  if (env.issue) issues.push(env.issue);
  const headers = normalizedStringMap(server.headers, 'header');
  if (headers.issue) issues.push(headers.issue);
  const secretValues = [...env.secretValues, ...headers.secretValues];
  let record: ConnectorConfig | undefined;
  let publicCommand: unknown;
  let publicUrl: unknown;

  if (transport === 'stdio') {
    const command = typeof server.command === 'string' ? server.command.trim() : '';
    if (!command || command.length > COMMAND_MAX_CHARS || CONTROL_RE.test(command)) {
      issues.push('stdio command must be a bounded control-free string');
    }
    if (server.url != null) issues.push('stdio entries cannot define url');
    if (headers.map) issues.push('stdio entries cannot define headers');
    publicCommand = command;
    if (!issues.length) {
      record = {
        name,
        command,
        ...(args.args ? { args: args.args } : {}),
        ...(env.map ? { env: env.map } : {}),
        transport: 'stdio',
        autostart: false,
      };
    }
  } else if (transport === 'http' || transport === 'sse') {
    const url = normalizedRemoteUrl(server.url);
    if (url.issue) issues.push(url.issue);
    if (typeof server.command === 'string' && server.command.trim()) issues.push('remote entries cannot define command');
    if (args.args?.length) issues.push('remote entries cannot define args');
    if (env.map) issues.push('remote entries cannot define env');
    publicUrl = url.url || (typeof server.url === 'string' ? server.url : '');
    if (!issues.length && url.url) {
      record = {
        name,
        command: '',
        url: url.url,
        transport,
        ...(headers.map ? { headers: headers.map } : {}),
        autostart: false,
      };
    }
  }

  const alreadyExists = existingNames.has(name.toLowerCase());
  const publicRow: Record<string, unknown> = {
    sourceName,
    name,
    sourceFields,
    transport,
    importable: !!record,
    alreadyExists,
    ...(publicCommand !== undefined ? { command: publicCommand } : {}),
    ...(server.args !== undefined ? { args: Array.isArray(server.args) ? server.args : [] } : {}),
    envKeys: env.keys,
    ...(publicUrl !== undefined ? { url: publicUrl } : {}),
    headerKeys: headers.keys,
    ...(issues.length ? { issues } : {}),
  };
  return { sourceName, publicRow, ...(record ? { record } : {}), secretValues };
}
function parseConfig(
  raw: string,
  existingConnectorNames: readonly string[],
): { servers: ParsedServer[]; secretValues: string[] } {
  let parsed: ClaudeDesktopConfig;
  try {
    parsed = JSON.parse(raw) as ClaudeDesktopConfig;
  } catch {
    throw new Error('Claude Desktop config is not valid JSON');
  }
  const top = asObject(parsed);
  if (!top) throw new Error('Claude Desktop config root must be an object');
  if (parsed.mcpServers == null) return { servers: [], secretValues: [] };
  const mcpServers = asObject(parsed.mcpServers);
  if (!mcpServers) throw new Error('mcpServers must be an object');
  const entries = Object.entries(mcpServers);
  if (entries.length > SERVER_CAP) throw new Error('mcpServers exceeds the ' + SERVER_CAP + ' entry cap');
  const usedNames = new Set<string>();
  const existingNames = new Set(existingConnectorNames.map((name) => String(name).trim().toLowerCase()));
  const servers = entries.map(([name, value], index) =>
    parseServer(name, value, index, usedNames, existingNames));
  return { servers, secretValues: servers.flatMap((row) => row.secretValues) };
}
function configDirectoryFacts(file: string): Record<string, unknown> {
  const dir = path.dirname(file);
  let backupCount = 0;
  let extensionNames: string[] = [];
  try {
    const names = fs.readdirSync(dir).slice(0, 1000);
    backupCount = names.filter((name) =>
      /^claude_desktop_config(?:\.json)?(?:\.|-)?.*(?:bak|backup)/i.test(name)).length;
  } catch {}
  const extensionsPath = path.join(dir, 'Claude Extensions');
  try {
    extensionNames = fs.readdirSync(extensionsPath, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .slice(0, EXTENSION_ENTRY_CAP)
      .map((entry) => entry.name)
      .sort();
  } catch {}
  return {
    backupCount,
    extensions: {
      path: extensionsPath,
      exists: fs.existsSync(extensionsPath),
      installedCount: extensionNames.length,
      names: extensionNames,
    },
  };
}
function scrubString(value: string, secretValues: readonly string[]): string {
  let out = value;
  for (const secret of secretValues) {
    if (!secret) continue;
    out = out.split(secret).join('[redacted:config-secret]');
  }
  for (const pattern of SECRET_SHAPE_PATTERNS) {
    pattern.lastIndex = 0;
    out = out.replace(pattern, '[redacted:secret-shape]');
  }
  return out;
}
function sanitizeForOutput(value: unknown, secretValues: readonly string[], key = ''): unknown {
  if (key === 'args' && Array.isArray(value)) {
    return { count: value.length, values: value.map(() => '[redacted:argument]') };
  }
  if (key === 'url' && typeof value === 'string') return scrubString(summarizeUrl(value), secretValues);
  if (typeof value === 'string') return scrubString(value, secretValues);
  if (Array.isArray(value)) return value.map((item) => sanitizeForOutput(item, secretValues));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const [childKey, child] of Object.entries(value as Record<string, unknown>)) {
      out[childKey] = sanitizeForOutput(child, secretValues, childKey);
    }
    return out;
  }
  return value;
}
function redactAndSerialize(publicResult: unknown, secretValues: readonly string[]): string {
  const sanitized = sanitizeForOutput(publicResult, secretValues);
  return JSON.stringify(sanitized, null, 2);
}
function safeResult(publicResult: unknown, secretValues: readonly string[]): McpConfigImportExecution {
  return {
    output: (() => {
      return redactAndSerialize(publicResult, secretValues); // SECRET_OUTPUT_BACKSTOP
    })(),
  };
}
function cloneRegistration(row: McpConfigImportRegistration): McpConfigImportRegistration {
  return {
    alreadyExists: row.alreadyExists,
    record: {
      ...row.record,
      args: row.record.args ? [...row.record.args] : undefined,
      env: row.record.env ? { ...row.record.env } : undefined,
      headers: row.record.headers ? { ...row.record.headers } : undefined,
    },
  };
}
function importResult(
  publicResult: Record<string, unknown>,
  registrations: McpConfigImportRegistration[],
  secretValues: readonly string[],
): McpConfigImportExecution {
  const output = redactAndSerialize(publicResult, secretValues); // IMPORT_OUTPUT_REDACTION
  let pending = registrations.map(cloneRegistration);
  const execution: McpConfigImportExecution = { output };
  Object.defineProperty(execution, 'takeRegistrations', {
    enumerable: false,
    configurable: false,
    writable: false,
    value: () => {
      const taken = pending;
      pending = [];
      return taken.map(cloneRegistration);
    },
  });
  return execution;
}

export const MCP_CONFIG_IMPORT_TOOL_DEFS = [
  {
    name: 'claude_config_import',
    description:
      'Detect and preview Claude Desktop mcpServers with env/header values and argument values redacted. Default action preview is bounded and read-only. action import creates a one-shot write-only connector batch for the caller to register without replacement; this module never writes config.',
    input_schema: {
      type: 'object',
      properties: {
        action: {
          enum: ['preview', 'import'],
          description: 'preview is the read-only default. import explicitly prepares write-only connector records for caller registration.',
        },
      },
    },
  },
] as const;
export const MCP_CONFIG_IMPORT_TOOL_NAMES: Set<string> = new Set(
  MCP_CONFIG_IMPORT_TOOL_DEFS.map((tool) => tool.name as string),
);

export async function runMcpConfigImportTool(
  name: string,
  input: Record<string, unknown>,
  ctx: McpConfigImportCtx = {},
): Promise<McpConfigImportExecution> {
  if (name !== 'claude_config_import') {
    return safeResult({ ok: false, error: 'unknown MCP config import tool' }, []);
  }
  const actionText = input && typeof input.action === 'string'
    ? input.action.trim().toLowerCase()
    : 'preview';
  if (actionText !== 'preview' && actionText !== 'import') {
    return safeResult({ ok: false, error: 'action must be preview or import' }, []);
  }
  const action = actionText as ImportAction;
  const detected = detectClaudeDesktopConfig(ctx);
  if (!detected.selected) {
    const publicResult = {
      ok: true,
      action,
      detected: false,
      probes: detected.probes,
      serverCount: 0,
      importableCount: 0,
      readyToRegister: 0,
      servers: [],
    };
    return action === 'import' ? importResult(publicResult, [], []) : safeResult(publicResult, []);
  }

  try {
    const read = stableRead(detected.selected.path);
    const parsed = parseConfig(read.text, ctx.existingConnectorNames || []);
    const existingNames = new Set((ctx.existingConnectorNames || [])
      .map((value) => String(value).trim().toLowerCase()));
    const registrations = parsed.servers
      .filter((row): row is ParsedServer & { record: ConnectorConfig } => !!row.record)
      .map((row) => ({
        record: row.record,
        alreadyExists: existingNames.has(row.record.name.toLowerCase()), // COLLISION_GUARD
      }));
    const publicResult: Record<string, unknown> = {
      ok: true,
      action,
      detected: true,
      source: { path: detected.selected.path, bytes: read.bytes },
      probes: detected.probes,
      ...configDirectoryFacts(detected.selected.path),
      serverCount: parsed.servers.length,
      importableCount: registrations.length,
      alreadyExistsCount: registrations.filter((row) => row.alreadyExists).length,
      readyToRegister: registrations.filter((row) => !row.alreadyExists).length,
      servers: parsed.servers.map((row) => row.publicRow),
      note: action === 'import'
        ? 'The caller must skip alreadyExists rows and register the rest with replacement disabled.'
        : 'Preview only. No files or connector state were changed.',
    };
    if (action === 'import') return importResult(publicResult, registrations, parsed.secretValues);
    return safeResult(publicResult, parsed.secretValues);
  } catch (error) {
    return safeResult({
      ok: false,
      action,
      detected: true,
      source: { path: detected.selected.path },
      error: boundedError(error),
    }, []);
  }
}
