export type ConnectorTransport = 'stdio' | 'http' | 'sse';
export type ConnectorSecretTarget = 'env' | 'header';

export interface ConnectorConfig {
  name: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  headers?: Record<string, string>;
  autostart?: boolean;
  enabled?: boolean;
  url?: string;
  transport?: ConnectorTransport;
}

export interface ConnectorRegistrationInput {
  name: unknown;
  transport?: unknown;
  command?: unknown;
  args?: unknown;
  env?: unknown;
  headers?: unknown;
  url?: unknown;
  autostart?: unknown;
  replace?: unknown;
}

export interface ConnectorSecretInput {
  server: unknown;
  target: unknown;
  key: unknown;
  value: unknown;
}

export interface ConnectorSummary {
  server: string;
  transport: ConnectorTransport;
  on_demand: boolean;
  command?: string;
  args_count?: number;
  url?: string;
  env_keys: string[];
  header_keys: string[];
}

export interface ConnectorRegistrationResult {
  servers: ConnectorConfig[];
  summary: ConnectorSummary;
  replaced: boolean;
}

export interface ConnectorSecretResult {
  servers: ConnectorConfig[];
  summary: {
    server: string;
    target: ConnectorSecretTarget;
    key: string;
    stored: true;
  };
}

export class ConnectorRegistryError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ConnectorRegistryError';
    this.code = code;
  }
}

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const HEADER_KEY_RE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$/;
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
const MAX_COMMAND = 2048;
const MAX_ARGUMENTS = 128;
const MAX_ARGUMENT = 4096;
const MAX_SECRET_VALUE = 64 * 1024;
const MAX_MAP_ENTRIES = 64;
const CONTROL_RE = /[\u0000-\u001F\u007F]/;

function reject(code: string, message: string): never {
  throw new ConnectorRegistryError(code, message);
}

function normalizedName(value: unknown, field = 'name'): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!NAME_RE.test(name)) reject('invalid_name', `${field} must match ${NAME_RE.source}`);
  return name;
}

function normalizedTransport(value: unknown, hasUrl: boolean): ConnectorTransport {
  const transport = String(value || (hasUrl ? 'http' : 'stdio')).trim().toLowerCase();
  if (transport !== 'stdio' && transport !== 'http' && transport !== 'sse') {
    reject('invalid_transport', 'transport must be stdio, http, or sse');
  }
  return transport;
}

function normalizedArgs(value: unknown): string[] | undefined {
  if (value == null) return undefined;
  if (!Array.isArray(value)) reject('invalid_shape', 'args must be an array of strings');
  if (value.length > MAX_ARGUMENTS) reject('invalid_shape', `args may contain at most ${MAX_ARGUMENTS} items`);
  const args = value.map((item) => {
    if (typeof item !== 'string' || item.length > MAX_ARGUMENT || CONTROL_RE.test(item)) {
      reject('invalid_shape', `each arg must be a control-free string of at most ${MAX_ARGUMENT} characters`);
    }
    return item;
  });
  return args.length ? args : undefined;
}

function normalizedStringMap(value: unknown, target: ConnectorSecretTarget): Record<string, string> | undefined {
  if (value == null) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) reject('invalid_shape', `${target} values must be an object`);
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > MAX_MAP_ENTRIES) reject('invalid_shape', `${target} may contain at most ${MAX_MAP_ENTRIES} entries`);
  const keyPattern = target === 'env' ? ENV_KEY_RE : HEADER_KEY_RE;
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  const headerKeys = new Set<string>();
  for (const [rawKey, rawValue] of entries) {
    const key = rawKey.trim();
    if (!keyPattern.test(key)) reject('invalid_secret_key', `invalid ${target} key '${rawKey}'`);
    if (target === 'header' && RESERVED_REMOTE_HEADERS.has(key.toLowerCase())) {
      reject('invalid_secret_key', `header '${key}' is managed by the MCP transport`);
    }
    if (target === 'header' && headerKeys.has(key.toLowerCase())) {
      reject('invalid_secret_key', `duplicate header '${key}' differs only by case`);
    }
    if (target === 'header') headerKeys.add(key.toLowerCase());
    if (typeof rawValue !== 'string' || rawValue.length > MAX_SECRET_VALUE || CONTROL_RE.test(rawValue)) {
      reject('invalid_secret', `${target} '${key}' must be a control-free string of at most ${MAX_SECRET_VALUE} characters`);
    }
    out[key] = rawValue;
  }
  return entries.length ? out : undefined;
}

function privateMcpHost(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host === '::1' || host === '0.0.0.0' || host.startsWith('127.')) return true;
  if (host.startsWith('10.') || host.startsWith('192.168.') || host.startsWith('169.254.')) return true;
  const match = host.match(/^172\.(\d+)\./);
  return !!match && Number(match[1]) >= 16 && Number(match[1]) <= 31;
}

function normalizedRemoteUrl(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  let parsed: URL;
  try { parsed = new URL(raw); } catch { reject('invalid_url', 'url must be a valid absolute URL'); }
  if (parsed.username || parsed.password) reject('invalid_url', 'url credentials are not allowed; use connector_set_secret headers');
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') reject('invalid_url', 'url must use http or https');
  if (parsed.protocol === 'http:' && !privateMcpHost(parsed.hostname)) {
    reject('invalid_url', 'public remote connectors must use https');
  }
  return parsed.toString();
}

function runningSet(running: ReadonlySet<string>): Set<string> {
  return new Set([...running].map((name) => String(name).trim().toLowerCase()));
}

function cloneConnector(connector: ConnectorConfig): ConnectorConfig {
  return {
    ...connector,
    args: connector.args ? [...connector.args] : undefined,
    env: connector.env ? { ...connector.env } : undefined,
    headers: connector.headers ? { ...connector.headers } : undefined,
  };
}

function validatedConnector(input: ConnectorRegistrationInput): ConnectorConfig {
  const name = normalizedName(input.name);
  const hasUrl = typeof input.url === 'string' && !!input.url.trim();
  const transport = normalizedTransport(input.transport, hasUrl);
  const autostart = input.autostart === true;

  if (transport === 'stdio') {
    const command = typeof input.command === 'string' ? input.command.trim() : '';
    if (!command || command.length > MAX_COMMAND || CONTROL_RE.test(command)) {
      reject('invalid_shape', `stdio command must be a control-free string of at most ${MAX_COMMAND} characters`);
    }
    if (hasUrl) reject('invalid_shape', 'stdio connectors cannot define url');
    const headers = normalizedStringMap(input.headers, 'header');
    if (headers) reject('invalid_shape', 'stdio connectors cannot define headers');
    return {
      name,
      command,
      args: normalizedArgs(input.args),
      env: normalizedStringMap(input.env, 'env'),
      transport: 'stdio',
      autostart: autostart ? undefined : false,
    };
  }

  if (typeof input.command === 'string' && input.command.trim()) reject('invalid_shape', 'remote connectors cannot define command');
  if (input.args != null && Array.isArray(input.args) && input.args.length) reject('invalid_shape', 'remote connectors cannot define args');
  const env = normalizedStringMap(input.env, 'env');
  if (env) reject('invalid_shape', 'remote connectors cannot define env');
  return {
    name,
    command: '',
    url: normalizedRemoteUrl(input.url),
    transport,
    headers: normalizedStringMap(input.headers, 'header'),
    autostart: autostart ? undefined : false,
  };
}

function summarizedUrl(raw: string): string {
  try {
    const parsed = new URL(raw);
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return '[invalid url]';
  }
}

export function redactConnector(connector: ConnectorConfig): ConnectorSummary {
  const transport = normalizedTransport(connector.transport, !!connector.url);
  return {
    server: connector.name,
    transport,
    on_demand: connector.autostart === false,
    ...(transport === 'stdio' ? { command: connector.command || '', args_count: connector.args?.length || 0 } : {}),
    ...(connector.url ? { url: summarizedUrl(connector.url) } : {}),
    env_keys: Object.keys(connector.env || {}).sort(),
    header_keys: Object.keys(connector.headers || {}).sort(),
  };
}

export function registerConnector(
  current: readonly ConnectorConfig[],
  input: ConnectorRegistrationInput,
  running: ReadonlySet<string>,
): ConnectorRegistrationResult {
  const connector = validatedConnector(input);
  const index = current.findIndex((item) => item.name.toLowerCase() === connector.name.toLowerCase());
  if (index >= 0 && runningSet(running).has(current[index].name.toLowerCase())) {
    reject('running_config', `connector '${current[index].name}' is running; stop it with connector_control before replacing its config`);
  }
  if (index >= 0 && input.replace !== true) {
    reject('duplicate', `connector '${current[index].name}' already exists; pass replace:true after stopping it to replace the config`);
  }
  const servers = current.map(cloneConnector);
  if (index >= 0) servers[index] = connector;
  else servers.push(connector);
  return { servers, summary: redactConnector(connector), replaced: index >= 0 };
}

export function setConnectorSecret(
  current: readonly ConnectorConfig[],
  input: ConnectorSecretInput,
  running: ReadonlySet<string>,
): ConnectorSecretResult {
  const serverName = normalizedName(input.server, 'server');
  const index = current.findIndex((item) => item.name.toLowerCase() === serverName.toLowerCase());
  if (index < 0) reject('not_found', `no connector named '${serverName}'`);
  const connector = current[index];
  if (runningSet(running).has(connector.name.toLowerCase())) {
    reject('running_config', `connector '${connector.name}' is running; stop it with connector_control before changing secrets`);
  }
  const target = String(input.target || '').trim().toLowerCase();
  if (target !== 'env' && target !== 'header') reject('invalid_secret_target', 'target must be env or header');
  const typedTarget = target as ConnectorSecretTarget;
  const keyPattern = typedTarget === 'env' ? ENV_KEY_RE : HEADER_KEY_RE;
  const key = typeof input.key === 'string' ? input.key.trim() : '';
  if (!keyPattern.test(key)) reject('invalid_secret_key', `invalid ${typedTarget} key`);
  if (typedTarget === 'header' && RESERVED_REMOTE_HEADERS.has(key.toLowerCase())) {
    reject('invalid_secret_key', `header '${key}' is managed by the MCP transport`);
  }
  const value = typeof input.value === 'string' ? input.value : '';
  if (!value || value.length > MAX_SECRET_VALUE || CONTROL_RE.test(value)) {
    reject('invalid_secret', `secret value must be a non-empty control-free string of at most ${MAX_SECRET_VALUE} characters`);
  }
  const transport = normalizedTransport(connector.transport, !!connector.url);
  if (typedTarget === 'env' && transport !== 'stdio') reject('invalid_secret_target', 'env secrets are only used by stdio connectors');
  if (typedTarget === 'header' && transport === 'stdio') reject('invalid_secret_target', 'header secrets are only used by remote connectors');

  const servers = current.map(cloneConnector);
  const next = servers[index];
  if (typedTarget === 'env') next.env = { ...(next.env || {}), [key]: value };
  else {
    const headers = { ...(next.headers || {}) };
    for (const priorKey of Object.keys(headers)) {
      if (priorKey.toLowerCase() === key.toLowerCase()) delete headers[priorKey];
    }
    next.headers = { ...headers, [key]: value };
  }
  return {
    servers,
    summary: { server: next.name, target: typedTarget, key, stored: true },
  };
}
