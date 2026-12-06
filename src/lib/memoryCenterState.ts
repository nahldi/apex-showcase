   
                                      
  
                                                                             
                                                                             
                                           
   

export type MemoryAutoMode = 'on' | 'episodes' | 'off';
export const MEMORY_AUTO_MODES: readonly MemoryAutoMode[] = ['on', 'episodes', 'off'] as const;
export const MEMORY_AUDIT_REQUEST_LIMIT = 500;
export const MODE_ACTION_KEY = 'mode:set';

export type MemoryRequestChannel = 'overview' | 'brain' | 'brainSearch' | 'legacySearch';
export type MemoryRequestOrder = Record<MemoryRequestChannel, number>;

export function createMemoryRequestOrder(): MemoryRequestOrder {
  return { overview: 0, brain: 0, brainSearch: 0, legacySearch: 0 };
}

export function nextRequestToken(current: number): number {
  return Number.isSafeInteger(current) && current >= 0 ? current + 1 : 1;
}

export function beginMemoryRequest(order: MemoryRequestOrder, channel: MemoryRequestChannel): number {
  const token = nextRequestToken(order[channel]);
  order[channel] = token;
  return token;
}

export function isMemoryRequestCurrent(
  order: MemoryRequestOrder,
  channel: MemoryRequestChannel,
  token: number,
): boolean {
  return order[channel] === token;
}

                                                                             
                                                                                 
export function commitMemoryRequestIfCurrent(
  order: MemoryRequestOrder,
  channel: MemoryRequestChannel,
  token: number,
  mounted: boolean,
  commit: () => void,
): boolean {
  if (!mounted || !isMemoryRequestCurrent(order, channel, token)) return false;
  commit();
  return true;
}

export function invalidateMemoryRequests(
  order: MemoryRequestOrder,
  channels: readonly MemoryRequestChannel[],
): void {
  for (const channel of channels) order[channel] = nextRequestToken(order[channel]);
}

export function isStaleRequest(token: number, latest: number): boolean {
  return token !== latest;
}

export function shouldApplySearchResult(opts: {
  seq: number;
  latestSeq: number;
  issuedQuery: string;
  currentQuery: string;
}): boolean {
  if (isStaleRequest(opts.seq, opts.latestSeq)) return false;
  return opts.issuedQuery.trim() === opts.currentQuery.trim();
}

                                                                             
                                                                             
                                                        
export function shouldClearForegroundSearch(opts: {
  mounted: boolean;
  isBackground: boolean;
  foregroundToken: number | null;
  latestForegroundToken: number;
}): boolean {
  return (
    opts.mounted &&
    !opts.isBackground &&
    opts.foregroundToken != null &&
    opts.foregroundToken === opts.latestForegroundToken
  );
}

                                                                              
                                                                              
                                                                              
export function resolveBrainReadinessAfterLoad(
  previousReady: boolean | null,
  contractReady: boolean,
  transientError: boolean,
): boolean | null {
  return transientError ? previousReady : contractReady;
}

export const MEMORY_EVENT_REFRESH_SCOPES = [
  'audit',
  'status',
  'overview',
  'brainSearch',
  'legacySearch',
] as const;
export type MemoryEventRefreshScope = (typeof MEMORY_EVENT_REFRESH_SCOPES)[number];

export function memoryEventRefreshPlan(brainQuery: string, legacyQuery: string): {
  scopes: MemoryEventRefreshScope[];
  brainSearchQuery: string | null;
  legacySearchQuery: string | null;
} {
  const brain = String(brainQuery || '').trim();
  const legacy = String(legacyQuery || '').trim();
  return {
    scopes: [...MEMORY_EVENT_REFRESH_SCOPES],
    brainSearchQuery: brain || null,
    legacySearchQuery: legacy || null,
  };
}

export interface MemoryTruthRefreshCallbacks {
  loadAuditStatus: () => Promise<unknown>;
  loadOverview: () => Promise<unknown>;
  refreshBrainSearch: (query: string) => Promise<unknown>;
  refreshLegacySearch: (query: string) => Promise<unknown>;
}

                                                                       
export async function dispatchMemoryTruthRefresh(
  brainQuery: string,
  legacyQuery: string,
  callbacks: MemoryTruthRefreshCallbacks,
): Promise<PromiseSettledResult<unknown>[]> {
  const plan = memoryEventRefreshPlan(brainQuery, legacyQuery);
  const tasks = [callbacks.loadAuditStatus(), callbacks.loadOverview()];
  if (plan.brainSearchQuery) tasks.push(callbacks.refreshBrainSearch(plan.brainSearchQuery));
  if (plan.legacySearchQuery) tasks.push(callbacks.refreshLegacySearch(plan.legacySearchQuery));
  return Promise.allSettled(tasks);
}

export function dispatchMemoryModeEvent(
  mode: MemoryAutoMode,
  applyMode: (mode: MemoryAutoMode) => void,
  refreshAllTruth: () => Promise<unknown>,
): void {
  applyMode(mode);
  void refreshAllTruth();
}

export function dispatchMemoryWriteEvent<T extends { id: string }>(
  entry: (Partial<T> & { id: string }) | null,
  applyEntry: (entry: (Partial<T> & { id: string }) | null) => void,
  refreshAllTruth: () => Promise<unknown>,
): void {
  applyEntry(entry);
  void refreshAllTruth();
}

export function applyAutoWriteEvent<T extends { id: string }>(
  rows: readonly T[],
  entry: Partial<T> & { id: string } | null,
  maxRows = MEMORY_AUDIT_REQUEST_LIMIT,
): T[] {
  if (!entry) return [...rows];
  const index = rows.findIndex((row) => row.id === entry.id);
  if (index >= 0) {
    const next = [...rows];
    next[index] = { ...next[index], ...entry };
    return next;
  }
  return [entry as T, ...rows].slice(0, maxRows);
}

export interface MemoryRecordIdentity {
  surface?: string;
  id?: string;
  scope?: string;
  key?: string;
  index?: number;
  claim?: string;
  target?: string;
  source?: string;
  workspaceDir?: string;
  fullText?: string;
  aliases?: readonly string[];
}

function normalizeToken(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeNativePath(value: unknown): string {
  const raw = String(value ?? '').trim();
  const hadUncPrefix = /^[/\\]{2}/.test(raw) || /^file:\/\/[^/]/i.test(raw);
  let out = raw.replace(/^file:\/+/i, '').replace(/\\/g, '/');
  out = out.replace(/\/{2,}/g, '/').replace(/\/$/, '');
  if (/^\/[a-z]:\//i.test(out)) out = out.slice(1);
  if (hadUncPrefix) out = `//${out.replace(/^\/+/, '')}`;
  if (/^[a-z]:\//i.test(out) || hadUncPrefix) out = out.toLowerCase();
  return out;
}

function looksLikeNativePath(value: string): boolean {
  return /^file:\//i.test(value) || /^[a-z]:[\\/]/i.test(value) || /^[/\\]{2}/.test(value) || value.startsWith('/');
}

function normalizeCoreText(value: unknown): string {
  return String(value ?? '')
    .replace(/^\s*-\s+/, '')
    .replace(/^\((?:[0-9][0-9\-:TZ ]*)\)\s+/, '')
    .replace(/^\[[a-z]+\]\s+/i, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function stableTextHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function addAlias(out: Set<string>, prefix: string, value: unknown): void {
  const normalized = normalizeToken(value);
  if (normalized) out.add(`record:${prefix}:${normalized}`);
}

function addPathAlias(out: Set<string>, value: unknown): void {
  const normalized = normalizeNativePath(value);
  if (normalized) out.add(`record:path:${normalized}`);
}

function addTextAlias(out: Set<string>, value: unknown): void {
  const normalized = normalizeCoreText(value);
  if (normalized) out.add(`record:text:${stableTextHash(normalized)}`);
}

   
                                                                                
                                                                        
   
export function canonicalRecordActionKeys(identity: MemoryRecordIdentity): string[] {
  const out = new Set<string>();
  const surface = normalizeToken(identity.surface) || 'unknown';
  const workspace = normalizeNativePath(identity.workspaceDir);

  addAlias(out, 'id', identity.id);
  if (identity.scope && identity.key) {
    addAlias(out, 'kv', `${identity.scope}:${identity.key}`);
  }

  const entryMatch = String(identity.key || '').trim().match(/^entry\s+([1-9]\d*)$/i);
  const coreIndex = Number.isInteger(identity.index) && Number(identity.index) >= 1
    ? Number(identity.index)
    : entryMatch
      ? Number(entryMatch[1])
      : null;
  if (coreIndex != null) addAlias(out, 'core-index', `${workspace || '_active_'}:${coreIndex}`);

  const target = String(identity.target || '').trim();
  if (target) {
    const kvTarget = target.match(/^(user|project|local):(.+)$/i);
    if (kvTarget) addAlias(out, 'kv', `${kvTarget[1]}:${kvTarget[2]}`);
    else if (looksLikeNativePath(target)) addPathAlias(out, target);
    else if (/^[\w.:-]{1,240}$/.test(target)) addAlias(out, 'id', target);
    else addTextAlias(out, target);
  }

  if (identity.source) {
    if (looksLikeNativePath(identity.source)) addPathAlias(out, identity.source);
    else addAlias(out, 'source', identity.source);
  }
  for (const alias of identity.aliases || []) {
    if (looksLikeNativePath(alias)) addPathAlias(out, alias);
    else addAlias(out, 'id', alias);
  }

  if (identity.fullText) addTextAlias(out, identity.fullText);
  if (surface === 'core' || out.size === 0) addTextAlias(out, identity.claim);
  if (out.size === 0) addAlias(out, 'fallback', `${surface}:${identity.claim || identity.key || 'unknown'}`);
  return [...out].sort();
}

export function recordIdentitiesOverlap(a: MemoryRecordIdentity, b: MemoryRecordIdentity): boolean {
  const left = new Set(canonicalRecordActionKeys(a));
  return canonicalRecordActionKeys(b).some((key) => left.has(key));
}

export function canonicalModeActionKey(): string {
  return MODE_ACTION_KEY;
}

export function canonicalCaptureActionKey(): string {
  return 'capture:now';
}

                                                                               
                                                                      
export function canonicalPromoteActionKey(identity: MemoryRecordIdentity): string {
  return canonicalRecordActionKeys(identity)[0];
}

export function canonicalPinActionKey(identity: MemoryRecordIdentity): string {
  return canonicalRecordActionKeys(identity)[0];
}

export function canonicalUndoActionKey(id: string): string {
  return canonicalRecordActionKeys({ surface: 'auto', id })[0];
}

export function normalizeActionKeys(keys: string | readonly string[]): string[] {
  const input = typeof keys === 'string' ? [keys] : keys;
  return [...new Set(input.map((key) => String(key || '').trim()).filter(Boolean))].sort();
}

export function tryBeginActionKeys(
  locks: ReadonlySet<string>,
  keys: string | readonly string[],
): { ok: boolean; next: Set<string>; keys: string[] } {
  const normalized = normalizeActionKeys(keys);
  if (normalized.length === 0 || normalized.some((key) => locks.has(key))) {
    return { ok: false, next: locks instanceof Set ? locks : new Set(locks), keys: normalized };
  }
  const next = new Set(locks);
  for (const key of normalized) next.add(key);
  return { ok: true, next, keys: normalized };
}

export function endActionKeys(locks: ReadonlySet<string>, keys: string | readonly string[]): Set<string> {
  const normalized = normalizeActionKeys(keys);
  if (!normalized.some((key) => locks.has(key))) return locks instanceof Set ? locks : new Set(locks);
  const next = new Set(locks);
  for (const key of normalized) next.delete(key);
  return next;
}

export function actionKeysBusy(locks: ReadonlySet<string>, keys: string | readonly string[]): boolean {
  return normalizeActionKeys(keys).some((key) => locks.has(key));
}

                                                        
export function tryBeginLock(locks: Set<string>, key: string): { ok: boolean; next: Set<string> } {
  const result = tryBeginActionKeys(locks, key);
  return { ok: result.ok, next: result.next };
}

export function endLock(locks: Set<string>, key: string): Set<string> {
  return endActionKeys(locks, key);
}

export function lockInFlight(locks: Set<string>, key: string): boolean {
  return actionKeysBusy(locks, key);
}

export const REQUIRED_BRAIN_METHODS = [
  'centerOverview',
  'centerSearch',
  'autoStatus',
  'listAutoWrites',
  'setAutoMode',
  'undoAutoWrite',
  'captureNow',
  'brainSearch',
  'promote',
  'pin',
  'onAutoModeChanged',
  'onAutoWritesChanged',
  'brainCapabilities',
] as const;

export const BRAIN_CONTRACT_VERSION = 1;
export const REQUIRED_BRAIN_HANDLER_CAPABILITIES = [
  'memory:autoStatus',
  'memory:setAutoMode',
  'memory:listAutoWrites',
  'memory:undoAutoWrite',
  'memory:captureNow',
  'memory:brainSearch',
  'memory:promote',
  'memory:pin',
] as const;

export const REQUIRED_BRAIN_EVENT_CAPABILITIES = [
  'memory:auto-mode-changed',
  'memory:auto-writes-changed',
] as const;

export const REQUIRED_BRAIN_HOST_CAPABILITIES = [
  ...REQUIRED_BRAIN_HANDLER_CAPABILITIES,
  ...REQUIRED_BRAIN_EVENT_CAPABILITIES,
] as const;

export interface MemoryBrainCapabilityManifest {
  version: number;
  capabilities: string[];
}

export function validateBrainCapabilityManifest(raw: unknown): MemoryBrainCapabilityManifest | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (value.version !== BRAIN_CONTRACT_VERSION || !Array.isArray(value.capabilities)) return null;
  if (!value.capabilities.every((item) => typeof item === 'string' && item.length > 0)) return null;
  const available = new Set(value.capabilities);
  if (!REQUIRED_BRAIN_HOST_CAPABILITIES.every((channel) => available.has(channel))) return null;
  return { version: BRAIN_CONTRACT_VERSION, capabilities: [...available] };
}

export type BrainApiShape = Partial<Record<(typeof REQUIRED_BRAIN_METHODS)[number], unknown>> & {
  getAutoWrites?: unknown;
};

export function isBrainContractComplete(api: BrainApiShape | null | undefined): boolean {
  return !!api && REQUIRED_BRAIN_METHODS.every((name) => typeof api[name] === 'function');
}

export function brainContractReady(input: {
  api: BrainApiShape | null | undefined;
  capabilities: unknown;
  statusLoaded: boolean;
  auditLoaded: boolean;
}): boolean {
  return (
    isBrainContractComplete(input.api) &&
    validateBrainCapabilityManifest(input.capabilities) != null &&
    input.statusLoaded &&
    input.auditLoaded
  );
}

export interface ValidatedAutoWriteChange {
  id: string;
  ts: number;
  sessionId: string;
  workspaceDir: string;
  hook: 'turn-end' | 'pre-compact' | 'session-end' | 'manual';
  surface: 'core' | 'kv' | 'episode';
  target: string;
  claim: string;
  category?: string;
  undoneAt?: number;
  pinned?: boolean;
  promoted?: boolean;
  promotedAt?: number;
  promotedLine?: string;
}

export function validateAutoModePayload(raw: unknown): MemoryAutoMode | null {
  return raw === 'on' || raw === 'episodes' || raw === 'off' ? raw : null;
}

function optionalFiniteNumber(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value));
}

function optionalBoolean(value: unknown): boolean {
  return value === undefined || typeof value === 'boolean';
}

function optionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

export function validateAutoWriteChangePayload(
  raw: unknown,
): { ok: true; entry: ValidatedAutoWriteChange | null } | { ok: false } {
  if (raw === null) return { ok: true, entry: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false };
  const value = raw as Record<string, unknown>;
  const hooks = new Set(['turn-end', 'pre-compact', 'session-end', 'manual']);
  const surfaces = new Set(['core', 'kv', 'episode']);
  if (typeof value.id !== 'string' || !value.id.trim()) return { ok: false };
  if (typeof value.ts !== 'number' || !Number.isFinite(value.ts)) return { ok: false };
  if (typeof value.sessionId !== 'string') return { ok: false };
  if (typeof value.workspaceDir !== 'string') return { ok: false };
  if (typeof value.hook !== 'string' || !hooks.has(value.hook)) return { ok: false };
  if (typeof value.surface !== 'string' || !surfaces.has(value.surface)) return { ok: false };
  if (typeof value.target !== 'string' || !value.target.trim()) return { ok: false };
  if (typeof value.claim !== 'string' || !value.claim.trim()) return { ok: false };
  if (!optionalString(value.category) || !optionalString(value.promotedLine)) return { ok: false };
  if (!optionalFiniteNumber(value.undoneAt) || !optionalFiniteNumber(value.promotedAt)) return { ok: false };
  if (!optionalBoolean(value.pinned) || !optionalBoolean(value.promoted)) return { ok: false };
  return { ok: true, entry: raw as ValidatedAutoWriteChange };
}

export interface CounterInput {
  writes24h?: number;
  undone24h?: number;
  auditCount?: number;
  sampleSize?: number;
  allowRowDerive?: boolean;
  rowWrites24h?: number;
  rowUndone24h?: number;
}

export interface CounterView {
  writes24h: number | null;
  undone24h: number | null;
  known: boolean;
  labelWrites: string;
  labelUndone: string;
}

export function resolveHonestCounters(input: CounterInput): CounterView {
  const hasWrites = typeof input.writes24h === 'number' && Number.isFinite(input.writes24h);
  const hasUndone = typeof input.undone24h === 'number' && Number.isFinite(input.undone24h);
  let writes: number | null = hasWrites ? Math.max(0, input.writes24h as number) : null;
  let undone: number | null = hasUndone ? Math.max(0, input.undone24h as number) : null;
  if (input.allowRowDerive) {
    if (writes == null && typeof input.rowWrites24h === 'number') writes = Math.max(0, input.rowWrites24h);
    if (undone == null && typeof input.rowUndone24h === 'number') undone = Math.max(0, input.rowUndone24h);
  }
  const known = writes != null && undone != null;
  return {
    writes24h: writes,
    undone24h: undone,
    known,
    labelWrites: writes == null ? 'writes unknown' : `${writes} write${writes === 1 ? '' : 's'} / 24h`,
    labelUndone: undone == null ? 'undone unknown' : `${undone} undone / 24h`,
  };
}

                                                                           
export function parseBoundedInteger(raw: unknown, fallback: number, min: number, max: number): number {
  let value: number | null = null;
  if (typeof raw === 'number' && Number.isSafeInteger(raw)) value = raw;
  else if (typeof raw === 'string' && /^[+-]?\d+$/.test(raw.trim())) value = Number(raw.trim());
  if (value == null || !Number.isSafeInteger(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export const MEMORY_CENTER_A11Y = {
  captureNow: 'Capture now',
  promote: 'Promote to core memory',
  alreadyPromoted: 'Already promoted to core memory',
  undo: 'Undo this auto-write',
  brainSearch: 'Search the second brain',
  brainAsk: 'Ask the second brain',
  coreEvict: 'Evict this core memory entry',
  coreEdit: 'Edit this core memory entry',
  kvDelete: 'Delete this key-value entry',
  legacySearch: 'Search all memory surfaces',
  legacySearchSubmit: 'Run memory search',
  scopeFilter: (scope: string) => `Filter key-value by ${scope} scope`,
} as const;

export interface MemoryActionControlState {
  ariaLabel: string;
  ariaBusy: boolean;
  ariaBusyBound: true;
  disabled: boolean;
  focusRing: true;
  needsBusy: true;
}

export function memoryActionControlState(ariaLabel: string, busy: boolean): MemoryActionControlState {
  return {
    ariaLabel,
    ariaBusy: !!busy,
    ariaBusyBound: true,
    disabled: !!busy,
    focusRing: true,
    needsBusy: true,
  };
}

export function a11yControlOk(control: {
  ariaLabel?: string | null;
  focusRing?: boolean;
  ariaBusyBound?: boolean;
  needsBusy?: boolean;
}): boolean {
  if (!control.ariaLabel || !control.ariaLabel.trim()) return false;
  if (control.focusRing !== true) return false;
  if (control.needsBusy && control.ariaBusyBound !== true) return false;
  return true;
}

                                                                         
export function focusRecoveryIndex(removedIndex: number, countBefore: number): number | null {
  if (!Number.isInteger(removedIndex) || !Number.isInteger(countBefore) || countBefore <= 1) return null;
  return Math.min(Math.max(0, removedIndex), countBefore - 2);
}

export function mutationBusyEndsBeforeRefresh(events: Array<'begin' | 'end' | 'refresh'>): boolean {
  let busy = false;
  let sawEnd = false;
  for (const event of events) {
    if (event === 'begin') busy = true;
    if (event === 'end') {
      busy = false;
      sawEnd = true;
    }
    if (event === 'refresh' && busy) return false;
  }
  return sawEnd;
}

export function pinFailsClosedWhenHostMissing(hostPin: unknown): boolean {
  return typeof hostPin !== 'function';
}
