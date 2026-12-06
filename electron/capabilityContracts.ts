import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { writeAllSync } from './durableFs.js';

export const ROADMAP_CAPABILITY_CONTRACT_VERSION = 1 as const;

export type RoadmapCapabilityActionName =
  | 'cowork.ensure'
  | 'cowork.pause'
  | 'cowork.resume'
  | 'swarm.set-goal'
  | 'swarm.pause-dispatch'
  | 'swarm.resume-dispatch'
  | 'swarm.steer-worker'
  | 'swarm.stop-worker'
  | 'swarm.stage-artifact'
  | 'connectors.refresh-health'
  | 'artifact.stage'
  | 'artifact.select'
  | 'artifact.archive';

export interface RoadmapCapabilityActionRequest {
  version: number;
  actionId: string;
  sessionId: string;
  parentSessionId: string;
  action: RoadmapCapabilityActionName;
  payload?: Record<string, unknown>;
}

export interface RoadmapWorkerSnapshot {
  id: string;
  jobId?: string;
  parentSessionId: string;
  title: string;
  status: 'running' | 'done' | 'error' | 'interrupted';
  model?: string;
  provider?: string;
  startedAt?: number;
  endedAt?: number;
  lastActivityAt?: number;
}

export interface RoadmapConnectorHealth {
  id: string;
  name: string;
  status: 'ready' | 'starting' | 'degraded' | 'stopped';
  enabled: boolean;
  tools: number;
  message?: string;
  updatedAt: number;
}

export interface RoadmapArtifactVersion {
  id: string;
  createdAt: number;
  bytes: number;
  source: 'artifact-stage' | 'work-swarm';
}

export interface RoadmapArtifactSnapshot {
  id: string;
  title: string;
  kind: 'text' | 'markdown' | 'html' | 'json';
  activeVersionId: string;
  archived: boolean;
  createdAt: number;
  updatedAt: number;
  versions: RoadmapArtifactVersion[];
}

export interface RoadmapCapabilitySnapshot {
  version: typeof ROADMAP_CAPABILITY_CONTRACT_VERSION;
  revision: number;
  ownerSessionId: string;
  parentSessionId: string;
  cowork: {
    version: 1;
    status: 'not-provisioned' | 'ready' | 'paused';
    workspaceDir?: string;
    sourceWorkspaceDir?: string;
    createdAt?: number;
    updatedAt?: number;
  };
  workSwarm: {
    version: 1;
    phase: 'idle' | 'running' | 'paused' | 'complete';
    goal: string;
    dispatchPaused: boolean;
    activeWorkersContinue: true;
    workers: RoadmapWorkerSnapshot[];
    updatedAt?: number;
  };
  connectors: {
    version: 1;
    health: RoadmapConnectorHealth[];
    checkedAt: number;
  };
  artifactStage: {
    version: 1;
    artifacts: RoadmapArtifactSnapshot[];
  };
  nativeToolRouting: {
    version: 1;
    provider: 'openai';
    mode: 'host-translated';
    supportedKinds: Array<'add' | 'update'>;
    destructiveKindsEnabled: false;
  };
}

export interface RoadmapCapabilityActionResult {
  version: typeof ROADMAP_CAPABILITY_CONTRACT_VERSION;
  ok: boolean;
  actionId: string;
  alreadyApplied?: boolean;
  code?: 'invalid-request' | 'unsupported-version' | 'session-not-found' | 'parent-mismatch' | 'conflict' | 'not-found' | 'action-failed';
  error?: string;
  entityId?: string;
  snapshot?: RoadmapCapabilitySnapshot;
}

export interface RoadmapCapabilityOwnerDeps {
  stateFile: string;
  coworkRoot: string;
  artifactRoot: string;
  sessionExists: (sessionId: string) => boolean;
  workspaceForSession: (sessionId: string) => string;
  listWorkers: (parentSessionId: string) => RoadmapWorkerSnapshot[] | Promise<RoadmapWorkerSnapshot[]>;
  connectorHealth: (parentSessionId: string) => RoadmapConnectorHealth[] | Promise<RoadmapConnectorHealth[]>;
  steerWorker: (parentSessionId: string, workerId: string, message: string) => { ok: boolean; error?: string } | Promise<{ ok: boolean; error?: string }>;
  stopWorker: (parentSessionId: string, workerId: string) => { ok: boolean; error?: string } | Promise<{ ok: boolean; error?: string }>;
}

interface StoredCowork {
  status: 'ready' | 'paused';
  workspaceDir: string;
  sourceWorkspaceDir?: string;
  createdAt: number;
  updatedAt: number;
}

interface StoredSwarm {
  phase: 'idle' | 'running' | 'paused' | 'complete';
  goal: string;
  dispatchPaused: boolean;
  updatedAt?: number;
}

interface StoredArtifact {
  id: string;
  title: string;
  kind: RoadmapArtifactSnapshot['kind'];
  activeVersionId: string;
  archived: boolean;
  createdAt: number;
  updatedAt: number;
  versions: RoadmapArtifactVersion[];
}

interface StoredSessionState {
  cowork?: StoredCowork;
  swarm?: StoredSwarm;
  artifacts: Record<string, StoredArtifact>;
}

interface StoredReceipt {
  fingerprint: string;
  action: RoadmapCapabilityActionName;
  appliedAt: number;
  entityId?: string;
}

interface StoredRoadmapDb {
  version: 1;
  revision: number;
  sessions: Record<string, StoredSessionState>;
  receipts: Record<string, StoredReceipt>;
}

const EMPTY_DB = (): StoredRoadmapDb => ({ version: 1, revision: 0, sessions: {}, receipts: {} });
const ACTION_ID_RE = /^[a-zA-Z0-9._:-]{1,160}$/;
const ENTITY_ID_RE = /^[a-zA-Z0-9._-]{1,120}$/;
const MAX_ARTIFACT_BYTES = 4 * 1024 * 1024;
const MAX_RECEIPTS = 512;

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => JSON.stringify(key) + ':' + stableJson(item))
      .join(',') + '}';
  }
  return JSON.stringify(value) ?? 'null';
}

function requestFingerprint(request: RoadmapCapabilityActionRequest): string {
  return createHash('sha256')
    .update(stableJson({ action: request.action, payload: request.payload || {} }))
    .digest('hex');
}

function scopedId(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 24);
}

function atomicWrite(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.' + process.pid + '.' + randomUUID() + '.tmp';
  let fd: number | undefined;
  try {
    fd = fs.openSync(temp, 'wx', 0o600);
    writeAllSync(fd, content, 0);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temp, file);
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
    try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch {}
  }
}

function loadDb(file: string): StoredRoadmapDb {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<StoredRoadmapDb>;
    if (parsed.version !== 1 || !parsed.sessions || !parsed.receipts) return EMPTY_DB();
    return {
      version: 1,
      revision: Number.isSafeInteger(parsed.revision) && Number(parsed.revision) >= 0 ? Number(parsed.revision) : 0,
      sessions: parsed.sessions,
      receipts: parsed.receipts,
    };
  } catch {
    return EMPTY_DB();
  }
}

function artifactExtension(kind: RoadmapArtifactSnapshot['kind']): string {
  if (kind === 'markdown') return '.md';
  if (kind === 'html') return '.html';
  if (kind === 'json') return '.json';
  return '.txt';
}

function resultError(
  request: Pick<RoadmapCapabilityActionRequest, 'actionId'>,
  code: RoadmapCapabilityActionResult['code'],
  error: string,
): RoadmapCapabilityActionResult {
  return { version: ROADMAP_CAPABILITY_CONTRACT_VERSION, ok: false, actionId: String(request.actionId || ''), code, error };
}

export class RoadmapCapabilityOwner {
  private db: StoredRoadmapDb;
  private mutationQueue: Promise<void> = Promise.resolve();

  constructor(private readonly deps: RoadmapCapabilityOwnerDeps) {
    this.db = loadDb(deps.stateFile);
  }

  async snapshot(sessionId: string, parentSessionId = sessionId): Promise<RoadmapCapabilitySnapshot> {
    const sid = String(sessionId || '').trim();
    const parent = String(parentSessionId || '').trim();
    if (!sid || sid !== parent || !this.deps.sessionExists(sid)) {
      throw new Error(!sid ? 'missing session id' : sid !== parent ? 'parent/session ownership mismatch' : 'session not found');
    }
    return this.buildSnapshot(sid);
  }

  action(request: RoadmapCapabilityActionRequest): Promise<RoadmapCapabilityActionResult> {
    let resolveResult!: (value: RoadmapCapabilityActionResult) => void;
    const result = new Promise<RoadmapCapabilityActionResult>((resolve) => { resolveResult = resolve; });
    const run = async () => {
      try { resolveResult(await this.applyAction(request)); }
      catch (error) { resolveResult(resultError(request, 'action-failed', error instanceof Error ? error.message : String(error))); }
    };
    this.mutationQueue = this.mutationQueue.then(run, run);
    return result;
  }

  private sessionState(sessionId: string): StoredSessionState {
    return this.db.sessions[sessionId] || { artifacts: {} };
  }

  private async buildSnapshot(sessionId: string): Promise<RoadmapCapabilitySnapshot> {
    const state = this.sessionState(sessionId);
    const [workers, health] = await Promise.all([
      Promise.resolve(this.deps.listWorkers(sessionId)).catch(() => []),
      Promise.resolve(this.deps.connectorHealth(sessionId)).catch(() => []),
    ]);
    const swarm = state.swarm || { phase: 'idle' as const, goal: '', dispatchPaused: false };
    const cowork = state.cowork;
    return {
      version: ROADMAP_CAPABILITY_CONTRACT_VERSION,
      revision: this.db.revision,
      ownerSessionId: sessionId,
      parentSessionId: sessionId,
      cowork: cowork
        ? { version: 1, ...cowork }
        : { version: 1, status: 'not-provisioned' },
      workSwarm: {
        version: 1,
        phase: swarm.phase,
        goal: swarm.goal,
        dispatchPaused: swarm.dispatchPaused,
        activeWorkersContinue: true,
        workers: workers.filter((worker) => worker.parentSessionId === sessionId),
        updatedAt: swarm.updatedAt,
      },
      connectors: { version: 1, health, checkedAt: Date.now() },
      artifactStage: {
        version: 1,
        artifacts: Object.values(state.artifacts || {})
          .map((artifact) => ({ ...artifact, versions: artifact.versions.map((version) => ({ ...version })) }))
          .sort((a, b) => b.updatedAt - a.updatedAt),
      },
      nativeToolRouting: {
        version: 1,
        provider: 'openai',
        mode: 'host-translated',
        supportedKinds: ['add', 'update'],
        destructiveKindsEnabled: false,
      },
    };
  }

  private validate(request: RoadmapCapabilityActionRequest): RoadmapCapabilityActionResult | null {
    if (!request || typeof request !== 'object') return resultError({ actionId: '' }, 'invalid-request', 'missing request');
    if (request.version !== ROADMAP_CAPABILITY_CONTRACT_VERSION) {
      return resultError(
        request,
        'unsupported-version',
        `contract version must equal ${ROADMAP_CAPABILITY_CONTRACT_VERSION}`,
      );
    }
    const sid = String(request.sessionId || '').trim();
    const parent = String(request.parentSessionId || '').trim();
    if (!sid || !parent || !ACTION_ID_RE.test(String(request.actionId || ''))) {
      return resultError(request, 'invalid-request', 'sessionId, parentSessionId, and a bounded actionId are required');
    }
    if (sid !== parent) return resultError(request, 'parent-mismatch', 'parentSessionId must own sessionId');
    if (!this.deps.sessionExists(sid)) return resultError(request, 'session-not-found', 'session not found');
    return null;
  }

  private async applyAction(request: RoadmapCapabilityActionRequest): Promise<RoadmapCapabilityActionResult> {
    const invalid = this.validate(request);
    if (invalid) return invalid;
    const sid = request.sessionId.trim();
    const receiptKey = sid + '\u0000' + request.actionId;
    const fingerprint = requestFingerprint(request);
    const prior = this.db.receipts[receiptKey];
    if (prior) {
      if (prior.fingerprint !== fingerprint) {
        return resultError(request, 'conflict', 'actionId was already used for a different request');
      }
      return {
        version: ROADMAP_CAPABILITY_CONTRACT_VERSION,
        ok: true,
        actionId: request.actionId,
        alreadyApplied: true,
        entityId: prior.entityId,
        snapshot: await this.buildSnapshot(sid),
      };
    }

    const state = this.sessionState(sid);
    state.artifacts ||= {};
    const payload = request.payload || {};
    const now = Date.now();
    let entityId: string | undefined;

    if (request.action === 'cowork.ensure') {
      const workspaceDir = path.join(this.deps.coworkRoot, scopedId(sid));
      fs.mkdirSync(workspaceDir, { recursive: true });
      state.cowork = state.cowork || {
        status: 'ready',
        workspaceDir,
        sourceWorkspaceDir: this.deps.workspaceForSession(sid) || undefined,
        createdAt: now,
        updatedAt: now,
      };
      state.cowork.status = 'ready';
      state.cowork.updatedAt = now;
      entityId = scopedId(sid);
    } else if (request.action === 'cowork.pause' || request.action === 'cowork.resume') {
      if (!state.cowork) return resultError(request, 'not-found', 'Cowork workspace is not provisioned');
      state.cowork.status = request.action === 'cowork.pause' ? 'paused' : 'ready';
      state.cowork.updatedAt = now;
      entityId = scopedId(sid);
    } else if (request.action === 'swarm.set-goal') {
      const goal = typeof payload.goal === 'string' ? payload.goal.trim() : '';
      if (!goal || goal.length > 20_000) return resultError(request, 'invalid-request', 'goal is missing or too large');
      state.swarm = { phase: 'running', goal, dispatchPaused: false, updatedAt: now };
    } else if (request.action === 'swarm.pause-dispatch' || request.action === 'swarm.resume-dispatch') {
      const swarm = state.swarm || { phase: 'idle' as const, goal: '', dispatchPaused: false };
      swarm.dispatchPaused = request.action === 'swarm.pause-dispatch';
      swarm.phase = swarm.dispatchPaused ? 'paused' : (swarm.goal ? 'running' : 'idle');
      swarm.updatedAt = now;
      state.swarm = swarm;
    } else if (request.action === 'swarm.steer-worker' || request.action === 'swarm.stop-worker') {
      const workerId = typeof payload.workerId === 'string' ? payload.workerId.trim() : '';
      if (!workerId || workerId.length > 180) return resultError(request, 'invalid-request', 'valid workerId required');
      const outcome = request.action === 'swarm.stop-worker'
        ? await this.deps.stopWorker(sid, workerId)
        : await this.deps.steerWorker(sid, workerId, typeof payload.message === 'string' ? payload.message : '');
      if (!outcome.ok) return resultError(request, 'action-failed', outcome.error || 'worker action failed');
      entityId = workerId;
      state.swarm = state.swarm || { phase: 'running', goal: '', dispatchPaused: false };
      state.swarm.updatedAt = now;
    } else if (request.action === 'connectors.refresh-health') {
      await Promise.resolve(this.deps.connectorHealth(sid));
    } else if (request.action === 'artifact.stage' || request.action === 'swarm.stage-artifact') {
      const staged = this.stageArtifact(sid, state, payload, request.action === 'swarm.stage-artifact' ? 'work-swarm' : 'artifact-stage', now);
      if (!staged.ok) return resultError(request, 'invalid-request', staged.error);
      entityId = staged.entityId;
    } else if (request.action === 'artifact.select') {
      const artifactId = typeof payload.artifactId === 'string' ? payload.artifactId.trim() : '';
      const versionId = typeof payload.versionId === 'string' ? payload.versionId.trim() : '';
      const artifact = state.artifacts[artifactId];
      if (!artifact || !artifact.versions.some((version) => version.id === versionId)) {
        return resultError(request, 'not-found', 'artifact or version not found for this session');
      }
      artifact.activeVersionId = versionId;
      artifact.updatedAt = now;
      entityId = artifactId;
    } else if (request.action === 'artifact.archive') {
      const artifactId = typeof payload.artifactId === 'string' ? payload.artifactId.trim() : '';
      const artifact = state.artifacts[artifactId];
      if (!artifact) return resultError(request, 'not-found', 'artifact not found for this session');
      artifact.archived = true;
      artifact.updatedAt = now;
      entityId = artifactId;
    } else {
      return resultError(request, 'invalid-request', 'unsupported capability action');
    }

    this.db.sessions[sid] = state;
    this.db.revision += 1;
    this.db.receipts[receiptKey] = { fingerprint, action: request.action, appliedAt: now, entityId };
    this.pruneReceipts();
    atomicWrite(this.deps.stateFile, JSON.stringify(this.db, null, 2) + '\n');
    return {
      version: ROADMAP_CAPABILITY_CONTRACT_VERSION,
      ok: true,
      actionId: request.actionId,
      entityId,
      snapshot: await this.buildSnapshot(sid),
    };
  }

  private stageArtifact(
    sessionId: string,
    state: StoredSessionState,
    payload: Record<string, unknown>,
    source: RoadmapArtifactVersion['source'],
    now: number,
  ): { ok: true; entityId: string } | { ok: false; error: string } {
    const content = typeof payload.content === 'string' ? payload.content : '';
    const bytes = Buffer.byteLength(content, 'utf8');
    if (bytes > MAX_ARTIFACT_BYTES) return { ok: false, error: 'artifact exceeds the 4 MiB limit' };
    const kind = ['text', 'markdown', 'html', 'json'].includes(String(payload.kind || ''))
      ? String(payload.kind) as RoadmapArtifactSnapshot['kind']
      : 'text';
    if (kind === 'json') {
      try { JSON.parse(content); } catch { return { ok: false, error: 'JSON artifact content is invalid' }; }
    }
    const requestedId = typeof payload.artifactId === 'string' ? payload.artifactId.trim() : '';
    if (requestedId && !ENTITY_ID_RE.test(requestedId)) return { ok: false, error: 'invalid artifactId' };
    const artifactId = requestedId || 'artifact-' + randomUUID();
    const existing = state.artifacts[artifactId];
    if (requestedId && !existing) return { ok: false, error: 'artifactId does not belong to this session' };
    const versionId = 'v-' + randomUUID();
    const artifactDir = path.join(this.deps.artifactRoot, scopedId(sessionId), artifactId);
    fs.mkdirSync(artifactDir, { recursive: true });
    atomicWrite(path.join(artifactDir, versionId + artifactExtension(kind)), content);
    const version: RoadmapArtifactVersion = { id: versionId, createdAt: now, bytes, source };
    state.artifacts[artifactId] = existing
      ? {
          ...existing,
          title: typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim().slice(0, 240) : existing.title,
          kind,
          activeVersionId: versionId,
          archived: false,
          updatedAt: now,
          versions: [...existing.versions, version],
        }
      : {
          id: artifactId,
          title: typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim().slice(0, 240) : 'Untitled artifact',
          kind,
          activeVersionId: versionId,
          archived: false,
          createdAt: now,
          updatedAt: now,
          versions: [version],
        };
    return { ok: true, entityId: artifactId };
  }

  private pruneReceipts(): void {
    const entries = Object.entries(this.db.receipts);
    if (entries.length <= MAX_RECEIPTS) return;
    entries.sort(([, a], [, b]) => a.appliedAt - b.appliedAt);
    for (const [key] of entries.slice(0, entries.length - MAX_RECEIPTS)) delete this.db.receipts[key];
  }
}

export interface CodexNativeFileChange {
  path: string;
  kind: string;
  diff: string;
}

export interface CodexHostFileWrite {
  path: string;
  kind: 'add' | 'update';
  content: string;
}

export type CodexFileTranslation =
  | { ok: true; writes: CodexHostFileWrite[] }
  | { ok: false; error: string };

function splitText(content: string): { lines: string[]; eol: string; terminalNewline: boolean } {
  const terminalNewline = /\r?\n$/.test(content);
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content ? content.split(/\r?\n/) : [];
  if (terminalNewline) lines.pop();
  return { lines, eol, terminalNewline };
}

function applyUnifiedDiff(current: string, diff: string, isAdd: boolean): { ok: true; content: string } | { ok: false; error: string } {
  const parsed = splitText(current);
  const lines = [...parsed.lines];
  const patchLines = String(diff || '').split(/\r?\n/);
  let offset = 0;
  let sawHunk = false;
  let noTerminalNewline = false;

  for (let index = 0; index < patchLines.length; index++) {
    const header = patchLines[index].match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (!header) continue;
    sawHunk = true;
    const oldStart = Number(header[1]);
    const declaredOld = header[2] === undefined ? 1 : Number(header[2]);
    const declaredNew = header[4] === undefined ? 1 : Number(header[4]);
    const at = (oldStart === 0 ? 0 : oldStart - 1) + offset;
    if (!Number.isSafeInteger(at) || at < 0 || at > lines.length) return { ok: false, error: 'diff hunk target is out of range' };

    const replacement: string[] = [];
    let consumed = 0;
    let produced = 0;
    index += 1;
    for (; index < patchLines.length; index++) {
      const line = patchLines[index];
      if (/^@@ /.test(line)) { index -= 1; break; }
      if (/^(?:diff --git |--- |\+\+\+ )/.test(line)) { index -= 1; break; }
      if (line === '\\ No newline at end of file') {
        noTerminalNewline = true;
        continue;
      }
      if (!line && index === patchLines.length - 1) continue;
      const marker = line[0];
      const text = line.slice(1);
      if (marker === ' ' || marker === '-') {
        if (lines[at + consumed] !== text) return { ok: false, error: 'diff context does not match the current file' };
        consumed += 1;
      }
      if (marker === ' ' || marker === '+') {
        replacement.push(text);
        produced += 1;
      }
      if (marker !== ' ' && marker !== '+' && marker !== '-') return { ok: false, error: 'unsupported unified diff record' };
    }
    if (consumed !== declaredOld || produced !== declaredNew) return { ok: false, error: 'diff hunk counts are inconsistent' };
    lines.splice(at, consumed, ...replacement);
    offset += produced - consumed;
  }

  if (!sawHunk) return { ok: false, error: 'file change has no unified diff hunks' };
  const terminalNewline = noTerminalNewline ? false : (isAdd ? lines.length > 0 : parsed.terminalNewline);
  return { ok: true, content: lines.join(parsed.eol) + (terminalNewline ? parsed.eol : '') };
}

export function translateCodexFileChanges(
  changes: CodexNativeFileChange[],
  readCurrent: (file: string) => string | null,
): CodexFileTranslation {
  if (!Array.isArray(changes) || changes.length < 1 || changes.length > 32) {
    return { ok: false, error: 'native file change count is outside the supported range' };
  }
  const writes: CodexHostFileWrite[] = [];
  const seen = new Set<string>();
  let totalDiffBytes = 0;
  for (const change of changes) {
    const file = typeof change?.path === 'string' ? change.path.trim() : '';
    const kind = String(change?.kind || '').toLowerCase();
    const diff = typeof change?.diff === 'string' ? change.diff : '';
    if (!file || seen.has(file)) return { ok: false, error: 'native file changes require unique explicit paths' };
    seen.add(file);
    totalDiffBytes += Buffer.byteLength(diff, 'utf8');
    if (totalDiffBytes > 2 * 1024 * 1024) return { ok: false, error: 'native file change diff exceeds the 2 MiB limit' };
    if (kind !== 'add' && kind !== 'update') {
      return { ok: false, error: 'native file change kind ' + kind + ' is not host-routable; delete and rename remain disabled' };
    }
    const current = readCurrent(file);
    if (kind === 'add' && current !== null) return { ok: false, error: 'add target already exists' };
    if (kind === 'update' && current === null) return { ok: false, error: 'update target does not exist' };
    const applied = applyUnifiedDiff(current || '', diff, kind === 'add');
    if (!applied.ok) return applied;
    writes.push({ path: file, kind, content: applied.content });
  }
  return { ok: true, writes };
}
