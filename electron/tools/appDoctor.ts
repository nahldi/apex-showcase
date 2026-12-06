import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  APP_ERROR_MAX_ENTRIES,
  readAppErrors,
  type AppErrorEntry,
} from '../errorLog.js';
import {
  isDegradedWrite,
  isSuspiciousShrink,
  listStoreBackups,
} from '../storeBackup.js';
import {
  redactConnector,
  type ConnectorConfig,
  type ConnectorSummary,
} from '../connectorRegistry.js';
import {
  RECALL_SHARD_MAX_BYTES,
  RECALL_SHARDS_TOTAL_MAX_BYTES,
  RECALL_SHARD_TTL_MS,
} from '../recallShard.js';
import {
  LEASE_TTL_MS,
  MAX_DELIVERY_ATTEMPTS,
  type WakeStoreState,
} from '../subagentWake.js';
import { TOOL_CAPABILITY, VERIFIER_TIMEOUT_MS } from '../actionApproval.js';

const SERIALIZED_REPORT_MAX_CHARS = 60_000;
const FINDINGS_PER_LANE_CAP = 25;
const FINDINGS_TOTAL_CAP = 120;
const DETAIL_MAX_CHARS = 600;
const EVIDENCE_ENTRY_CAP = 5;
const EVIDENCE_MAX_CHARS = 200;
const FACTS_PER_LANE_CAP = 40;
const LOG_TAIL_DEFAULT = 200;
const LOG_TAIL_MAX = 1_000;
const RAW_LOG_READ_MAX_BYTES = 128 * 1_024;
const DIRECTORY_SCAN_MAX_ENTRIES = 500;
const LANE_DEADLINE_MS = 1_500;
const SWEEP_DEADLINE_MS = 8_000;
const CHILD_PROCESS_SPAWN_CAP = 0;
const PROVIDER_CALL_CAP = 0;
const CAPABILITY_GAP_LIST_CAP = 20;
const TITLE_MAX_CHARS = 120;
const FACT_STRING_MAX_CHARS = 12_000;
const BOUNDED_JSON_MAX_BYTES = 2 * 1_024 * 1_024;
const AUTH_STALE_MS = 30 * 24 * 60 * 60 * 1_000;
const BACKUP_STALE_MS = 7 * 24 * 60 * 60 * 1_000;

export type DoctorSeverity = 'ok' | 'info' | 'warn' | 'error' | 'critical';
export type DoctorLane =
  | 'identity'
  | 'logs'
  | 'stores'
  | 'processes'
  | 'connectors'
  | 'subagents'
  | 'workspace'
  | 'verifier';

const DEFAULT_LANES = [
  'identity',
  'logs',
  'stores',
  'processes',
  'connectors',
  'subagents',
  'workspace',
  'verifier',
] as const;

const SEVERITY_RANK: Record<DoctorSeverity, number> = {
  ok: 0,
  info: 1,
  warn: 2,
  error: 3,
  critical: 4,
};

export interface DoctorFinding {
  id: string;
  lane: DoctorLane;
  severity: DoctorSeverity;
  title: string;
  detail: string;
  evidence?: string[];
  remedy?: string | null;
  firstSeen?: number;
}

export interface DoctorLaneReport {
  lane: DoctorLane;
  ran: boolean;
  skipped?: string;
  ms: number;
  findings: DoctorFinding[];
  facts?: Record<string, string | number | boolean | null>;
}

export interface DoctorReport {
  ok: boolean;
  generatedAt: number;
  appVersion: string;
  channel: 'prod' | 'dev';
  packaged: boolean;
  platform: string;
  worstSeverity: DoctorSeverity;
  counts: Record<DoctorSeverity, number>;
  lanes: DoctorLaneReport[];
  truncated: string[];
  durationMs: number;
}

export interface DoctorChildRegistryEntry {
  pid: number;
  startedAt: number;
  kind: string;
}

export interface DoctorProcessMetric {
  pid: number;
  creationTime?: number;
  name?: string;
  serviceName?: string;
  memory?: { workingSetSize?: number; peakWorkingSetSize?: number };
  integrityLevel?: string;
  sandboxed?: boolean;
}

export interface DoctorSubagentJob {
  id: string;
  title?: string;
  status: string;
  startedAt: number;
  endedAt?: number;
  lastProgressAt?: number;
  partialPath?: string;
  caps?: { maxRuntimeMs?: number; maxToolCalls?: number; tokenBudget?: number };
}

export interface DoctorConnectorRow {
  config: ConnectorConfig;
  running: boolean;
  ready: boolean;
  tools: number;
}

export interface DoctorWorkspaceInspection {
  ok: boolean;
  exists: boolean;
  workspace: string;
  apexDir: string;
  manifestPath: string;
  error?: string;
}

type ActionVerifierProvider = 'claude' | 'openai' | 'xai' | 'moonshot';

export interface AppDoctorCtx {
  userDataDir: string;
  appVersion: string;
  channel: 'prod' | 'dev';
  packaged: boolean;
  platform?: string;
  channelVersion?: string;
  installDir?: string;
  appStartedAt?: number;
  updateManifestSource?: string | null;
  allowedUpdateHosts?: readonly string[];
  stagedUpdate?: { stagedPath?: string; version?: string } | null;
  detectHalfAppliedInstall: () => { halfApplied: boolean; asarVersion: string; resourceVersion: string };
  readChildRegistry: () => DoctorChildRegistryEntry[];
  windowsLiveChildStartTimes: (list: DoctorChildRegistryEntry[], timeoutMs?: number) => Map<number, number>;
  appMetrics: () => DoctorProcessMetric[];
  processMemory?: () => Record<string, number | boolean>;
  connectorList: () => DoctorConnectorRow[];
  subagentJobs: () => DoctorSubagentJob[];
  physicallyActiveWorkerIds: () => string[];
  wakeSnapshot: () => WakeStoreState;
  readSessionWorkspaceDir: (sessionId?: string) => string;
  inspectWorkspaceApexStorage: (workspace: string, createApex: false) => DoctorWorkspaceInspection;
  availableActionVerifierProviders: () => ActionVerifierProvider[];
  actionVerifierActorProvider: (sessionId?: string) => ActionVerifierProvider | null;
  registeredToolDefs: ReadonlyArray<{ name?: unknown; input_schema?: unknown }>;
  redactToolPreview: (text: string) => string;
  redactUrl: (url: string) => string;
  now?: () => number;
}

interface DoctorInput {
  lanes?: unknown;
  severity_min?: unknown;
  tail?: unknown;
  include_facts?: unknown;
  session_id?: unknown;
  deep?: unknown;
}

interface SweepState {
  errors: AppErrorEntry[];
}

export const SECRET_FILE_PATTERNS = [
  /\.bin$/i,
  /\.cred$/i,
  /^tokens\.bin$/i,
  /-oauth\.bin$/i,
  /-accounts\.bin$/i,
  /^portal-auth\.bin$/i,
  /^mcp-oauth-tokens\.bin$/i,
] as const;

const SECRET_DIRECTORY_NAMES = [
  'Network',
  'Local Storage',
  'Session Storage',
  'Partitions',
  'Cookies',
  'IndexedDB',
] as const;

const SECRET_SHAPE_PATTERNS = [
  /sk-[A-Za-z0-9]{16,}/g,
  /xai-[A-Za-z0-9_-]{16,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /Authorization:\s*[A-Za-z][A-Za-z0-9._-]*\s+[^\s"'<>]+/gi,
] as const;

function now(ctx: AppDoctorCtx): number {
  return ctx.now ? ctx.now() : Date.now();
}

function truncate(value: unknown, max: number): string {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, Math.max(0, max - 15))}…[truncated]` : text;
}

export function scrubDoctorSecrets(value: string): string {
  let scrubbed = String(value ?? '');
  for (const pattern of SECRET_SHAPE_PATTERNS) {
    pattern.lastIndex = 0;
    scrubbed = scrubbed.replace(pattern, '[redacted:secret-shape]');
  }
  return scrubbed;
}

function containsDoctorSecret(value: string): boolean {
  for (const pattern of SECRET_SHAPE_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(value)) return true;
  }
  return false;
}

function doctorText(ctx: AppDoctorCtx, value: unknown, max: number): string {
  let text = '';
  try { text = ctx.redactToolPreview(String(value ?? '')); }
  catch { text = String(value ?? ''); }
  return truncate(scrubDoctorSecrets(text), max);
}

function doctorUrl(ctx: AppDoctorCtx, value: unknown): string {
  let redacted = String(value ?? '');
  try { redacted = ctx.redactUrl(redacted); } catch {}
  return doctorText(ctx, redacted, EVIDENCE_MAX_CHARS);
}

function finding(
  ctx: AppDoctorCtx,
  lane: DoctorLane,
  id: string,
  severity: DoctorSeverity,
  title: string,
  detail: string,
  evidence?: unknown[],
  remedy?: string,
  firstSeen?: number,
): DoctorFinding {
  return {
    id: truncate(id, 120),
    lane,
    severity,
    title: doctorText(ctx, title, TITLE_MAX_CHARS),
    detail: doctorText(ctx, detail, DETAIL_MAX_CHARS),
    ...(evidence?.length
      ? { evidence: evidence.slice(0, EVIDENCE_ENTRY_CAP).map((item) => doctorText(ctx, item, EVIDENCE_MAX_CHARS)) }
      : {}),
    ...(remedy ? { remedy: doctorText(ctx, remedy, DETAIL_MAX_CHARS) } : {}),
    ...(typeof firstSeen === 'number' && Number.isFinite(firstSeen) ? { firstSeen } : {}),
  };
}

function boundedDirEntries(dir: string): string[] {
  try {
    return fs.readdirSync(dir).slice(0, DIRECTORY_SCAN_MAX_ENTRIES);
  } catch {
    return [];
  }
}

function isSecretBearingPath(file: string): boolean {
  const base = path.basename(file);
  if (SECRET_FILE_PATTERNS.some((pattern) => pattern.test(base))) return true;
  const parts = path.resolve(file).split(/[\\/]+/);
  return parts.some((part) =>
    SECRET_DIRECTORY_NAMES.some((name) =>
      name === 'Cookies' ? part.toLowerCase().startsWith('cookies') : part.toLowerCase() === name.toLowerCase()));
}

function statSafe(file: string): fs.Stats | null {
  try { return fs.statSync(file); } catch { return null; }
}

function ageDays(at: number, ctx: AppDoctorCtx): number {
  return Math.max(0, Math.round(((now(ctx) - at) / 86_400_000) * 10) / 10);
}

function statSecretCredentialFiles(ctx: AppDoctorCtx): Array<{
  path: string;
  exists: true;
  bytes: number;
  mtimeMs: number;
  ageDays: number;
  encrypted: true;
}> {
  const rows: Array<{
    path: string;
    exists: true;
    bytes: number;
    mtimeMs: number;
    ageDays: number;
    encrypted: true;
  }> = [];
  for (const name of boundedDirEntries(ctx.userDataDir)) {
    if (!SECRET_FILE_PATTERNS.some((pattern) => pattern.test(name))) continue;
    const file = path.join(ctx.userDataDir, name);
    try {
      const stat = fs.statSync(file); // SECRET_STAT_ONLY
      if (!stat.isFile()) continue;
      rows.push({
        path: doctorText(ctx, name, EVIDENCE_MAX_CHARS),
        exists: true,
        bytes: stat.size,
        mtimeMs: stat.mtimeMs,
        ageDays: ageDays(stat.mtimeMs, ctx),
        encrypted: true,
      });
    } catch {}
  }
  return rows;
}

function readBoundedText(file: string, maxBytes: number): { text: string; truncated: boolean; bytes: number; error?: string } {
  if (isSecretBearingPath(file)) return { text: '', truncated: false, bytes: 0, error: 'secret-bearing path is stat-only' };
  let fd: number | null = null;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return { text: '', truncated: false, bytes: 0, error: 'not a regular file' };
    const bytes = Math.min(Math.max(0, stat.size), maxBytes);
    const buffer = Buffer.alloc(bytes);
    fd = fs.openSync(file, 'r');
    const read = bytes ? fs.readSync(fd, buffer, 0, bytes, 0) : 0;
    return { text: buffer.subarray(0, read).toString('utf8'), truncated: stat.size > maxBytes, bytes: stat.size };
  } catch (error) {
    return { text: '', truncated: false, bytes: 0, error: error instanceof Error ? error.message : String(error) };
  } finally {
    if (fd != null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function readBoundedJson<T>(file: string, maxBytes = BOUNDED_JSON_MAX_BYTES): { value?: T; bytes: number; error?: string; truncated: boolean } {
  const raw = readBoundedText(file, maxBytes);
  if (raw.error) return { bytes: raw.bytes, error: raw.error, truncated: raw.truncated };
  if (raw.truncated) return { bytes: raw.bytes, error: `file exceeds bounded parse cap (${maxBytes} bytes)`, truncated: true };
  try {
    return { value: JSON.parse(raw.text) as T, bytes: raw.bytes, truncated: false };
  } catch (error) {
    return { bytes: raw.bytes, error: error instanceof Error ? error.message : String(error), truncated: false };
  }
}

function readPositionedTail(file: string, entryLimit: number): { lines: string[]; bytes: number; positionedAt: number; truncated: boolean; error?: string } {
  let fd: number | null = null;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return { lines: [], bytes: 0, positionedAt: 0, truncated: false, error: 'not a regular file' };
    const bytes = Math.min(stat.size, RAW_LOG_READ_MAX_BYTES);
    const start = Math.max(0, stat.size - bytes);
    const buffer = Buffer.alloc(bytes);
    fd = fs.openSync(file, 'r');
    const read = bytes ? fs.readSync(fd, buffer, 0, bytes, start) : 0;
    const raw = buffer.subarray(0, read).toString('utf8');
    let lines = raw.split(/\r?\n/);
    if (start > 0) lines = lines.slice(1);
    if (raw && !/\r?\n$/.test(raw)) lines = lines.slice(0, -1);
    lines = lines.filter((line) => line.trim()).slice(-entryLimit);
    return { lines, bytes: stat.size, positionedAt: start, truncated: start > 0 };
  } catch (error) {
    return { lines: [], bytes: 0, positionedAt: 0, truncated: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    if (fd != null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function boundedFactString(ctx: AppDoctorCtx, value: unknown): string {
  let text: string;
  try { text = typeof value === 'string' ? value : JSON.stringify(value); }
  catch { text = String(value ?? ''); }
  return doctorText(ctx, text, FACT_STRING_MAX_CHARS);
}

function boundedFacts(
  ctx: AppDoctorCtx,
  facts: Record<string, string | number | boolean | null>,
): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(facts).slice(0, FACTS_PER_LANE_CAP)) {
    const safeKey = doctorText(ctx, key, 100);
    out[safeKey] = typeof value === 'string' ? doctorText(ctx, value, FACT_STRING_MAX_CHARS) : value;
  }
  return out;
}

function reportFor(
  ctx: AppDoctorCtx,
  lane: DoctorLane,
  started: number,
  findings: DoctorFinding[],
  facts: Record<string, string | number | boolean | null>,
  ran = true,
  skipped?: string,
): DoctorLaneReport {
  return {
    lane,
    ran,
    ...(skipped ? { skipped: doctorText(ctx, skipped, EVIDENCE_MAX_CHARS) } : {}),
    ms: Math.max(0, now(ctx) - started),
    findings: findings.slice(0, FINDINGS_PER_LANE_CAP),
    ...(Object.keys(facts).length ? { facts: boundedFacts(ctx, facts) } : {}),
  };
}

function parseIsoTimestamp(line: string): number | null {
  const match = line.match(/^\[([^\]]+)]/);
  if (!match) return null;
  const parsed = Date.parse(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

                                                                           
                                            
function parseHeartbeat(line: string): { ts: number; rssMb: number; peakRssMb: number; heapUsedMb: number; externalMb: number; sysFreeMb: number } | null {
  if (!line.includes('HB ')) return null;
  const ts = parseIsoTimestamp(line);
  if (ts == null) return null;
  const rss = /rss=(\d+)MB/.exec(line);
  const peak = /peakRss=(\d+)MB/.exec(line);
  const heap = /heapUsed=(\d+)/.exec(line);
  const ext = /ext=(\d+)MB/.exec(line);
  const sys = /sysFree=(\d+)MB/.exec(line);
  if (!rss || !peak) return null;
  return {
    ts,
    rssMb: parseInt(rss[1], 10),
    peakRssMb: parseInt(peak[1], 10),
    heapUsedMb: heap ? parseInt(heap[1], 10) : 0,
    externalMb: ext ? parseInt(ext[1], 10) : 0,
    sysFreeMb: sys ? parseInt(sys[1], 10) : 0,
  };
}

                                                                         
                             
function parseLoopLag(line: string): { ts: number; maxMs: number; meanMs: number } | null {
  if (!line.includes('LOOP-LAG')) return null;
  const ts = parseIsoTimestamp(line);
  if (ts == null) return null;
  const max = /max=(\d+)ms/.exec(line);
  const mean = /mean=(\d+)ms/.exec(line);
  if (!max) return null;
  return { ts, maxMs: parseInt(max[1], 10), meanMs: mean ? parseInt(mean[1], 10) : 0 };
}

function currentProcessTelemetryLines(lines: string[]): string[] {
  let start = -1;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index].includes('=== boot pid=')) {
      start = index;
      break;
    }
  }
  const current = start >= 0 ? lines.slice(start) : lines;
  let ready = -1;
  for (let index = current.length - 1; index >= 0; index -= 1) {
    if (current[index].includes('PROCESS-READY')) {
      ready = index;
      break;
    }
  }
  return ready >= 0 ? current.slice(ready + 1) : current;
}

function messageCore(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f-]{20,}/g, '<id>')
    .replace(/\b\d{3,}\b/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

async function runIdentityLane(ctx: AppDoctorCtx): Promise<DoctorLaneReport> {
  const started = now(ctx);
  if (!ctx.packaged) {
    return reportFor(ctx, 'identity', started, [], {
      appVersion: ctx.appVersion,
      channelVersion: ctx.channelVersion || '',
      installDir: ctx.installDir || '',
    }, false, 'not packaged');
  }
  const findings: DoctorFinding[] = [];
  const halfApplied = ctx.detectHalfAppliedInstall();
  if (halfApplied.halfApplied) {
    findings.push(finding(
      ctx, 'identity', 'identity.half-applied', 'error',
      'Installed app resources disagree',
      `app.asar reports ${halfApplied.asarVersion}; channel resources report ${halfApplied.resourceVersion}.`,
      [ctx.installDir || 'install directory unavailable'],
      'Re-apply the staged update or roll back from Settings.',
    ));
  }
  const source = String(ctx.updateManifestSource || '').trim();
  let manifestVersion = '';
  if (!source) {
    findings.push(finding(
      ctx, 'identity', 'identity.manifest-missing', 'warn',
      'No update manifest is resolved',
      'The running app has no configured or local update manifest to reconcile against.',
      undefined,
      'Use the app updater Check now flow after confirming the update source.',
    ));
  } else if (/^https?:\/\//i.test(source)) {
    try {
      const parsed = new URL(source);
      const allowed = new Set(ctx.allowedUpdateHosts || []);
      if (!allowed.has(parsed.hostname)) {
        findings.push(finding(
          ctx, 'identity', 'identity.manifest-host-not-allowed', 'error',
          'Update manifest host is not allowlisted',
          `Resolved update host ${parsed.hostname} is outside the pinned host list.`,
          [doctorUrl(ctx, source)],
        ));
      }
    } catch {
      findings.push(finding(ctx, 'identity', 'identity.manifest-missing', 'warn', 'Update manifest URL is invalid', source));
    }
  } else {
    const loaded = readBoundedJson<{ version?: unknown; channel?: unknown }>(source);
    if (loaded.error) {
      findings.push(finding(
        ctx, 'identity', 'identity.manifest-missing', 'warn',
        'Update manifest cannot be read',
        loaded.error,
        [doctorUrl(ctx, source)],
      ));
    } else {
      manifestVersion = String(loaded.value?.version || '');
    }
  }
  if (ctx.stagedUpdate?.stagedPath) {
    findings.push(finding(
      ctx, 'identity', 'identity.staged-awaiting-restart', 'info',
      'A staged update is awaiting restart',
      `Staged version ${ctx.stagedUpdate.version || 'unknown'} is ready at the bounded update staging path.`,
      [ctx.stagedUpdate.stagedPath],
      'Restart from the updater when the operator is ready.',
    ));
  }
  return reportFor(ctx, 'identity', started, findings, {
    appVersion: ctx.appVersion,
    channelVersion: ctx.channelVersion || '',
    manifestVersion,
    manifestSource: source ? doctorUrl(ctx, source) : '',
    installDir: ctx.installDir || '',
    staged: !!ctx.stagedUpdate?.stagedPath,
    halfApplied: halfApplied.halfApplied,
  });
}

async function runLogsLane(
  ctx: AppDoctorCtx,
  tail: number,
  state: SweepState,
  truncated: string[],
): Promise<DoctorLaneReport> {
  const started = now(ctx);
  const findings: DoctorFinding[] = [];
  const errors = readAppErrors(tail, { dir: ctx.userDataDir });
  state.errors = errors;
  const recurring = new Map<string, { count: number; first: number; entry: AppErrorEntry }>();
  for (const entry of errors) {
    const key = `${entry.kind || 'unknown'}|${entry.tool || 'none'}|${messageCore(entry.message)}`;
    const current = recurring.get(key);
    if (current) current.count += 1;
    else recurring.set(key, { count: 1, first: entry.ts, entry });
    if (entry.kind === 'stuck-breaker') {
      findings.push(finding(
        ctx, 'logs', 'logs.stuck-breaker-trip', 'warn',
        'A stuck-breaker tripped',
        entry.message,
        [entry.tool || 'tool not recorded'],
        'Inspect the repeated failure and switch strategy before retrying.',
        entry.ts,
      ));
    }
  }
  for (const row of recurring.values()) {
    if (row.count < 2) continue;
    findings.push(finding(
      ctx, 'logs', 'logs.recurring-tool-error', 'warn',
      'A tool error is recurring',
      `${row.count} matching ${row.entry.kind || 'error'} entries occurred in the bounded tail.`,
      [row.entry.tool || 'tool not recorded', row.entry.message],
      'Fix the repeated root cause rather than retrying the same action.',
      row.first,
    ));
  }

  const lifecycle = readPositionedTail(path.join(ctx.userDataDir, 'lifecycle.log'), tail);
  const crash = readPositionedTail(path.join(ctx.userDataDir, 'crash.log'), tail);
  if (lifecycle.truncated) truncated.push('logs.lifecycle.raw-bytes');
  if (crash.truncated) truncated.push('logs.crash.raw-bytes');
                                                                                                                     
                                                        
  const processBootAt = ctx.appStartedAt || null;
  const bootLines = lifecycle.lines.filter((line) => line.includes('=== boot pid='));
  const markerBootAt = bootLines.length ? parseIsoTimestamp(bootLines[bootLines.length - 1]) : null;
  const bootAt = processBootAt || markerBootAt || null;
  const crashSinceBoot = crash.lines.filter((line) => {
    const ts = parseIsoTimestamp(line);
    return !line.includes('prior-native-crash') && (bootAt != null && ts != null && ts >= bootAt);
  });
  if (crashSinceBoot.length) {
    findings.push(finding(
      ctx, 'logs', 'logs.crash-since-boot', 'error',
      'Crash-class events were recorded since boot',
      `${crashSinceBoot.length} crash-log entr${crashSinceBoot.length === 1 ? 'y was' : 'ies were'} recorded at or after the authoritative boot boundary.`,
      crashSinceBoot.slice(-EVIDENCE_ENTRY_CAP),
      'Use the positioned lifecycle/crash tails in this lane to identify the failing process or exception.',
      parseIsoTimestamp(crashSinceBoot[0]) || undefined,
    ));
  } else if (bootAt == null && crash.lines.length > 0) {
    findings.push(finding(
      ctx, 'logs', 'logs.crash-historical', 'info',
      'Crash-class events exist but boot boundary is unknown',
      `${crash.lines.length} crash-log entries present; no authoritative boot timestamp available so these are treated as historical only.`,
      crash.lines.slice(-EVIDENCE_ENTRY_CAP),
    ));
  }

  const errorStat = statSafe(path.join(ctx.userDataDir, 'error-log.jsonl'));
  if (errors.length >= Math.min(tail, APP_ERROR_MAX_ENTRIES) || (errorStat?.size || 0) >= 800 * 1_024) {
    findings.push(finding(
      ctx, 'logs', 'logs.error-log-near-cap', 'info',
      'The durable error log is near its cap',
      `The bounded read returned ${errors.length} entries and the file is ${errorStat?.size || 0} bytes.`,
    ));
  }

  const crashArtifacts: Array<{ name: string; bytes: number; mtimeMs: number }> = [];
  const reportsDir = path.join(ctx.userDataDir, 'Crashpad', 'reports');
  for (const name of boundedDirEntries(reportsDir)) {
    const stat = statSafe(path.join(reportsDir, name));
    if (!stat?.isFile()) continue;
    crashArtifacts.push({ name: doctorText(ctx, name, 120), bytes: stat.size, mtimeMs: stat.mtimeMs });
  }

  return reportFor(ctx, 'logs', started, findings, {
    errorEntries: errors.length,
    errorLogBytes: errorStat?.size || 0,
    lifecycleBytes: lifecycle.bytes,
    lifecyclePositionedAt: lifecycle.positionedAt,
    lifecycleTail: boundedFactString(ctx, lifecycle.lines),
    crashBytes: crash.bytes,
    crashPositionedAt: crash.positionedAt,
    crashTail: boundedFactString(ctx, crash.lines),
    crashArtifacts: boundedFactString(ctx, crashArtifacts.slice(-25)),
    crashArtifactCount: crashArtifacts.length,
    bootAt: bootAt || 0,
  });
}

async function runStoresLane(ctx: AppDoctorCtx, truncated: string[]): Promise<DoctorLaneReport> {
  const started = now(ctx);
  const findings: DoctorFinding[] = [];
  const rootStats: Array<{ path: string; bytes: number; mtimeMs: number; directory: boolean }> = [];
  const rootEntries = boundedDirEntries(ctx.userDataDir);
  if (rootEntries.length >= DIRECTORY_SCAN_MAX_ENTRIES) truncated.push('stores.userData.entries');
  for (const name of rootEntries) {
    const stat = statSafe(path.join(ctx.userDataDir, name));
    if (!stat) continue;
    rootStats.push({
      path: doctorText(ctx, name, 160),
      bytes: stat.size,
      mtimeMs: stat.mtimeMs,
      directory: stat.isDirectory(),
    });
  }

  const storeFile = path.join(ctx.userDataDir, 'store.json');
  const store = readBoundedJson<{ sessions?: Array<{ id?: unknown }> }>(storeFile);
  const indexIds = new Set<string>();
  if (store.error) {
    findings.push(finding(
      ctx, 'stores', 'stores.parse-error', store.truncated ? 'warn' : 'critical',
      store.truncated ? 'Session index exceeds the shallow parse cap' : 'Session index cannot be parsed',
      store.error,
      [`store.json bytes=${store.bytes}`],
      store.truncated ? 'Run a P2 deep sweep for full parsing.' : 'Restore the newest valid store backup before any write.',
    ));
  } else {
    for (const session of store.value?.sessions || []) {
      if (typeof session?.id === 'string' && session.id) indexIds.add(session.id);
    }
  }

  const sessionsDir = path.join(ctx.userDataDir, 'sessions');
  const sessionEntries = boundedDirEntries(sessionsDir);
  if (sessionEntries.length >= DIRECTORY_SCAN_MAX_ENTRIES) truncated.push('stores.sessions.entries');
  const jsonlIds = new Set<string>();
  for (const name of sessionEntries) {
    if (name.endsWith('.jsonl') && !name.endsWith('.jsonl.wal')) {
      jsonlIds.add(name.slice(0, -'.jsonl'.length));
    }
  }
  for (const id of [...jsonlIds].filter((value) => !indexIds.has(value)).slice(0, FINDINGS_PER_LANE_CAP)) {
    findings.push(finding(
      ctx, 'stores', 'stores.index-orphan', 'warn',
      'A session JSONL has no index row',
      'The per-session message file exists but store.json does not name it.',
      [id],
      'Inspect recent store backups before pruning or restoring anything.',
    ));
  }
  for (const id of [...indexIds].filter((value) => !jsonlIds.has(value)).slice(0, FINDINGS_PER_LANE_CAP)) {
    findings.push(finding(
      ctx, 'stores', 'stores.index-orphan', 'warn',
      'A session index row has no JSONL',
      'store.json names a session whose per-session message file is absent.',
      [id],
      'Check the WAL and recent backups before editing the store.',
    ));
  }
  for (const name of sessionEntries.filter((value) => value.endsWith('.jsonl.wal'))) {
    const mainName = name.slice(0, -'.wal'.length);
    const wal = statSafe(path.join(sessionsDir, name));
    const main = statSafe(path.join(sessionsDir, mainName));
    if (wal && wal.size > 0 && (!main || main.size === 0)) {
      findings.push(finding(
        ctx, 'stores', 'stores.wal-orphan', 'warn',
        'A session WAL has no usable main JSONL',
        'The journal contains durable bytes while its main message file is absent or empty.',
        [name, `walBytes=${wal.size}`, `mainBytes=${main?.size || 0}`],
        'Let the existing SessionMessageStore WAL replay recover it; do not delete the WAL.',
      ));
    }
  }

  const recallDir = path.join(sessionsDir, 'recall');
  let recallBytes = 0;
  let recallCount = 0;
  for (const name of boundedDirEntries(recallDir)) {
    const stat = statSafe(path.join(recallDir, name));
    if (!stat?.isFile()) continue;
    recallCount += 1;
    recallBytes += stat.size;
    if (stat.size > RECALL_SHARD_MAX_BYTES || now(ctx) - stat.mtimeMs > RECALL_SHARD_TTL_MS) {
      findings.push(finding(
        ctx, 'stores', 'stores.cap-overflow', 'warn',
        'A recall shard exceeds its size or age cap',
        `${name} is ${stat.size} bytes and ${ageDays(stat.mtimeMs, ctx)} days old.`,
        [name],
        'Use the existing recall-shard pruning path; do not remove unrelated session files.',
      ));
    }
  }
  if (recallBytes > RECALL_SHARDS_TOTAL_MAX_BYTES) {
    findings.push(finding(
      ctx, 'stores', 'stores.cap-overflow', 'warn',
      'Recall shards exceed the total byte cap',
      `${recallBytes} bytes exceed the ${RECALL_SHARDS_TOTAL_MAX_BYTES}-byte cap.`,
    ));
  }

  const backupDir = path.join(ctx.userDataDir, 'store-backups');
  const backups = listStoreBackups(backupDir);
  const newestBackup = backups.length ? path.join(backupDir, backups[backups.length - 1]) : '';
  const backupStat = newestBackup ? statSafe(newestBackup) : null;
  if (!backupStat || now(ctx) - backupStat.mtimeMs > BACKUP_STALE_MS) {
    findings.push(finding(
      ctx, 'stores', 'stores.backup-stale', 'info',
      'The newest session-index backup is stale or absent',
      backupStat ? `Newest backup age: ${ageDays(backupStat.mtimeMs, ctx)} days.` : 'No store backup was found.',
    ));
  }
  if (backupStat && !store.error) {
    const backup = readBoundedJson<{ sessions?: unknown[] }>(newestBackup);
    const previousCount = Array.isArray(backup.value?.sessions) ? backup.value.sessions.length : 0;
    const currentCount = indexIds.size;
    if (isSuspiciousShrink(previousCount, currentCount, Math.max(0, previousCount - currentCount))
      || isDegradedWrite(previousCount, currentCount, backupStat.size, store.bytes)) {
      findings.push(finding(
        ctx, 'stores', 'stores.index-degraded', 'warn',
        'The current session index is sharply smaller than its backup',
        `Current count/bytes ${currentCount}/${store.bytes}; newest backup ${previousCount}/${backupStat.size}.`,
        undefined,
        'Inspect the backup before the next structural store write.',
      ));
    }
  }

  const credentials = statSecretCredentialFiles(ctx);
  return reportFor(ctx, 'stores', started, findings, {
    userDataEntries: rootStats.length,
    rootStats: boundedFactString(ctx, rootStats),
    secretFilesStatOnly: boundedFactString(ctx, credentials),
    storeBytes: store.bytes,
    indexedSessions: indexIds.size,
    sessionJsonlFiles: jsonlIds.size,
    sessionDirectoryEntries: sessionEntries.length,
    recallFiles: recallCount,
    recallBytes,
    storeBackups: backups.length,
  });
}

async function runProcessesLane(ctx: AppDoctorCtx, tail = 200): Promise<DoctorLaneReport> {
  const started = now(ctx);
  const findings: DoctorFinding[] = [];
  const registry = ctx.readChildRegistry().slice(0, DIRECTORY_SCAN_MAX_ENTRIES);
  const metrics = ctx.appMetrics().slice(0, DIRECTORY_SCAN_MAX_ENTRIES);
  const metricsByPid = new Map(metrics.map((metric) => [metric.pid, metric]));
  const liveStarts = ctx.platform === 'win32'
    ? ctx.windowsLiveChildStartTimes(registry, LANE_DEADLINE_MS - 250)
    : new Map<number, number>();
  const appStartedAt = ctx.appStartedAt || now(ctx);

  for (const child of registry) {
    const metric = metricsByPid.get(child.pid);
    const liveStart = liveStarts.get(child.pid);
    const alive = !!metric || liveStart != null;
    if (!alive) {
      findings.push(finding(
        ctx, 'processes', 'processes.exited-not-reaped', 'info',
        'A child-registry row no longer has a live process',
        `PID ${child.pid} (${child.kind}) is recorded but not live.`,
        [`startedAt=${child.startedAt}`],
      ));
      continue;
    }
    const identityMatches = liveStart == null || Math.abs(liveStart - child.startedAt) <= 120_000;
    if (identityMatches && child.startedAt < appStartedAt - 60_000) {
      findings.push(finding(
        ctx, 'processes', 'processes.orphan-child', 'warn',
        'A registered child predates this app process',
        `PID ${child.pid} (${child.kind}) is still live and its creation time matches the stale registry row.`,
        [`childStartedAt=${child.startedAt}`, `appStartedAt=${appStartedAt}`],
        'Use the existing PID-identity-checked orphan reaper, never a broad process kill.',
        child.startedAt,
      ));
    }
  }

  const devToolsPort = path.join(ctx.userDataDir, 'DevToolsActivePort');
  const devToolsStat = statSafe(devToolsPort);
  if (devToolsStat && now(ctx) - devToolsStat.mtimeMs > 24 * 60 * 60 * 1_000) {
    findings.push(finding(
      ctx, 'processes', 'processes.stale-devtools-port', 'info',
      'A stale DevToolsActivePort marker exists',
      `The marker is ${ageDays(devToolsStat.mtimeMs, ctx)} days old.`,
      ['DevToolsActivePort'],
    ));
  }
  if (ctx.channel === 'prod' && metrics.some((metric) => /Apex Dev/i.test(`${metric.name || ''} ${metric.serviceName || ''}`))) {
    findings.push(finding(
      ctx, 'processes', 'processes.dev-instance-running', 'warn',
      'An Apex Dev process is visible while prod is running',
      'The Electron app metrics include a process named Apex Dev.',
    ));
  }

  const processRows = metrics.map((metric) => ({
    pid: metric.pid,
    creationTime: metric.creationTime || 0,
    name: doctorText(ctx, metric.name || metric.serviceName || '', 120),
    workingSetSize: metric.memory?.workingSetSize || 0,
    peakWorkingSetSize: metric.memory?.peakWorkingSetSize || 0,
    integrityLevel: metric.integrityLevel || '',
    sandboxed: !!metric.sandboxed,
  }));
  const memory = ctx.processMemory ? ctx.processMemory() : {};

                                                                                  
                                                                                  
                             
  const procTail = Math.max(tail, 200);
  const lifecycleForProc = readPositionedTail(path.join(ctx.userDataDir, 'lifecycle.log'), procTail);
  const currentProcessLines = currentProcessTelemetryLines(lifecycleForProc.lines);
  const hbSamples = currentProcessLines.map(parseHeartbeat).filter(Boolean) as Array<ReturnType<typeof parseHeartbeat>>;
  if (hbSamples.length >= 3) {
    const first = hbSamples[0]!;
    const last = hbSamples[hbSamples.length - 1]!;
    const windowMinutes = Math.max(1, Math.round((last.ts - first.ts) / 60000));
    const rssDelta = last.rssMb - first.rssMb;
    if (rssDelta >= 300 && last.sysFreeMb < first.sysFreeMb) {
      findings.push(finding(
        ctx, 'processes', 'processes.memory-growth', 'error',
        'Native memory (RSS) growing while system free memory falls',
        `RSS grew ${rssDelta} MB over ${windowMinutes} min (samples=${hbSamples.length}). heapUsed stayed flat; external/native allocations are the source.`,
        [`rssDelta=${rssDelta}MB`, `window=${windowMinutes}m`, `sysFreeDelta=${first.sysFreeMb - last.sysFreeMb}MB`],
        'Profile native modules / extensions for leaks; restart the app to reclaim.',
        last.ts,
      ));
    } else if (rssDelta >= 300) {
      findings.push(finding(
        ctx, 'processes', 'processes.memory-growth', 'warn',
        'Native memory (RSS) growing steadily',
        `RSS grew ${rssDelta} MB over ${windowMinutes} min (samples=${hbSamples.length}). JS heap remained flat.`,
        [`rssDelta=${rssDelta}MB`, `window=${windowMinutes}m`],
        'Profile native modules / extensions for leaks.',
        last.ts,
      ));
    }
                                               
  } else if (hbSamples.length > 0) {
    findings.push(finding(
      ctx, 'processes', 'processes.memory-insufficient-samples', 'info',
      'Heartbeat samples present but too few for trend analysis',
      `${hbSamples.length} heartbeat samples in the bounded tail; need >=3 for a growth claim.`,
    ));
  }

                                           
  const lagSamples = currentProcessLines.map(parseLoopLag).filter(Boolean) as Array<NonNullable<ReturnType<typeof parseLoopLag>>>;
  if (lagSamples.length > 0) {
    const maxLag = Math.max(...lagSamples.map(s => s.maxMs));
    if (maxLag >= 250) {
      findings.push(finding(
        ctx, 'processes', 'processes.main-thread-stall', maxLag >= 500 ? 'error' : 'warn',
        'Main-thread stall detected',
        `Max observed loop lag ${maxLag} ms across ${lagSamples.length} samples (threshold 250 ms warn / 500 ms error).`,
        lagSamples.slice(-3).map(s => `max=${s.maxMs}ms mean=${s.meanMs}ms`),
        'Investigate heavy sync work, large JSON parse, or blocking IPC on the main thread.',
        lagSamples[lagSamples.length - 1]!.ts,
      ));
    }
  }

  const memFacts = hbSamples.length >= 3 ? {
    rssMb: hbSamples[hbSamples.length-1]!.rssMb,
    peakRssMb: hbSamples[hbSamples.length-1]!.peakRssMb,
    rssDeltaMb: hbSamples[hbSamples.length-1]!.rssMb - hbSamples[0]!.rssMb,
    windowMinutes: Math.max(1, Math.round((hbSamples[hbSamples.length-1]!.ts - hbSamples[0]!.ts) / 60000)),
    heapUsedMb: hbSamples[hbSamples.length-1]!.heapUsedMb,
    externalMb: hbSamples[hbSamples.length-1]!.externalMb,
    sysFreeMb: hbSamples[hbSamples.length-1]!.sysFreeMb,
    sampleCount: hbSamples.length,
  } : {};

  return reportFor(ctx, 'processes', started, findings, {
    registryRows: registry.length,
    appMetrics: processRows.length,
    processes: boundedFactString(ctx, processRows),
    memory: boundedFactString(ctx, memory),
    cpuOmittedOnWin32: ctx.platform === 'win32',
    childProcessSpawnCap: CHILD_PROCESS_SPAWN_CAP,
    hbMemory: boundedFactString(ctx, memFacts),
  });
}

async function runConnectorsLane(ctx: AppDoctorCtx): Promise<DoctorLaneReport> {
  const started = now(ctx);
  const findings: DoctorFinding[] = [];
  const rows = ctx.connectorList().slice(0, DIRECTORY_SCAN_MAX_ENTRIES);
  const summaries: Array<ConnectorSummary & { running: boolean; ready: boolean; tools: number }> = [];
  for (const row of rows) {
    const summary = redactConnector(row.config);
    summaries.push({ ...summary, running: row.running, ready: row.ready, tools: row.tools });
    if (!row.running) {
      findings.push(finding(
        ctx, 'connectors', 'connectors.configured-not-running',
        summary.on_demand ? 'info' : 'warn',
        'A configured connector is not running',
        summary.on_demand
          ? `${summary.server} is intentionally on-demand and dormant.`
          : `${summary.server} is configured for autostart but has no live process.`,
        [summary.server],
      ));
    } else if (!row.ready) {
      findings.push(finding(
        ctx, 'connectors', 'connectors.running-not-ready', 'warn',
        'A connector is running but not ready',
        `${summary.server} has a live transport but has not completed its tool handshake.`,
        [summary.server],
      ));
    } else if (row.tools === 0) {
      findings.push(finding(
        ctx, 'connectors', 'connectors.zero-tools', 'warn',
        'A ready connector exposes zero tools',
        `${summary.server} is ready but its tool catalog is empty.`,
        [summary.server],
      ));
    }
  }

  const oauthStat = statSecretCredentialFiles(ctx).find((row) => row.path === 'mcp-oauth-tokens.bin');
  if (oauthStat && now(ctx) - oauthStat.mtimeMs > AUTH_STALE_MS) {
    findings.push(finding(
      ctx, 'connectors', 'connectors.auth-stale', 'warn',
      'Connector OAuth credential file is old',
      `Credential presence is not validity; mcp-oauth-tokens.bin is ${oauthStat.ageDays} days old.`,
      ['mcp-oauth-tokens.bin'],
      'Re-authenticate only if the connector also reports an auth failure.',
    ));
  }
  return reportFor(ctx, 'connectors', started, findings, {
    configured: rows.length,
    running: rows.filter((row) => row.running).length,
    ready: rows.filter((row) => row.ready).length,
    connectors: boundedFactString(ctx, summaries),
  });
}

async function runSubagentsLane(ctx: AppDoctorCtx, truncated: string[]): Promise<DoctorLaneReport> {
  const started = now(ctx);
  const findings: DoctorFinding[] = [];
  const jobs = ctx.subagentJobs().slice(0, DIRECTORY_SCAN_MAX_ENTRIES);
  const byId = new Map(jobs.map((job) => [job.id, job]));
  const physical = ctx.physicallyActiveWorkerIds().slice(0, DIRECTORY_SCAN_MAX_ENTRIES);
  const current = now(ctx);

  for (const job of jobs) {
    const runtimeCap = Number(job.caps?.maxRuntimeMs || 0);
    if (job.status === 'running' && runtimeCap > 0 && current - job.startedAt > runtimeCap) {
      findings.push(finding(
        ctx, 'subagents', 'subagents.job-past-cap', 'warn',
        'A worker is still running past its configured runtime cap',
        `${job.title || job.id} has run ${current - job.startedAt} ms against a ${runtimeCap} ms cap.`,
        [job.id],
        'Inspect its progress and stop it only if the operator intends to terminate it.',
        job.startedAt,
      ));
    }
  }
  for (const id of physical) {
    const job = byId.get(id);
    if (job && job.status !== 'running') {
      findings.push(finding(
        ctx, 'subagents', 'subagents.physically-active-after-settle', 'error',
        'A settled worker still has a physical stream',
        `${job.title || id} is ${job.status} in the job registry but remains physically active.`,
        [id],
        'Use the worker stop control for this exact job id.',
        job.endedAt,
      ));
    }
  }

  const wake = ctx.wakeSnapshot();
  for (const envelope of (wake.envelopes || []).slice(0, DIRECTORY_SCAN_MAX_ENTRIES)) {
    if (!envelope.orphaned && envelope.attempts >= MAX_DELIVERY_ATTEMPTS) {
      findings.push(finding(
        ctx, 'subagents', 'subagents.dead-letter', 'warn',
        'A completion envelope exhausted delivery attempts',
        `${envelope.eventId} reached ${envelope.attempts} attempts without acknowledgement.`,
        [envelope.jobId],
        'Inspect the parent state; P1 repair can mark exact dead letters orphaned.',
        envelope.createdAt,
      ));
    } else if (envelope.state === 'leased' && !envelope.orphaned
      && (envelope.leaseAt || 0) + LEASE_TTL_MS <= current) {
      findings.push(finding(
        ctx, 'subagents', 'subagents.unacked-envelope', 'info',
        'A completion envelope has an expired lease',
        `${envelope.eventId} remained leased past the ${LEASE_TTL_MS} ms lease TTL.`,
        [envelope.jobId],
        'The existing wake-store lease recovery should return it to queued.',
        envelope.leaseAt,
      ));
    }
  }

  const outputDir = path.join(ctx.userDataDir, 'subagent-output');
  const outputEntries = boundedDirEntries(outputDir);
  if (outputEntries.length >= DIRECTORY_SCAN_MAX_ENTRIES) truncated.push('subagents.output.entries');
  for (const name of outputEntries) {
    if (!/\.(?:partial|spill)\./i.test(name)) continue;
    const owned = jobs.some((job) => name.includes(job.id));
    if (!owned) {
      findings.push(finding(
        ctx, 'subagents', 'subagents.orphan-output', 'info',
        'A partial worker artifact has no owning job',
        `${name} does not match any bounded in-memory job id.`,
        [name],
      ));
    }
  }

  return reportFor(ctx, 'subagents', started, findings, {
    jobs: jobs.length,
    runningJobs: jobs.filter((job) => job.status === 'running').length,
    physicallyActive: physical.length,
    wakeEnvelopes: wake.envelopes?.length || 0,
    wakeRunning: wake.running?.length || 0,
    outputArtifacts: outputEntries.length,
  });
}

async function runWorkspaceLane(
  ctx: AppDoctorCtx,
  sessionId: string,
  truncated: string[],
): Promise<DoctorLaneReport> {
  const started = now(ctx);
  const findings: DoctorFinding[] = [];
  const loaded = readBoundedJson<{ sessions?: Array<{ id?: unknown; isArchived?: unknown }> }>(path.join(ctx.userDataDir, 'store.json'));
  if (loaded.error) {
    return reportFor(ctx, 'workspace', started, [
      finding(ctx, 'workspace', 'workspace.index-unavailable', 'error', 'Workspace bindings cannot be enumerated', loaded.error),
    ], {}, false, 'session index unavailable');
  }
  let ids = (loaded.value?.sessions || [])
    .filter((session) => session?.isArchived !== true)
    .map((session) => typeof session?.id === 'string' ? session.id : '')
    .filter(Boolean);
  if (sessionId) ids = ids.filter((id) => id === sessionId);
  if (ids.length > DIRECTORY_SCAN_MAX_ENTRIES) {
    ids = ids.slice(0, DIRECTORY_SCAN_MAX_ENTRIES);
    truncated.push('workspace.sessions');
  }

  const bindings = new Map<string, string[]>();
  const rows: Array<{ sessionId: string; workspace: string; apex: boolean; inspectionOk: boolean }> = [];
  for (const id of ids) {
    const workspace = ctx.readSessionWorkspaceDir(id);
    if (!workspace || !statSafe(workspace)?.isDirectory()) {
      findings.push(finding(
        ctx, 'workspace', 'workspace.missing-dir', 'error',
        'A session workspace is missing',
        `Session ${id} resolves to no existing directory.`,
        [id, workspace || '(empty binding)'],
        'Set the session workspace to an existing project directory.',
      ));
      continue;
    }
    const normalized = path.resolve(workspace).toLowerCase();
    const current = bindings.get(normalized) || [];
    current.push(id);
    bindings.set(normalized, current);

    const inspection = ctx.inspectWorkspaceApexStorage(workspace, false);
    rows.push({ sessionId: id, workspace, apex: inspection.exists, inspectionOk: inspection.ok });
    if (!inspection.ok) {
      findings.push(finding(
        ctx, 'workspace', 'workspace.drift-suspected', 'warn',
        'Workspace .apex inspection failed',
        inspection.error || 'The canonical workspace identity did not match the bound directory.',
        [id, workspace],
      ));
    } else if (!inspection.exists) {
      findings.push(finding(
        ctx, 'workspace', 'workspace.no-apex', 'info',
        'A bound workspace has no .apex directory',
        `Session ${id} is bound to ${workspace}, but no existing .apex storage was found. The doctor did not create it.`,
        [id],
      ));
    } else {
      const manifest = readBoundedJson<Record<string, unknown>>(inspection.manifestPath, 128 * 1_024);
      if (!manifest.error && manifest.value) {
        const named = String(manifest.value.workspaceDir || manifest.value.workspace || manifest.value.sourceWorkspace || '');
        if (named && path.resolve(named).toLowerCase() !== normalized) {
          findings.push(finding(
            ctx, 'workspace', 'workspace.drift-suspected', 'warn',
            'Workspace manifest points at a different directory',
            `Session ${id} is bound to ${workspace}, while its .apex manifest names ${named}.`,
            [id],
          ));
        }
      }
    }
  }
  for (const [workspace, boundIds] of bindings) {
    if (boundIds.length < 2) continue;
    findings.push(finding(
      ctx, 'workspace', 'workspace.duplicate-binding', 'warn',
      'Multiple sessions share one workspace binding',
      `${boundIds.length} sessions resolve to the same project directory.`,
      [workspace, ...boundIds.slice(0, EVIDENCE_ENTRY_CAP - 1)],
      'Confirm the sessions intentionally share one project.',
    ));
  }
  return reportFor(ctx, 'workspace', started, findings, {
    sessionsChecked: ids.length,
    uniqueBindings: bindings.size,
    bindings: boundedFactString(ctx, rows),
  });
}

function verifierCredentialNames(provider: ActionVerifierProvider): string[] {
  if (provider === 'claude') return ['tokens.bin', 'accounts.bin'];
  if (provider === 'openai') return ['openai-accounts.bin'];
  if (provider === 'xai') return ['grok-oauth.bin', 'grok-accounts.bin'];
  return ['kimi-oauth.bin', 'kimi-accounts.bin'];
}

async function runVerifierLane(
  ctx: AppDoctorCtx,
  sessionId: string,
  state: SweepState,
): Promise<DoctorLaneReport> {
  const started = now(ctx);
  const findings: DoctorFinding[] = [];
  const actor = ctx.actionVerifierActorProvider(sessionId || undefined);
  const available = ctx.availableActionVerifierProviders();
  const ordered = [...available].sort((a, b) => {
    const rank = (provider: ActionVerifierProvider) => (provider === actor ? 100 : 0) + (provider === 'openai' ? 10 : 0);
    return rank(a) - rank(b);
  });
  if (ordered.length === 0) {
    findings.push(finding(
      ctx, 'verifier', 'verifier.no-provider-available', 'critical',
      'No action-verifier provider is available',
      'Every Tier-B action will fail closed because no configured provider is present for independent verification.',
      undefined,
      'Sign in to at least one supported provider, then rerun app_doctor.',
    ));
  }

  const secretStats = statSecretCredentialFiles(ctx);
  const secretByName = new Map(secretStats.map((row) => [row.path, row]));
  const denialEntries = state.errors.filter((entry) =>
    /verifier|verification \(fail-closed\)|fail-closed deny/i.test(`${entry.message || ''} ${entry.detail || ''}`));
  const providerRows = ordered.map((provider) => {
    const names = verifierCredentialNames(provider);
    const files = names.map((name) => secretByName.get(name)).filter((value) => !!value);
    const newest = files.sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
    const providerDenials = denialEntries.filter((entry) =>
      new RegExp(`(?:Verifier\\s*\\(|provider[=: ]+)${provider}`, 'i').test(`${entry.message || ''} ${entry.detail || ''}`));
    const credentialPresent = true;
    const note = 'credentialPresent measures file/config presence; presence is not validity';
    if (newest && now(ctx) - newest.mtimeMs > AUTH_STALE_MS) {
      findings.push(finding(
        ctx, 'verifier', 'verifier.provider-auth-stale', 'error',
        'A verifier credential is past the freshness heuristic',
        `${provider} credential presence is not validity; its newest stat-only artifact is ${newest.ageDays} days old.`,
        [newest.path, note],
        'Re-authenticate this provider if recent denials also name it.',
      ));
    }
    return {
      provider,
      credentialPresent,
      credentialKind: files.map((file) => file.path).join(',') || 'configured-presence',
      mtimeMs: newest?.mtimeMs || 0,
      ageDays: newest?.ageDays ?? null,
      lastVerifierOutcome: providerDenials.length ? 'recent denial' : 'unknown',
      note,
    };
  });

  if (denialEntries.length >= 3) {
    const tools = [...new Set(denialEntries.map((entry) => entry.tool).filter((value): value is string => !!value))];
    const providers = [...new Set(denialEntries.flatMap((entry) => {
      const text = `${entry.message || ''} ${entry.detail || ''}`;
      const match = text.match(/Verifier\s*\((claude|openai|xai|moonshot)\)/i);
      return match ? [match[1].toLowerCase()] : [];
    }))];
    findings.push(finding(
      ctx, 'verifier', 'verifier.degraded-recent-denials', 'error',
      'Recent denials show verifier degradation',
      `${denialEntries.length} verifier-attributed denials are present in the already-loaded error tail.`,
      [`tools=${tools.slice(0, 10).join(',') || 'unknown'}`, `providers=${providers.join(',') || 'unknown'}`],
      'Repair provider authentication or transport health before retrying Tier-B actions.',
      denialEntries[0]?.ts,
    ));
  }

  const registeredNames = [...new Set(ctx.registeredToolDefs
    .map((definition) => String(definition?.name || ''))
    .filter(Boolean))];
  const capabilityNames = new Set(Object.keys(TOOL_CAPABILITY));
  const gaps = registeredNames
    .filter((toolName) => !capabilityNames.has(toolName))
    .sort();
  if (gaps.length) {
    findings.push(finding(
      ctx, 'verifier', 'verifier.capability-gap', 'warn',
      'Registered tools lack approval capability metadata',
      `${gaps.length} registered tool${gaps.length === 1 ? '' : 's'} will fail-close as unknown/opaque. Showing up to ${CAPABILITY_GAP_LIST_CAP}.`,
      gaps.slice(0, CAPABILITY_GAP_LIST_CAP),
      'Classify each tool explicitly in TOOL_CAPABILITY.',
    ));
  }

  const actionKeyed = ctx.registeredToolDefs
    .filter((definition) => {
      const capability = TOOL_CAPABILITY[String(definition.name || '')];
      const schema = definition.input_schema as { properties?: { action?: { enum?: unknown[] } } } | undefined;
      const actions = schema?.properties?.action?.enum;
      return capability && capability !== 'readonly' && Array.isArray(actions)
        && actions.some((action) => ['list', 'status', 'get', 'events'].includes(String(action)));
    })
    .map((definition) => String(definition.name || ''))
    .sort();
  if (actionKeyed.length) {
    findings.push(finding(
      ctx, 'verifier', 'verifier.action-keyed-mismatch', 'info',
      'Name-keyed capability covers read-only actions',
      'These tools carry a mutating name-level capability even though their action enum contains a read-only operation.',
      actionKeyed.slice(0, CAPABILITY_GAP_LIST_CAP),
      'Use the existing per-action read-only classifier where the action is mechanically provable.',
    ));
  }

  const latencies = denialEntries.flatMap((entry) => {
    const matches = `${entry.message || ''} ${entry.detail || ''}`.matchAll(/(\d+(?:\.\d+)?)\s*ms\b/gi);
    return [...matches].map((match) => Number(match[1])).filter(Number.isFinite);
  }).sort((a, b) => a - b);
  const p95 = latencies.length ? latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * 0.95) - 1)] : 0;

  return reportFor(ctx, 'verifier', started, findings, {
    actorProvider: actor || 'none',
    providerRanking: boundedFactString(ctx, ordered),
    providers: boundedFactString(ctx, providerRows),
    availableProviders: ordered.length,
    verifierTimeoutMs: VERIFIER_TIMEOUT_MS,
    observedP95VerifierLatencyMs: p95,
    recentVerifierDenials: denialEntries.length,
    capabilityGaps: gaps.length,
    actionKeyedMismatches: actionKeyed.length,
    providerCallCap: PROVIDER_CALL_CAP,
  });
}

type LaneRunner = () => Promise<DoctorLaneReport>;

async function runLaneWithDeadline(
  ctx: AppDoctorCtx,
  lane: DoctorLane,
  run: LaneRunner,
): Promise<DoctorLaneReport> {
  const started = now(ctx);
  let timer: NodeJS.Timeout | null = null;
  const timeout = new Promise<DoctorLaneReport>((resolve) => {
    timer = setTimeout(() => resolve(reportFor(ctx, lane, started, [], {}, false, 'deadline exceeded')), LANE_DEADLINE_MS);
    try { timer.unref?.(); } catch {}
  });
  try {
    return await Promise.race([run(), timeout]);
  } catch (error) {
    return reportFor(ctx, lane, started, [
      finding(
        ctx, lane, `${lane}.exception`, 'error',
        `${lane} lane failed`,
        error instanceof Error ? error.message : String(error),
      ),
    ], {}, false, 'lane error');
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function allFindings(report: DoctorReport): DoctorFinding[] {
  return report.lanes.flatMap((lane) => lane.findings);
}

function recomputeReportSummary(report: DoctorReport): void {
  const findings = allFindings(report);
  report.counts = { ok: 0, info: 0, warn: 0, error: 0, critical: 0 };
  for (const row of findings) report.counts[row.severity] += 1;
  report.worstSeverity = findings.reduce<DoctorSeverity>(
    (worst, row) => SEVERITY_RANK[row.severity] > SEVERITY_RANK[worst] ? row.severity : worst,
    'ok',
  );
  report.ok = report.counts.error === 0 && report.counts.critical === 0;
}

function enforceFindingCaps(report: DoctorReport): void {
  for (const lane of report.lanes) {
    if (lane.findings.length > FINDINGS_PER_LANE_CAP) {
      lane.findings = lane.findings
        .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity])
        .slice(0, FINDINGS_PER_LANE_CAP);
      if (!report.truncated.includes(`${lane.lane}.findings`)) report.truncated.push(`${lane.lane}.findings`);
    }
  }
  const total = allFindings(report);
  if (total.length <= FINDINGS_TOTAL_CAP) return;
  const keep = new Set(total
    .map((row, index) => ({ row, index }))
    .sort((a, b) => SEVERITY_RANK[b.row.severity] - SEVERITY_RANK[a.row.severity] || a.index - b.index)
    .slice(0, FINDINGS_TOTAL_CAP)
    .map(({ row }) => row));
  for (const lane of report.lanes) lane.findings = lane.findings.filter((row) => keep.has(row));
  if (!report.truncated.includes('report.findings')) report.truncated.push('report.findings');
}

function enforceSerializedCap(report: DoctorReport): void {
  enforceFindingCaps(report);
  recomputeReportSummary(report);
  let serialized = JSON.stringify(report, null, 2);
  if (serialized.length <= SERIALIZED_REPORT_MAX_CHARS) return;
  if (!report.truncated.includes('report.bytes')) report.truncated.push('report.bytes');

  while (serialized.length > SERIALIZED_REPORT_MAX_CHARS) {
    const candidates = allFindings(report)
      .map((row) => ({ row, rank: SEVERITY_RANK[row.severity] }))
      .sort((a, b) => a.rank - b.rank);
    const candidate = candidates[0]?.row;
    if (!candidate) break;
    const lane = report.lanes.find((item) => item.lane === candidate.lane);
    if (!lane) break;
    lane.findings = lane.findings.filter((row) => row !== candidate);
    serialized = JSON.stringify(report, null, 2);
  }
  while (serialized.length > SERIALIZED_REPORT_MAX_CHARS) {
    const lane = [...report.lanes].reverse().find((item) => item.facts && Object.keys(item.facts).length);
    if (!lane?.facts) break;
    const keys = Object.keys(lane.facts);
    delete lane.facts[keys[keys.length - 1]];
    serialized = JSON.stringify(report, null, 2);
  }
  recomputeReportSummary(report);
}

function replaceSecretBearingFields(value: unknown): unknown {
  if (typeof value === 'string') return containsDoctorSecret(value) ? '[redacted:secret-shape]' : value;
  if (Array.isArray(value)) return value.map(replaceSecretBearingFields);
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      (value as Record<string, unknown>)[key] = replaceSecretBearingFields(child);
    }
  }
  return value;
}

function finalizeReport(report: DoctorReport, ctx: AppDoctorCtx): string {
  enforceSerializedCap(report);
  let serialized = JSON.stringify(report, null, 2);
  if (containsDoctorSecret(serialized)) {
    replaceSecretBearingFields(report);
    const lane = report.lanes.find((item) => item.lane === 'logs') || report.lanes[0];
    lane.findings.push(finding(
      ctx, lane.lane, 'redaction.backstop-tripped', 'critical',
      'Doctor redaction backstop replaced a secret-shaped field',
      'At least one assembled report field matched a positive secret shape and was replaced wholesale.',
    ));
    enforceSerializedCap(report);
    serialized = JSON.stringify(report, null, 2);
  }
  return scrubDoctorSecrets(serialized);
}

function normalizedInput(input: DoctorInput): {
  requested: Set<DoctorLane>;
  severityMin: DoctorSeverity;
  tail: number;
  includeFacts: boolean;
  sessionId: string;
  deepRequested: boolean;
} {
  const lanes = Array.isArray(input.lanes)
    ? input.lanes.filter((value): value is DoctorLane => DEFAULT_LANES.includes(value as DoctorLane))
    : [...DEFAULT_LANES];
  const severity = String(input.severity_min || 'info');
  const severityMin: DoctorSeverity = severity === 'warn' || severity === 'error' ? severity : 'info';
  const numericTail = Math.floor(Number(input.tail) || LOG_TAIL_DEFAULT);
  return {
    requested: new Set(lanes),
    severityMin,
    tail: Math.min(LOG_TAIL_MAX, Math.max(1, numericTail)),
    includeFacts: input.include_facts !== false,
    sessionId: truncate(input.session_id || '', 200),
    deepRequested: input.deep === true,
  };
}

async function runDoctor(input: DoctorInput, ctx: AppDoctorCtx): Promise<DoctorReport> {
  const generatedAt = now(ctx);
  const sweepDeadline = generatedAt + SWEEP_DEADLINE_MS;
  const normalized = normalizedInput(input);
  const truncated: string[] = [];
  if (normalized.deepRequested) truncated.push('deep.p2-not-implemented');
  if (Number(input.tail) > LOG_TAIL_MAX) truncated.push('logs.tail');
  const state: SweepState = { errors: [] };
  const reports: DoctorLaneReport[] = [];

  const runners: Record<DoctorLane, LaneRunner> = {
    identity: () => runIdentityLane(ctx),
    logs: () => runLogsLane(ctx, normalized.tail, state, truncated),
    stores: () => runStoresLane(ctx, truncated),
    processes: () => runProcessesLane(ctx, normalized.tail),
    connectors: () => runConnectorsLane(ctx),
    subagents: () => runSubagentsLane(ctx, truncated),
    workspace: () => runWorkspaceLane(ctx, normalized.sessionId, truncated),
    verifier: () => runVerifierLane(ctx, normalized.sessionId, state),
  };

  for (const lane of DEFAULT_LANES) {
    if (!normalized.requested.has(lane)) {
      reports.push(reportFor(ctx, lane, generatedAt, [], {}, false, 'not requested'));
      continue;
    }
    if (now(ctx) >= sweepDeadline) {
      reports.push(reportFor(ctx, lane, generatedAt, [], {}, false, 'sweep deadline exceeded'));
      continue;
    }
    reports.push(await runLaneWithDeadline(ctx, lane, runners[lane]));
  }

  for (const lane of reports) {
    lane.findings = lane.findings.filter((row) => SEVERITY_RANK[row.severity] >= SEVERITY_RANK[normalized.severityMin]);
    if (!normalized.includeFacts) delete lane.facts;
  }

  const report: DoctorReport = {
    ok: true,
    generatedAt,
    appVersion: doctorText(ctx, ctx.appVersion, 100),
    channel: ctx.channel,
    packaged: ctx.packaged,
    platform: doctorText(ctx, ctx.platform || process.platform, 40),
    worstSeverity: 'ok',
    counts: { ok: 0, info: 0, warn: 0, error: 0, critical: 0 },
    lanes: reports,
    truncated: [...new Set(truncated)],
    durationMs: Math.max(0, now(ctx) - generatedAt),
  };
  recomputeReportSummary(report);
  return report;
}

export const APP_DOCTOR_TOOL_DEFS = [
  {
    name: 'app_doctor',
    description:
      'Run a bounded, read-only health sweep of the running Apex app across identity, logs, stores, processes, connectors, subagents, workspace, and action-verifier state. Reads positioned log tails, cross-checks discrepancies, never opens secret-bearing files, never writes, and never calls a provider.',
    input_schema: {
      type: 'object',
      properties: {
        lanes: {
          type: 'array',
          items: { enum: ['identity', 'logs', 'stores', 'processes', 'connectors', 'subagents', 'workspace', 'verifier'] },
          description: 'Subset of lanes to run. Default: all eight.',
        },
        severity_min: { enum: ['info', 'warn', 'error'], description: "Drop findings below this. Default 'info'." },
        tail: { type: 'number', description: 'Log entries to consider per log source. Default 200, max 1000.' },
        include_facts: { type: 'boolean', description: 'Include the per-lane raw fact map. Default true.' },
        session_id: { type: 'string', description: 'Scope the workspace lane to one session id. Default: all sessions in the index.' },
        deep: {
          type: 'boolean',
          description: 'P2. Opt-in heavier probes (full store parse, blob reconciliation, MCP handshake ping). Single-flight; refuses if a deep sweep is already running. Never builds, never runs guards.',
        },
      },
    },
  },
] as const;

export const APP_DOCTOR_TOOL_NAMES: Set<string> = new Set(APP_DOCTOR_TOOL_DEFS.map((tool) => tool.name as string));

export async function runAppDoctorTool(
  name: string,
  input: Record<string, unknown>,
  ctx: AppDoctorCtx,
): Promise<string> {
  if (name !== 'app_doctor') {
    return JSON.stringify({ ok: false, error: `unknown app doctor tool ${name}` }, null, 2);
  }
  try {
    const report = await runDoctor(input, ctx);
    return finalizeReport(report, ctx);
  } catch (error) {
    const fallback: DoctorReport = {
      ok: false,
      generatedAt: now(ctx),
      appVersion: doctorText(ctx, ctx.appVersion, 100),
      channel: ctx.channel,
      packaged: ctx.packaged,
      platform: doctorText(ctx, ctx.platform || process.platform, 40),
      worstSeverity: 'critical',
      counts: { ok: 0, info: 0, warn: 0, error: 0, critical: 1 },
      lanes: [{
        lane: 'identity',
        ran: false,
        skipped: 'tool failure',
        ms: 0,
        findings: [finding(
          ctx, 'identity', 'identity.doctor-failed', 'critical',
          'app_doctor could not assemble a report',
          error instanceof Error ? error.message : String(error),
        )],
      }],
      truncated: [],
      durationMs: 0,
    };
    return finalizeReport(fallback, ctx);
  }
}
