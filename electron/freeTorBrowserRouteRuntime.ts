import { spawn as nodeSpawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { createConnection, createServer, isIP, type Server, type Socket } from 'node:net';
import path from 'node:path';
import { connect as tlsConnect } from 'node:tls';

import {
  buildTorClientConfig,
  FREE_TOR_ROUTE_LIMITS,
  torSpawnOptions,
  type TorCheckObservation,
  type TorCityWitnessObservation,
  type TorControlObservation,
  type TorIpObservation,
  type TorProfileHandle,
  type TorProfileStartInput,
  type TorRelayCandidate,
  type TorRouteProofInput,
  type TorRouteTarget,
} from './freeTorBrowserRoute.js';

const CONTROL_REPLY_LIMIT_BYTES = 8 * 1024 * 1024;
const HTTP_REPLY_LIMIT_BYTES = 128 * 1024;
const STDERR_TAIL_LIMIT_BYTES = 64 * 1024;
const DEFAULT_BOOTSTRAP_TIMEOUT_MS = 90_000;
const DEFAULT_NETWORK_TIMEOUT_MS = 15_000;
const DEFAULT_RESOURCE_POLL_MS = 15_000;
const DISCOVERY_IDLE_MS = 30_000;
const MAX_DISCOVERY_CANDIDATES = 32;
const PROFILE_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const COUNTRY = /^[A-Z]{2}$/;
const FINGERPRINT = /^[A-F0-9]{40}$/;
const RUNTIME_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STABLE_PROFILE = /^[a-f0-9]{24}$/;
const TOR_OWNER_FILE = '.apex-tor-owner-v1.json';

interface TorHostChild {
  pid?: number;
  exitCode: number | null;
  stdout: NodeJS.ReadableStream;
  stderr: NodeJS.ReadableStream;
  once(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
  once(event: 'error', listener: (error: Error) => void): this;
}

export interface TorControlReply {
  code: number;
  lines: string[];
  data?: string;
}

interface RuntimeChild {
  child: TorHostChild;
  pid: number;
  runtimeId: string;
  profileId: string;
  kind: 'profile' | 'discovery';
  dataDirectory: string;
  configPath: string;
  cookiePath: string;
  socksPort: number;
  controlPort: number;
  stderrTail: Buffer;
  expectedExit: boolean;
  exited: boolean;
  stopPromise?: Promise<void>;
  exitPromise: Promise<void>;
  resolveExit: () => void;
  unexpectedExitReason?: string;
  unexpectedExitListeners: Set<(reason: string) => void>;
}

interface GeoIpRange {
  start: number;
  end: number;
  countryCode: string;
}

interface TorHostDependencies {
  spawnTor(input: ReturnType<typeof torSpawnOptions>): TorHostChild;
  control(input: { controlPort: number; cookie: Buffer; command: string; timeoutMs: number; signal?: AbortSignal }): Promise<TorControlReply>;
  directJson(input: { hostname: string; pathname: string; timeoutMs: number; signal?: AbortSignal }): Promise<unknown>;
  routedJson(input: {
    socksPort: number;
    username: string;
    password: string;
    hostname: string;
    pathname: string;
    timeoutMs: number;
    signal?: AbortSignal;
  }): Promise<unknown>;
}

export interface FreeTorBrowserRouteHostOptions {
  userDataPath: string;
  torBundleDirectory: string;
  treeKill(child: TorHostChild): void | Promise<void>;
  getProcessRssBytes(pid: number): number | Promise<number>;
  now?: () => number;
  bootstrapTimeoutMs?: number;
  networkTimeoutMs?: number;
  resourcePollMs?: number;
  dependencies?: Partial<TorHostDependencies>;
}

interface TorRuntimeOwnerV1 {
  schemaVersion: 1;
  bootId: string;
  pid: number;
  processToken: string;
  createdAtMs: number;
}

export interface TorRuntimeResidueSweepResult {
  removedRoots: number;
  preservedLive: number;
  skippedUnsafe: number;
  retainedBytes: number;
}

export async function sweepFreeTorRuntimeResidue(input: {
  userDataPath: string;
  currentBootId: string;
  nowMs?: number;
  isOwnerAlive?: (owner: TorRuntimeOwnerV1) => boolean | Promise<boolean>;
}): Promise<TorRuntimeResidueSweepResult> {
  const userDataRoot = validRoot(input.userDataPath, 'user_data_path');
  const runtimeRoot = path.join(userDataRoot, 'tor-routes');
  await mkdir(runtimeRoot, { recursive: true });
  const result: TorRuntimeResidueSweepResult = { removedRoots: 0, preservedLive: 0, skippedUnsafe: 0, retainedBytes: 0 };
  const ownerAlive = input.isOwnerAlive ?? ((owner: TorRuntimeOwnerV1) => {
    try { process.kill(owner.pid, 0); return true; } catch { return false; }
  });
  const candidates: string[] = [];
  for (const kind of ['profiles', 'discovery'] as const) {
    const kindRoot = path.join(runtimeRoot, kind);
    const profiles = await readdir(kindRoot, { withFileTypes: true }).catch(() => []);
    for (const profile of profiles) {
      if (!profile.isDirectory() || profile.isSymbolicLink() || !STABLE_PROFILE.test(profile.name)) {
        result.skippedUnsafe += 1;
        continue;
      }
      const profileRoot = path.join(kindRoot, profile.name);
      const runtimes = await readdir(profileRoot, { withFileTypes: true }).catch(() => []);
      for (const runtime of runtimes) {
        if (!runtime.isDirectory() || runtime.isSymbolicLink() || !RUNTIME_ID.test(runtime.name)) {
          result.skippedUnsafe += 1;
          continue;
        }
        candidates.push(path.join(profileRoot, runtime.name));
      }
    }
  }
  for (const candidate of candidates.slice(0, 256)) {
    const info = await lstat(candidate).catch(() => null);
    if (!info?.isDirectory() || info.isSymbolicLink()) {
      result.skippedUnsafe += 1;
      continue;
    }
    const resolvedRoot = await realpath(runtimeRoot).catch(() => null);
    const resolvedCandidate = await realpath(candidate).catch(() => null);
    if (!resolvedRoot || !resolvedCandidate || resolvedCandidate === resolvedRoot || !pathInside(resolvedRoot, resolvedCandidate)) {
      result.skippedUnsafe += 1;
      continue;
    }
    let owner: TorRuntimeOwnerV1 | null = null;
    try {
      const parsed = JSON.parse(await readFile(path.join(candidate, TOR_OWNER_FILE), 'utf8')) as TorRuntimeOwnerV1;
      if (parsed.schemaVersion === 1 && typeof parsed.bootId === 'string' && parsed.bootId.length >= 8
        && Number.isSafeInteger(parsed.pid) && parsed.pid > 0
        && typeof parsed.processToken === 'string' && parsed.processToken.length >= 8
        && Number.isFinite(parsed.createdAtMs) && parsed.createdAtMs > 0) owner = parsed;
    } catch {}
    if (!owner) {
      const entries = await readdir(candidate, { withFileTypes: true }).catch(() => []);
      if (entries.length === 0) {
        await safeRemoveRuntimeDirectory(runtimeRoot, candidate);
        result.removedRoots += 1;
        continue;
      }
      result.skippedUnsafe += 1;
      result.retainedBytes += await boundedDirectoryBytes(candidate, FREE_TOR_ROUTE_LIMITS.fabricMutableDataBytes).catch(() => 0);
      continue;
    }
    if (owner.bootId === input.currentBootId || await ownerAlive(owner)) {
      result.preservedLive += 1;
      result.retainedBytes += await boundedDirectoryBytes(candidate, FREE_TOR_ROUTE_LIMITS.fabricMutableDataBytes).catch(() => 0);
      continue;
    }
    await safeRemoveRuntimeDirectory(runtimeRoot, candidate);
    result.removedRoots += 1;
  }
  if (candidates.length > 256) result.skippedUnsafe += candidates.length - 256;
  return result;
}

export interface FreeTorBrowserRouteHost {
  listCandidateRelays(signal?: AbortSignal): Promise<TorRelayCandidate[]>;
  proveCandidate(candidate: TorRelayCandidate, signal?: AbortSignal): Promise<TorRouteProofInput>;
  startProfile(input: TorProfileStartInput, signal?: AbortSignal): Promise<TorProfileHandle>;
  probeDirect(input: { profileId: string }, signal?: AbortSignal): Promise<TorIpObservation>;
  probeProfile(input: TorProfileStartInput & { handle: TorProfileHandle; direct: TorIpObservation }, signal?: AbortSignal): Promise<TorRouteProofInput>;
  shutdown(): Promise<void>;
  getPublicState(): {
    profiles: number;
    discovery: boolean;
    children: number;
    boots: number;
    queuedBoots: number;
  };
}

function validRoot(value: string, name: string): string {
  const resolved = path.resolve(String(value || ''));
  if (!path.isAbsolute(resolved) || /[\r\n\u0000]/.test(resolved)) throw new Error(`tor_${name}_invalid`);
  return resolved;
}

function normalizedProfileId(value: string): string {
  const profileId = String(value || '').trim();
  if (!PROFILE_KEY.test(profileId)) throw new Error('tor_profile_id_invalid');
  return profileId;
}

function normalizedCountry(value: string): string {
  const countryCode = String(value || '').trim().toUpperCase();
  if (!COUNTRY.test(countryCode)) throw new Error('tor_country_invalid');
  return countryCode;
}

function normalizedFingerprint(value: string): string {
  const fingerprint = String(value || '').replace(/\s+/g, '').toUpperCase();
  if (!FINGERPRINT.test(fingerprint)) throw new Error('tor_relay_fingerprint_invalid');
  return fingerprint;
}

function boundedPositiveInteger(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error('tor_runtime_limit_invalid');
  return value;
}

function pathInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function assertRegularFile(filePath: string, root: string, reason: string): Promise<void> {
  const info = await lstat(filePath).catch(() => null);
  if (!info?.isFile() || info.isSymbolicLink()) throw new Error(reason);
  const resolvedRoot = await realpath(root);
  const resolvedFile = await realpath(filePath);
  if (!pathInside(resolvedRoot, resolvedFile)) throw new Error(reason);
}

async function safeRemoveRuntimeDirectory(root: string, directory: string): Promise<void> {
  const info = await lstat(directory).catch(() => null);
  if (!info) return;
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('tor_runtime_cleanup_target_invalid');
  const resolvedRoot = await realpath(root);
  const resolvedDirectory = await realpath(directory);
  if (resolvedDirectory === resolvedRoot || !pathInside(resolvedRoot, resolvedDirectory)) {
    throw new Error('tor_runtime_cleanup_boundary_invalid');
  }
  await rm(resolvedDirectory, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
}

async function boundedDirectoryBytes(directory: string, limit: number): Promise<number> {
  let total = 0;
  const pending = [directory];
  while (pending.length) {
    const current = pending.pop()!;
    const entries = await readdir(current, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.isSymbolicLink()) return limit + 1;
      const entryPath = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(entryPath);
      else if (entry.isFile()) {
        total += (await stat(entryPath)).size;
        if (total > limit) return total;
      }
    }
  }
  return total;
}

function ipv4Number(value: string): number | null {
  if (isIP(value) !== 4) return null;
  const octets = value.split('.').map(Number);
  return (((octets[0] * 256 + octets[1]) * 256 + octets[2]) * 256 + octets[3]) >>> 0;
}

export function parseTorGeoIpFile(value: string): GeoIpRange[] {
  const rows: GeoIpRange[] = [];
  for (const line of String(value || '').split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^\s*"?(\d+)"?\s*,\s*"?(\d+)"?\s*,\s*"?([A-Za-z]{2})"?\s*$/);
    if (!match) continue;
    const start = Number(match[1]);
    const end = Number(match[2]);
    const countryCode = match[3].toUpperCase();
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end > 0xffffffff) continue;
    rows.push({ start, end, countryCode });
  }
  return rows.sort((left, right) => left.start - right.start);
}

function lookupCountry(ranges: GeoIpRange[], address: string): string | null {
  const needle = ipv4Number(address);
  if (needle === null) return null;
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const range = ranges[middle];
    if (needle < range.start) high = middle - 1;
    else if (needle > range.end) low = middle + 1;
    else return range.countryCode;
  }
  return null;
}

function identityToFingerprint(value: string): string | null {
  try {
    const decoded = Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    return decoded.length === 20 ? decoded.toString('hex').toUpperCase() : null;
  } catch {
    return null;
  }
}

export function parseTorNetworkStatus(input: {
  value: string;
  geoipRanges: GeoIpRange[];
  observedAt: number;
}): TorRelayCandidate[] {
  const rows: TorRelayCandidate[] = [];
  let relay: { fingerprint: string; address: string; flags: string[] } | null = null;
  const flush = () => {
    if (!relay) return;
    const countryCode = lookupCountry(input.geoipRanges, relay.address);
    const flags = new Set(relay.flags);
    if (countryCode && flags.has('Exit') && flags.has('Running') && flags.has('Valid') && !flags.has('BadExit')) {
      rows.push({
        fingerprint: relay.fingerprint,
        address: relay.address,
        countryCode,
        flags: [...flags],
        lastSeenAt: input.observedAt,
      });
    }
  };
  for (const line of String(input.value || '').split(/\r?\n/)) {
    if (line.startsWith('r ')) {
      flush();
      const fields = line.trim().split(/\s+/);
      const fingerprint = identityToFingerprint(fields[2] || '');
      const address = fields[6] || '';
      relay = fingerprint && isIP(address) === 4 ? { fingerprint, address, flags: [] } : null;
    } else if (relay && line.startsWith('s ')) {
      relay.flags = line.trim().split(/\s+/).slice(1);
    }
  }
  flush();
  return rows;
}

function selectDiscoveryCandidates(candidates: TorRelayCandidate[]): TorRelayCandidate[] {
  const byCountry = new Map<string, TorRelayCandidate[]>();
  for (const candidate of candidates) {
    const bucket = byCountry.get(candidate.countryCode) || [];
    bucket.push(candidate);
    byCountry.set(candidate.countryCode, bucket);
  }
  const selected: TorRelayCandidate[] = [];
  for (const candidate of (byCountry.get('US') || []).slice(0, 12)) selected.push(candidate);
  for (const countryCode of [...byCountry.keys()].filter((value) => value !== 'US').sort()) {
    const candidate = byCountry.get(countryCode)?.[0];
    if (candidate) selected.push(candidate);
    if (selected.length >= MAX_DISCOVERY_CANDIDATES) break;
  }
  if (!selected.length) return candidates.slice(0, MAX_DISCOVERY_CANDIDATES);
  return selected.slice(0, MAX_DISCOVERY_CANDIDATES);
}

function socketReader(socket: Socket, limit: number) {
  let buffer = Buffer.alloc(0);
  let waiter: (() => void) | null = null;
  let failure: Error | null = null;
  socket.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    if (buffer.length > limit) failure = new Error('tor_response_too_large');
    waiter?.();
  });
  socket.once('error', (error) => { failure = error; waiter?.(); });
  socket.once('close', () => { failure ||= new Error('tor_socket_closed'); waiter?.(); });
  const wait = async () => {
    if (failure) throw failure;
    await new Promise<void>((resolve) => { waiter = resolve; });
    waiter = null;
    if (failure) throw failure;
  };
  return {
    async readBytes(length: number): Promise<Buffer> {
      while (buffer.length < length) await wait();
      const result = buffer.subarray(0, length);
      buffer = buffer.subarray(length);
      return result;
    },
    async readLine(): Promise<string> {
      while (true) {
        const end = buffer.indexOf('\r\n');
        if (end >= 0) {
          const result = buffer.subarray(0, end).toString('utf8');
          buffer = buffer.subarray(end + 2);
          return result;
        }
        await wait();
      }
    },
    takeAll(): Buffer { const result = buffer; buffer = Buffer.alloc(0); return result; },
  };
}

async function connectSocket(host: string, port: number, timeoutMs: number, signal?: AbortSignal): Promise<Socket> {
  return await new Promise<Socket>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new Error('tor_host_stopped'));
      return;
    }
    const socket = createConnection({ host, port });
    const onAbort = () => socket.destroy(signal?.reason instanceof Error ? signal.reason : new Error('tor_host_stopped'));
    signal?.addEventListener('abort', onAbort, { once: true });
    socket.once('close', () => signal?.removeEventListener('abort', onAbort));
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('tor_connect_timeout'));
    }, timeoutMs);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.setTimeout(timeoutMs, () => socket.destroy(new Error('tor_socket_timeout')));
      resolve(socket);
    });
    socket.once('error', (error) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(error);
    });
  });
}

async function readControlReply(reader: ReturnType<typeof socketReader>): Promise<TorControlReply> {
  const first = await reader.readLine();
  const parsed = first.match(/^(\d{3})([ +\-])(.*)$/);
  if (!parsed) throw new Error('tor_control_reply_invalid');
  const code = Number(parsed[1]);
  const separator = parsed[2];
  const lines = [parsed[3]];
  let data: string | undefined;
  if (separator === '+') {
    const body: string[] = [];
    while (true) {
      const line = await reader.readLine();
      if (line === '.') break;
      body.push(line.startsWith('..') ? line.slice(1) : line);
    }
    data = body.join('\n');
    const terminal = await reader.readLine();
    if (terminal !== `${code} OK`) throw new Error('tor_control_multiline_invalid');
  } else if (separator === '-') {
    while (true) {
      const line = await reader.readLine();
      const continuation = line.match(new RegExp(`^${code}([ -])(.*)$`));
      if (!continuation) throw new Error('tor_control_continuation_invalid');
      lines.push(continuation[2]);
      if (continuation[1] === ' ') break;
    }
  }
  return { code, lines, ...(data === undefined ? {} : { data }) };
}

export async function sendTorControlCommand(input: {
  controlPort: number;
  cookie: Buffer;
  command: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<TorControlReply> {
  if (!Buffer.isBuffer(input.cookie) || input.cookie.length !== 32) throw new Error('tor_control_cookie_invalid');
  if (!/^[A-Z][A-Z0-9]*(?: [^\r\n\u0000]*)?$/.test(input.command)) throw new Error('tor_control_command_invalid');
  const socket = await connectSocket('127.0.0.1', input.controlPort, input.timeoutMs, input.signal);
  const reader = socketReader(socket, CONTROL_REPLY_LIMIT_BYTES);
  try {
    socket.write(`AUTHENTICATE ${input.cookie.toString('hex')}\r\n`);
    const authenticated = await readControlReply(reader);
    if (authenticated.code !== 250) throw new Error('tor_control_authentication_failed');
    socket.write(`${input.command}\r\n`);
    const reply = await readControlReply(reader);
    if (reply.code !== 250) throw new Error('tor_control_command_failed');
    return reply;
  } finally {
    socket.destroy();
  }
}

async function socksConnect(input: {
  socksPort: number;
  username: string;
  password: string;
  hostname: string;
  port: number;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<Socket> {
  const socket = await connectSocket('127.0.0.1', input.socksPort, input.timeoutMs, input.signal);
  const reader = socketReader(socket, HTTP_REPLY_LIMIT_BYTES);
  try {
    socket.write(Buffer.from([0x05, 0x01, 0x02]));
    const greeting = await reader.readBytes(2);
    if (greeting[0] !== 0x05 || greeting[1] !== 0x02) throw new Error('tor_socks_auth_method_rejected');
    const username = Buffer.from(input.username, 'utf8');
    const password = Buffer.from(input.password, 'utf8');
    if (!username.length || username.length > 255 || !password.length || password.length > 255) {
      throw new Error('tor_socks_credentials_invalid');
    }
    socket.write(Buffer.concat([Buffer.from([0x01, username.length]), username, Buffer.from([password.length]), password]));
    const authenticated = await reader.readBytes(2);
    if (authenticated[0] !== 0x01 || authenticated[1] !== 0x00) throw new Error('tor_socks_authentication_failed');
    const hostname = Buffer.from(input.hostname, 'ascii');
    if (!hostname.length || hostname.length > 255) throw new Error('tor_socks_hostname_invalid');
    socket.write(Buffer.concat([
      Buffer.from([0x05, 0x01, 0x00, 0x03, hostname.length]),
      hostname,
      Buffer.from([(input.port >>> 8) & 0xff, input.port & 0xff]),
    ]));
    const response = await reader.readBytes(4);
    if (response[0] !== 0x05 || response[1] !== 0x00) throw new Error('tor_socks_connect_failed');
    const addressLength = response[3] === 0x01 ? 4 : response[3] === 0x04 ? 16
      : response[3] === 0x03 ? (await reader.readBytes(1))[0] : -1;
    if (addressLength < 0) throw new Error('tor_socks_reply_invalid');
    await reader.readBytes(addressLength + 2);
    const buffered = reader.takeAll();
    if (buffered.length) socket.unshift(buffered);
    return socket;
  } catch (error) {
    socket.destroy();
    throw error;
  }
}

function decodeChunked(value: Buffer): Buffer {
  let offset = 0;
  const chunks: Buffer[] = [];
  let total = 0;
  while (offset < value.length) {
    const lineEnd = value.indexOf('\r\n', offset);
    if (lineEnd < 0) throw new Error('tor_http_chunk_invalid');
    const size = Number.parseInt(value.subarray(offset, lineEnd).toString('ascii').split(';')[0], 16);
    if (!Number.isSafeInteger(size) || size < 0) throw new Error('tor_http_chunk_invalid');
    offset = lineEnd + 2;
    if (size === 0) break;
    if (offset + size + 2 > value.length) throw new Error('tor_http_chunk_truncated');
    chunks.push(value.subarray(offset, offset + size));
    total += size;
    if (total > HTTP_REPLY_LIMIT_BYTES) throw new Error('tor_response_too_large');
    offset += size + 2;
  }
  return Buffer.concat(chunks);
}

function parseHttpJson(value: Buffer): unknown {
  const headerEnd = value.indexOf('\r\n\r\n');
  if (headerEnd < 0) throw new Error('tor_http_reply_invalid');
  const headerText = value.subarray(0, headerEnd).toString('latin1');
  const status = Number(headerText.match(/^HTTP\/1\.[01] (\d{3})/i)?.[1]);
  if (!Number.isSafeInteger(status) || status < 200 || status >= 300) throw new Error('tor_http_status_failed');
  const headers = new Map<string, string>();
  for (const line of headerText.split('\r\n').slice(1)) {
    const separator = line.indexOf(':');
    if (separator > 0) headers.set(line.slice(0, separator).trim().toLowerCase(), line.slice(separator + 1).trim());
  }
  const rawBody = value.subarray(headerEnd + 4);
  const body = /chunked/i.test(headers.get('transfer-encoding') || '') ? decodeChunked(rawBody) : rawBody;
  if (body.length > HTTP_REPLY_LIMIT_BYTES) throw new Error('tor_response_too_large');
  return JSON.parse(body.toString('utf8')) as unknown;
}

async function routedHttpsJson(input: {
  socksPort: number;
  username: string;
  password: string;
  hostname: string;
  pathname: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<unknown> {
  const socks = await socksConnect({ ...input, port: 443 });
  const tls = tlsConnect({ socket: socks, servername: input.hostname, rejectUnauthorized: true });
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      if (input.signal?.aborted) {
        reject(input.signal.reason instanceof Error ? input.signal.reason : new Error('tor_host_stopped'));
        return;
      }
      const timer = setTimeout(() => reject(new Error('tor_tls_timeout')), input.timeoutMs);
      const onAbort = () => tls.destroy(input.signal?.reason instanceof Error ? input.signal.reason : new Error('tor_host_stopped'));
      input.signal?.addEventListener('abort', onAbort, { once: true });
      tls.once('secureConnect', () => {
        clearTimeout(timer);
        input.signal?.removeEventListener('abort', onAbort);
        resolve();
      });
      tls.once('error', (error) => {
        clearTimeout(timer);
        input.signal?.removeEventListener('abort', onAbort);
        reject(error);
      });
    });
    tls.write([
      `GET ${input.pathname} HTTP/1.1`,
      `Host: ${input.hostname}`,
      'Accept: application/json',
      'Accept-Encoding: identity',
      'Connection: close',
      'User-Agent: Apex-Tor-Route/1',
      '',
      '',
    ].join('\r\n'));
    const response = await new Promise<Buffer>((resolve, reject) => {
      const timer = setTimeout(() => {
        tls.destroy();
        reject(new Error('tor_http_timeout'));
      }, input.timeoutMs);
      tls.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > HTTP_REPLY_LIMIT_BYTES) {
          clearTimeout(timer);
          tls.destroy();
          reject(new Error('tor_response_too_large'));
          return;
        }
        chunks.push(chunk);
      });
      tls.once('end', () => { clearTimeout(timer); resolve(Buffer.concat(chunks)); });
      tls.once('error', (error) => { clearTimeout(timer); reject(error); });
    });
    return parseHttpJson(response);
  } finally {
    tls.destroy();
  }
}

async function directHttpsJson(input: { hostname: string; pathname: string; timeoutMs: number; signal?: AbortSignal }): Promise<unknown> {
  const timeoutSignal = AbortSignal.timeout(input.timeoutMs);
  const response = await fetch(`https://${input.hostname}${input.pathname}`, {
    method: 'GET',
    redirect: 'error',
    headers: { accept: 'application/json', 'accept-encoding': 'identity', 'user-agent': 'Apex-Tor-Route/1' },
    signal: input.signal ? AbortSignal.any([input.signal, timeoutSignal]) : timeoutSignal,
  });
  if (!response.ok) throw new Error('tor_direct_probe_failed');
  const body = await response.text();
  if (Buffer.byteLength(body) > HTTP_REPLY_LIMIT_BYTES) throw new Error('tor_response_too_large');
  return JSON.parse(body) as unknown;
}

function defaultSpawn(input: ReturnType<typeof torSpawnOptions>): TorHostChild {
  return nodeSpawn(input.command, input.args, {
    ...input.options,
    stdio: [...input.options.stdio],
  }) as unknown as TorHostChild;
}

async function reserveLoopbackPorts(): Promise<{ socksPort: number; controlPort: number; release(): Promise<void> }> {
  const servers: Server[] = [];
  const reserve = async (): Promise<number> => await new Promise<number>((resolve, reject) => {
    const server = createServer();
    servers.push(server);
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') reject(new Error('tor_port_reservation_failed'));
      else resolve(address.port);
    });
  });
  try {
    const socksPort = await reserve();
    const controlPort = await reserve();
    return {
      socksPort,
      controlPort,
      async release() {
        await Promise.all(servers.map(async (server) => await new Promise<void>((resolve) => server.close(() => resolve()))));
      },
    };
  } catch (error) {
    await Promise.allSettled(servers.map(async (server) => await new Promise<void>((resolve) => server.close(() => resolve()))));
    throw error;
  }
}

function parseIpObservation(value: unknown, observedAt: number): TorIpObservation {
  const data = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const publicIp = String(data.ip || '').trim().toLowerCase();
  if (!isIP(publicIp)) throw new Error('tor_ip_observation_invalid');
  return { publicIp, observedAt };
}

function parseTorCheck(value: unknown, observedAt: number): TorCheckObservation {
  const data = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const publicIp = String(data.IP || data.ip || '').trim().toLowerCase();
  if (!isIP(publicIp)) throw new Error('tor_check_ip_invalid');
  return { publicIp, isTor: data.IsTor === true || data.isTor === true, observedAt };
}

function parseCityWitness(value: unknown, observedAt: number): TorCityWitnessObservation {
  const data = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const publicIp = String(data.ip || '').trim().toLowerCase();
  const countryCode = String(data.country_code || '').trim().toUpperCase();
  const city = String(data.city || '').trim().replace(/\s+/g, ' ');
  const success = data.success !== false;
  if (!isIP(publicIp) || !COUNTRY.test(countryCode) || !city || city.length > 120) {
    throw new Error('tor_city_witness_invalid');
  }
  return { publicIp, countryCode, city, success, observedAt };
}

function bootstrapProgress(reply: TorControlReply): number {
  const text = [...reply.lines, reply.data || ''].join('\n');
  const progress = Number(text.match(/\bPROGRESS=(\d{1,3})\b/)?.[1]);
  return Number.isSafeInteger(progress) ? progress : 0;
}

function circuitExitFingerprints(reply: TorControlReply): string[] {
  const text = reply.data || reply.lines.join('\n');
  const fingerprints: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const fields = line.trim().split(/\s+/);
    if (fields[1] !== 'BUILT' || !fields[2] || !fields.some((field) => field === 'PURPOSE=GENERAL')) continue;
    const last = fields[2].split(',').at(-1)?.match(/^\$?([A-Fa-f0-9]{40})/)?.[1];
    if (last) fingerprints.push(last.toUpperCase());
  }
  return fingerprints;
}

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error('tor_host_stopped');
}

async function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw abortReason(signal);
  return await new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (run: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      run();
    };
    const onAbort = () => finish(() => reject(abortReason(signal)));
    signal.addEventListener('abort', onAbort, { once: true });
    operation.then(
      (value) => finish(() => resolve(value)),
      (error) => finish(() => reject(error)),
    );
  });
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortReason(signal));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortReason(signal!));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createFreeTorBrowserRouteHost(options: FreeTorBrowserRouteHostOptions): FreeTorBrowserRouteHost {
  const userDataRoot = validRoot(options.userDataPath, 'user_data_path');
  const bundleRoot = validRoot(options.torBundleDirectory, 'bundle_path');
  const runtimeRoot = path.join(userDataRoot, 'tor-routes');
  const bootId = randomUUID();
  const processToken = randomBytes(16).toString('hex');
  const torExePath = path.join(bundleRoot, 'tor', 'tor.exe');
  const geoipFile = path.join(bundleRoot, 'data', 'geoip');
  const geoip6File = path.join(bundleRoot, 'data', 'geoip6');
  const now = options.now ?? Date.now;
  const bootstrapTimeoutMs = boundedPositiveInteger(options.bootstrapTimeoutMs, DEFAULT_BOOTSTRAP_TIMEOUT_MS, 1_000, 5 * 60_000);
  const networkTimeoutMs = boundedPositiveInteger(options.networkTimeoutMs, DEFAULT_NETWORK_TIMEOUT_MS, 1_000, 60_000);
  const resourcePollMs = boundedPositiveInteger(options.resourcePollMs, DEFAULT_RESOURCE_POLL_MS, 100, 60_000);
  const dependencies: TorHostDependencies = {
    spawnTor: options.dependencies?.spawnTor ?? defaultSpawn,
    control: options.dependencies?.control ?? sendTorControlCommand,
    directJson: options.dependencies?.directJson ?? directHttpsJson,
    routedJson: options.dependencies?.routedJson ?? routedHttpsJson,
  };
  const children = new Map<string, RuntimeChild>();
  const profileRuntimes = new Map<string, RuntimeChild>();
  const startingProfiles = new Set<string>();
  const restartHistory = new Map<string, number[]>();
  let discovery: RuntimeChild | null = null;
  let discoveryPromise: Promise<RuntimeChild> | null = null;
  let discoveryIdleTimer: ReturnType<typeof setTimeout> | null = null;
  let geoipRangesPromise: Promise<GeoIpRange[]> | null = null;
  let resourceTimer: ReturnType<typeof setInterval> | null = null;
  let shuttingDown = false;
  let shutdownPromise: Promise<void> | null = null;
  const shutdownController = new AbortController();
  let residueSweepPromise: Promise<TorRuntimeResidueSweepResult> | null = null;
  let activeBoots = 0;
  const bootQueue: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];

  const operationSignal = (caller?: AbortSignal): AbortSignal => caller
    ? AbortSignal.any([shutdownController.signal, caller])
    : shutdownController.signal;
  const assertRunning = (signal: AbortSignal = shutdownController.signal): void => {
    if (shuttingDown || signal.aborted) throw new Error('tor_host_stopped');
  };

  const stopResourceMonitorIfIdle = () => {
    if (!resourceTimer || [...children.values()].some((runtime) => !runtime.exited)) return;
    clearInterval(resourceTimer);
    resourceTimer = null;
  };

  const sweepResidue = async (): Promise<TorRuntimeResidueSweepResult> => {
    residueSweepPromise ||= sweepFreeTorRuntimeResidue({ userDataPath: userDataRoot, currentBootId: bootId })
      .finally(() => { residueSweepPromise = null; });
    return await residueSweepPromise;
  };

  const validateBundle = async () => {
    await Promise.all([
      assertRegularFile(torExePath, bundleRoot, 'tor_executable_missing'),
      assertRegularFile(geoipFile, bundleRoot, 'tor_geoip_missing'),
      assertRegularFile(geoip6File, bundleRoot, 'tor_geoip6_missing'),
    ]);
  };

  const getGeoipRanges = async () => {
    geoipRangesPromise ||= (async () => {
      await validateBundle();
      const rows = parseTorGeoIpFile(await readFile(geoipFile, 'utf8'));
      if (!rows.length) throw new Error('tor_geoip_invalid');
      return rows;
    })();
    return await geoipRangesPromise;
  };

  const acquireBoot = async (signal: AbortSignal): Promise<void> => {
    assertRunning(signal);
    if (activeBoots < FREE_TOR_ROUTE_LIMITS.maxConcurrentBoots) {
      activeBoots += 1;
      return;
    }
    if (bootQueue.length >= FREE_TOR_ROUTE_LIMITS.maxProfiles) throw new Error('tor_boot_queue_full');
    await abortable(new Promise<void>((resolve, reject) => bootQueue.push({ resolve, reject })), signal);
    assertRunning(signal);
  };

  const releaseBoot = () => {
    activeBoots = Math.max(0, activeBoots - 1);
    const next = bootQueue.shift();
    if (next && !shuttingDown) {
      activeBoots += 1;
      next.resolve();
    } else if (next) next.reject(new Error('tor_host_stopped'));
  };

  const loadCookie = async (runtime: RuntimeChild, signal: AbortSignal): Promise<Buffer> => {
    const deadline = now() + bootstrapTimeoutMs;
    while (!runtime.exited && now() < deadline) {
      assertRunning(signal);
      const cookie = await readFile(runtime.cookiePath).catch(() => null);
      if (cookie?.length === 32) return cookie;
      await delay(100, signal);
    }
    throw new Error(runtime.exited ? 'tor_process_exited_before_cookie' : 'tor_control_cookie_timeout');
  };

  const controlRuntime = async (runtime: RuntimeChild, command: string, signal = shutdownController.signal): Promise<TorControlReply> => {
    if (runtime.exited) throw new Error('tor_process_not_running');
    return await abortable(dependencies.control({
      controlPort: runtime.controlPort,
      cookie: await loadCookie(runtime, signal),
      command,
      timeoutMs: networkTimeoutMs,
      signal,
    }), signal);
  };

  const waitBootstrap = async (runtime: RuntimeChild, signal: AbortSignal): Promise<void> => {
    const deadline = now() + bootstrapTimeoutMs;
    while (!runtime.exited && now() < deadline) {
      assertRunning(signal);
      const reply = await controlRuntime(runtime, 'GETINFO status/bootstrap-phase', signal).catch(() => null);
      if (reply && bootstrapProgress(reply) === 100) return;
      await delay(250, signal);
    }
    throw new Error(runtime.exited ? 'tor_process_exited_during_bootstrap' : 'tor_bootstrap_timeout');
  };

  const recordUnexpectedExit = (profileId: string) => {
    const timestamp = now();
    const recent = (restartHistory.get(profileId) || []).filter((value) => timestamp - value <= FREE_TOR_ROUTE_LIMITS.restartWindowMs);
    recent.push(timestamp);
    restartHistory.set(profileId, recent);
  };

  const assertRestartAllowed = (profileId: string) => {
    const timestamp = now();
    const recent = (restartHistory.get(profileId) || []).filter((value) => timestamp - value <= FREE_TOR_ROUTE_LIMITS.restartWindowMs);
    restartHistory.set(profileId, recent);
    if (!recent.length) return;
    if (recent.length > FREE_TOR_ROUTE_LIMITS.restartLimit) throw new Error('tor_restart_budget_exhausted');
    const delayMs = Math.min(
      FREE_TOR_ROUTE_LIMITS.restartMaxDelayMs,
      FREE_TOR_ROUTE_LIMITS.restartBaseDelayMs * (2 ** Math.max(0, recent.length - 1)),
    );
    if (timestamp - recent.at(-1)! < delayMs) throw new Error('tor_profile_backoff');
  };

  const stopRuntime = async (runtime: RuntimeChild, force = false): Promise<void> => {
    if (force && !runtime.exited) {
      runtime.expectedExit = true;
      await Promise.race([
        Promise.resolve(options.treeKill(runtime.child)).catch(() => undefined),
        delay(500),
      ]);
      await Promise.race([runtime.exitPromise, delay(1_000)]);
    }
    runtime.stopPromise ||= (async () => {
      runtime.expectedExit = true;
      if (!runtime.exited) {
        await controlRuntime(runtime, 'SIGNAL SHUTDOWN').catch(() => undefined);
        await Promise.race([runtime.exitPromise, delay(2_000)]);
      }
      if (!runtime.exited) {
        await options.treeKill(runtime.child);
        await Promise.race([runtime.exitPromise, delay(2_000)]);
      }
      if (!runtime.exited) throw new Error('tor_process_reap_timeout');
      children.delete(runtime.runtimeId);
      if (profileRuntimes.get(runtime.profileId) === runtime) profileRuntimes.delete(runtime.profileId);
      if (discovery === runtime) discovery = null;
      runtime.unexpectedExitListeners.clear();
      await safeRemoveRuntimeDirectory(runtimeRoot, runtime.dataDirectory);
      stopResourceMonitorIfIdle();
    })();
    await runtime.stopPromise;
  };

  const resourceSweep = async (): Promise<void> => {
    const snapshot = [...children.values()].filter((runtime) => !runtime.exited);
    let fabricRss = 0;
    let fabricData = 0;
    for (const runtime of snapshot) {
      const [rssBytes, dataBytes] = await Promise.all([
        Promise.resolve(options.getProcessRssBytes(runtime.pid)).catch(() => FREE_TOR_ROUTE_LIMITS.perProcessRssBytes + 1),
        boundedDirectoryBytes(runtime.dataDirectory, FREE_TOR_ROUTE_LIMITS.perProfileDataBytes)
          .catch(() => FREE_TOR_ROUTE_LIMITS.perProfileDataBytes + 1),
      ]);
      if (!Number.isFinite(rssBytes) || rssBytes < 0 || rssBytes > FREE_TOR_ROUTE_LIMITS.perProcessRssBytes
        || dataBytes > FREE_TOR_ROUTE_LIMITS.perProfileDataBytes) {
        await stopRuntime(runtime);
        continue;
      }
      fabricRss += rssBytes;
      fabricData += dataBytes;
    }
    if (fabricRss > FREE_TOR_ROUTE_LIMITS.fabricRssBytes || fabricData > FREE_TOR_ROUTE_LIMITS.fabricMutableDataBytes) {
      await Promise.allSettled([...children.values()].map((runtime) => stopRuntime(runtime)));
    }
  };

  const ensureResourceMonitor = () => {
    if (resourceTimer) return;
    resourceTimer = setInterval(() => { void resourceSweep(); }, resourcePollMs);
    resourceTimer.unref?.();
  };

  const startRuntime = async (input: {
    profileId: string;
    kind: 'profile' | 'discovery';
    target: TorRouteTarget;
  }, signal: AbortSignal): Promise<RuntimeChild> => {
    await acquireBoot(signal);
    let runtime: RuntimeChild | null = null;
    let createdDirectory: string | null = null;
    let spawnedChild: TorHostChild | null = null;
    try {
      assertRunning(signal);
      await validateBundle();
      assertRunning(signal);
      const residue = await sweepResidue();
      assertRunning(signal);
      if (residue.retainedBytes > FREE_TOR_ROUTE_LIMITS.fabricMutableDataBytes) throw new Error('tor_runtime_storage_limit');
      if ([...children.values()].filter((child) => !child.exited).length >= FREE_TOR_ROUTE_LIMITS.maxChildProcesses) {
        throw new Error('tor_child_process_limit');
      }
      if (input.kind === 'profile' && profileRuntimes.size >= FREE_TOR_ROUTE_LIMITS.maxProfiles) throw new Error('tor_profile_limit_reached');
      assertRestartAllowed(input.profileId);
      const runtimeId = randomUUID();
      const stableProfile = createHash('sha256').update(input.profileId).digest('hex').slice(0, 24);
      const dataDirectory = path.join(runtimeRoot, input.kind === 'discovery' ? 'discovery' : 'profiles', stableProfile, runtimeId);
      await mkdir(dataDirectory, { recursive: true });
      createdDirectory = dataDirectory;
      await writeFile(path.join(dataDirectory, TOR_OWNER_FILE), JSON.stringify({
        schemaVersion: 1,
        bootId,
        pid: process.pid,
        processToken,
        createdAtMs: now(),
      } satisfies TorRuntimeOwnerV1), { encoding: 'utf8', flag: 'wx' });
      const reservation = await reserveLoopbackPorts();
      let child: TorHostChild;
      const configPath = path.join(dataDirectory, 'torrc');
      try {
        const config = buildTorClientConfig({
          profileId: input.profileId,
          dataDirectory,
          socksPort: reservation.socksPort,
          controlPort: reservation.controlPort,
          parentPid: process.pid,
          geoipFile,
          geoip6File,
          countryCode: input.target.countryCode,
          ...(input.target.relayFingerprint ? { relayFingerprint: input.target.relayFingerprint } : {}),
        });
        await writeFile(configPath, config, { encoding: 'utf8', flag: 'wx' });
        const spawn = torSpawnOptions({ torExePath, configPath });
        await reservation.release();
                                                                            
                                                                             
                                                                    
        assertRunning(signal);
        child = dependencies.spawnTor(spawn);
        spawnedChild = child;
      } catch (error) {
        await reservation.release().catch(() => undefined);
        throw error;
      }
      const pid = Number(child.pid);
      if (!Number.isSafeInteger(pid) || pid < 1) throw new Error('tor_spawn_pid_invalid');
      let resolveExit: () => void = () => {};
      const exitPromise = new Promise<void>((resolve) => { resolveExit = resolve; });
      runtime = {
        child,
        pid,
        runtimeId,
        profileId: input.profileId,
        kind: input.kind,
        dataDirectory,
        configPath,
        cookiePath: path.join(dataDirectory, 'control_auth_cookie'),
        socksPort: reservation.socksPort,
        controlPort: reservation.controlPort,
        stderrTail: Buffer.alloc(0),
        expectedExit: false,
        exited: false,
        exitPromise,
        resolveExit,
        unexpectedExitListeners: new Set(),
      };
      const owned = runtime;
      const exited = () => {
        if (owned.exited) return;
        owned.exited = true;
        owned.resolveExit();
        if (!owned.expectedExit) {
          recordUnexpectedExit(owned.profileId);
          owned.unexpectedExitReason = 'tor_process_exited_unexpected';
          for (const listener of [...owned.unexpectedExitListeners]) {
            try { listener(owned.unexpectedExitReason); } catch {}
          }
          owned.unexpectedExitListeners.clear();
                                                                              
                                                                              
                                                                            
                                                                   
          void stopRuntime(owned).catch(() => undefined);
        }
        stopResourceMonitorIfIdle();
      };
      child.once('exit', exited);
      child.once('error', exited);
      child.stdout.on('data', () => undefined);
      child.stderr.on('data', (chunk: Buffer | string) => {
        const next = Buffer.concat([owned.stderrTail, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
        owned.stderrTail = next.subarray(Math.max(0, next.length - STDERR_TAIL_LIMIT_BYTES));
      });
      children.set(runtimeId, runtime);
      if (input.kind === 'profile') profileRuntimes.set(input.profileId, runtime);
      ensureResourceMonitor();
      await waitBootstrap(runtime, signal);
      await resourceSweep();
      assertRunning(signal);
      if (runtime.exited) throw new Error('tor_process_resource_limit');
      return runtime;
    } catch (error) {
      if (runtime) await stopRuntime(runtime).catch(() => undefined);
      else {
        if (spawnedChild) await Promise.resolve(options.treeKill(spawnedChild)).catch(() => undefined);
        if (createdDirectory) await safeRemoveRuntimeDirectory(runtimeRoot, createdDirectory).catch(() => undefined);
      }
      throw error;
    } finally {
      releaseBoot();
    }
  };

  const scheduleDiscoveryIdleStop = () => {
    if (shuttingDown) return;
    if (discoveryIdleTimer) clearTimeout(discoveryIdleTimer);
    discoveryIdleTimer = setTimeout(() => {
      const owned = discovery;
      if (owned) void stopRuntime(owned);
    }, DISCOVERY_IDLE_MS);
    discoveryIdleTimer.unref?.();
  };

  const ensureDiscovery = async (signal: AbortSignal): Promise<RuntimeChild> => {
    assertRunning(signal);
    if (discovery && !discovery.exited) {
      scheduleDiscoveryIdleStop();
      return discovery;
    }
    if (discovery?.exited) await stopRuntime(discovery);
    discoveryPromise ||= startRuntime({
      profileId: 'tor-discovery',
      kind: 'discovery',
      target: { kind: 'country', countryCode: 'US' },
    }, signal).then((runtime) => {
      assertRunning(signal);
      discovery = runtime;
      scheduleDiscoveryIdleStop();
      return runtime;
    }).finally(() => { discoveryPromise = null; });
    return await discoveryPromise;
  };

  const waitForCircuit = async (runtime: RuntimeChild, signal: AbortSignal, expectedFingerprint?: string): Promise<string> => {
    const deadline = now() + networkTimeoutMs;
    while (now() < deadline && !runtime.exited) {
      assertRunning(signal);
      const reply = await controlRuntime(runtime, 'GETINFO circuit-status', signal);
      const exits = circuitExitFingerprints(reply);
      if (expectedFingerprint) {
        if (exits.includes(expectedFingerprint)) return expectedFingerprint;
      } else if (exits.length) return exits.at(-1)!;
      await delay(200, signal);
    }
    throw new Error('tor_control_exit_witness_missing');
  };

  const routedProof = async (input: {
    runtime: RuntimeChild;
    target: TorRouteTarget;
    direct: TorIpObservation;
  }, signal: AbortSignal): Promise<TorRouteProofInput> => {
    const username = randomBytes(18).toString('base64url');
    const password = randomBytes(24).toString('base64url');
    const torCheck = parseTorCheck(await abortable(dependencies.routedJson({
      socksPort: input.runtime.socksPort,
      username,
      password,
      hostname: 'check.torproject.org',
      pathname: '/api/ip',
      timeoutMs: networkTimeoutMs,
      signal,
    }), signal), now());
    const cityWitness = parseCityWitness(await abortable(dependencies.routedJson({
      socksPort: input.runtime.socksPort,
      username,
      password,
      hostname: 'ipwho.is',
      pathname: `/${encodeURIComponent(torCheck.publicIp)}`,
      timeoutMs: networkTimeoutMs,
      signal,
    }), signal), now());
    if (!torCheck.isTor || torCheck.publicIp !== cityWitness.publicIp) throw new Error('tor_routed_observations_mismatch');
    const expectedFingerprint = input.target.relayFingerprint
      ? normalizedFingerprint(input.target.relayFingerprint)
      : undefined;
    const relayFingerprint = await waitForCircuit(input.runtime, signal, expectedFingerprint);
    const localCountry = lookupCountry(await getGeoipRanges(), torCheck.publicIp);
    if (!localCountry || localCountry !== cityWitness.countryCode) throw new Error('tor_control_country_witness_mismatch');
    const bootstrap = bootstrapProgress(await controlRuntime(input.runtime, 'GETINFO status/bootstrap-phase', signal));
    const control: TorControlObservation = {
      bootstrapProgress: bootstrap,
      exitIp: torCheck.publicIp,
      countryCode: localCountry,
      relayFingerprint,
      observedAt: now(),
    };
    return {
      target: input.target,
      direct: input.direct,
      torCheck,
      control,
      ...(input.target.kind === 'city' ? { cityWitness } : {}),
      now: now(),
    };
  };

  return {
    async listCandidateRelays(callerSignal) {
      const signal = operationSignal(callerSignal);
      assertRunning(signal);
      const runtime = await ensureDiscovery(signal);
      const reply = await controlRuntime(runtime, 'GETINFO ns/all', signal);
      const candidates = parseTorNetworkStatus({
        value: reply.data || reply.lines.join('\n'),
        geoipRanges: await getGeoipRanges(),
        observedAt: now(),
      });
      scheduleDiscoveryIdleStop();
      return selectDiscoveryCandidates(candidates);
    },
    async proveCandidate(candidate, callerSignal) {
      const signal = operationSignal(callerSignal);
      assertRunning(signal);
      const runtime = await ensureDiscovery(signal);
      const fingerprint = normalizedFingerprint(candidate.fingerprint);
      const countryCode = normalizedCountry(candidate.countryCode);
      await controlRuntime(runtime, `SETCONF ExitNodes=$${fingerprint} StrictNodes=1`, signal);
      await controlRuntime(runtime, 'SIGNAL NEWNYM', signal);
      const direct = parseIpObservation(await abortable(dependencies.directJson({
        hostname: 'ipwho.is',
        pathname: '/',
        timeoutMs: networkTimeoutMs,
        signal,
      }), signal), now());
      const seedTarget: TorRouteTarget = { kind: 'city', countryCode, city: candidate.city || 'pending', relayFingerprint: fingerprint };
      const preliminary = await routedProof({ runtime, target: seedTarget, direct }, signal);
      const witness = preliminary.cityWitness;
                                                                                    
      if (!witness || witness.countryCode !== countryCode) {
        throw new Error('tor_candidate_witness_mismatch');
      }
      scheduleDiscoveryIdleStop();
      return {
        ...preliminary,
        target: { kind: 'city', countryCode, city: witness.city, relayFingerprint: fingerprint },
        now: now(),
      };
    },
    async startProfile(input, callerSignal) {
      const signal = operationSignal(callerSignal);
      assertRunning(signal);
      const profileId = normalizedProfileId(input.profileId);
      if (startingProfiles.has(profileId)) throw new Error('tor_profile_start_in_progress');
      const prior = profileRuntimes.get(profileId);
      if (prior?.exited) await stopRuntime(prior);
      else if (prior) throw new Error('tor_profile_already_running');
      startingProfiles.add(profileId);
      let runtime: RuntimeChild;
      try {
        runtime = await startRuntime({ profileId, kind: 'profile', target: input.target }, signal);
      } finally {
        startingProfiles.delete(profileId);
      }
      let stopped = false;
      return {
        pid: runtime.pid,
        runtimeId: runtime.runtimeId,
        dataDirectory: runtime.dataDirectory,
        socksPort: runtime.socksPort,
        controlPort: runtime.controlPort,
        onUnexpectedExit(listener) {
          if (runtime.unexpectedExitReason) {
            listener(runtime.unexpectedExitReason);
            return () => undefined;
          }
          runtime.unexpectedExitListeners.add(listener);
          return () => runtime.unexpectedExitListeners.delete(listener);
        },
        async stop() {
          if (stopped) return;
          stopped = true;
          await stopRuntime(runtime);
        },
      };
    },
    async probeDirect(input, callerSignal) {
      const signal = operationSignal(callerSignal);
      assertRunning(signal);
      normalizedProfileId(input.profileId);
      return parseIpObservation(await abortable(dependencies.directJson({
        hostname: 'ipwho.is',
        pathname: '/',
        timeoutMs: networkTimeoutMs,
        signal,
      }), signal), now());
    },
    async probeProfile(input, callerSignal) {
      const signal = operationSignal(callerSignal);
      assertRunning(signal);
      const profileId = normalizedProfileId(input.profileId);
      const runtime = profileRuntimes.get(profileId);
      if (!runtime || runtime.runtimeId !== input.handle.runtimeId || runtime.pid !== input.handle.pid
        || runtime.socksPort !== input.handle.socksPort || runtime.controlPort !== input.handle.controlPort) {
        throw new Error('tor_profile_handle_not_owned');
      }
      return await routedProof({ runtime, target: input.target, direct: input.direct }, signal);
    },
    async shutdown() {
      if (shutdownPromise) return await shutdownPromise;
      shuttingDown = true;
      shutdownController.abort(new Error('tor_host_stopped'));
      if (discoveryIdleTimer) clearTimeout(discoveryIdleTimer);
      discoveryIdleTimer = null;
      if (resourceTimer) clearInterval(resourceTimer);
      resourceTimer = null;
      for (const queued of bootQueue.splice(0)) queued.reject(new Error('tor_host_stopped'));
      shutdownPromise = (async () => {
        const stops = Promise.allSettled([...children.values()].map((runtime) => stopRuntime(runtime, true)));
        let timer: ReturnType<typeof setTimeout> | undefined;
        const deadline = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('tor_host_shutdown_timeout')), FREE_TOR_ROUTE_LIMITS.shutdownDeadlineMs);
        });
        try {
          await Promise.race([stops, deadline]);
        } finally {
          if (timer) clearTimeout(timer);
        }
        if ([...children.values()].some((runtime) => !runtime.exited)) throw new Error('tor_host_shutdown_timeout');
        discovery = null;
        profileRuntimes.clear();
        activeBoots = 0;
      })();
      await shutdownPromise;
    },
    getPublicState() {
      return {
        profiles: [...profileRuntimes.values()].filter((runtime) => !runtime.exited).length,
        discovery: Boolean(discovery && !discovery.exited),
        children: [...children.values()].filter((runtime) => !runtime.exited).length,
        boots: activeBoots,
        queuedBoots: bootQueue.length,
      };
    },
  };
}
