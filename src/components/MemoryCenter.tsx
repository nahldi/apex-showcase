   
                                                                             
                                                                 
                                                                           
                                                                         
                                                                             
                                                                         
                                                           
   
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowUpRight, BookOpen, Brain, Check, Database, Loader2, Pencil, Pin, Search, Sparkles, Trash2, Undo2, Zap } from 'lucide-react';
import type {
  BrainSearchHit,
  MemoryAutoMode,
  MemoryAutoStatus,
  MemoryAutoWrite,
  MemoryCenterOverview,
  MemoryPinPayload,
  MemoryPromotePayload,
  MemoryScopeName,
  MemorySearchHit,
} from '../types';
import { usePrompt } from '../lib/useNativePrompt';
import { Button, cn, focusRing } from './ui';
import {
  actionKeysBusy,
  applyAutoWriteEvent,
  beginMemoryRequest,
  brainContractReady,
  commitMemoryRequestIfCurrent,
  canonicalCaptureActionKey,
  canonicalModeActionKey,
  canonicalRecordActionKeys,
  createMemoryRequestOrder,
  dispatchMemoryModeEvent,
  dispatchMemoryTruthRefresh,
  dispatchMemoryWriteEvent,
  endActionKeys,
  focusRecoveryIndex,
  isMemoryRequestCurrent,
  memoryActionControlState,
  MEMORY_AUDIT_REQUEST_LIMIT,
  MEMORY_CENTER_A11Y,
  recordIdentitiesOverlap,
  resolveBrainReadinessAfterLoad,
  resolveHonestCounters,
  shouldApplySearchResult,
  shouldClearForegroundSearch,
  tryBeginActionKeys,
} from '../lib/memoryCenterState';

export type MemoryCenterTab = 'brain' | 'core' | 'kv' | 'episodes' | 'search';

                                                                            
                                                                                
function isMissingHandler(e: unknown): boolean {
  return /No handler registered/i.test(e instanceof Error ? e.message : String(e));
}

const AUTO_MODES: Array<{ id: MemoryAutoMode; label: string; hint: string }> = [
  { id: 'on', label: 'On', hint: 'Host hooks write gated core lines + episodes automatically' },
  { id: 'episodes', label: 'Episodes only', hint: 'Hooks record episodes; core lines stay manual' },
  { id: 'off', label: 'Off', hint: 'No automatic writeback; memory tools only' },
];

function relTime(ts: number): string {
  const d = Date.now() - ts;
  const m = Math.floor(d / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toISOString().slice(0, 10);
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

                                                              
function isPromoted(row: { promoted?: boolean; promotedAt?: number } | null | undefined): boolean {
  if (!row) return false;
  return !!row.promoted || typeof row.promotedAt === 'number';
}

function hasApi(fn: unknown): fn is (...args: any[]) => any {
  return typeof fn === 'function';
}

                                                                         
function SurfaceChip({ surface, scope }: { surface: 'core' | 'kv' | 'episode'; scope?: MemoryScopeName }) {
  const label = surface === 'core' ? 'core' : surface === 'episode' ? 'episode' : `kv/${scope || '?'}`;
  const cls =
    surface === 'core'
      ? 'bg-accent/15 text-accent border-accent/30'
      : surface === 'episode'
        ? 'bg-info/10 text-info border-info/30'
        : 'bg-bg-input text-text-secondary border-border-subtle';
  return (
    <span className={`shrink-0 px-1.5 py-px rounded-full border text-[9px] uppercase tracking-wider font-semibold ${cls}`}>
      {label}
    </span>
  );
}

const SCOPE_FILTERS: Array<MemoryScopeName | 'all'> = ['all', 'user', 'project', 'local'];

interface Props {
  tab: MemoryCenterTab;
                                                                         
  nonce: number;
  onErr: (msg: string | null) => void;
  onNotice: (msg: string) => void;
}

export function MemoryCenterBody({ tab, nonce, onErr, onNotice }: Props) {
  const ask = usePrompt();
  const [ov, setOv] = useState<MemoryCenterOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [scopeFilter, setScopeFilter] = useState<MemoryScopeName | 'all'>('all');
                      
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<MemorySearchHit[] | null>(null);
  const queryRef = useRef('');
  queryRef.current = query;
                                                                        
  const requestOrderRef = useRef(createMemoryRequestOrder());
                                                                              
                                                                           
                                                           
  const [brainReady, setBrainReady] = useState<boolean | null>(null);
  const [brainLoadError, setBrainLoadError] = useState<string | null>(null);
  const [autoStatus, setAutoStatus] = useState<MemoryAutoStatus | null>(null);
  const [autoWrites, setAutoWrites] = useState<MemoryAutoWrite[]>([]);
                                                                       
                                                                                   
  const [auditKnown, setAuditKnown] = useState(false);
                                                                                
                                                                            
                                                     
  const [actionKeys, setActionKeys] = useState<Set<string>>(() => new Set());
  const actionKeysRef = useRef<Set<string>>(new Set());
  const [bq, setBq] = useState('');
  const bqRef = useRef('');
  bqRef.current = bq;
  const [bSearching, setBSearching] = useState(false);
  const [bHits, setBHits] = useState<BrainSearchHit[] | null>(null);
  const brainSearchForegroundRef = useRef(0);
  const legacySearchForegroundRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const actionInFlight = useCallback(
    (keys: string | readonly string[]) => actionKeysBusy(actionKeys, keys),
    [actionKeys],
  );
  const tryBeginAction = useCallback((keys: string | readonly string[]): string[] | null => {
    const result = tryBeginActionKeys(actionKeysRef.current, keys);
    if (!result.ok) return null;
    actionKeysRef.current = result.next;
    setActionKeys(result.next);
    return result.keys;
  }, []);
  const endAction = useCallback((keys: string | readonly string[]) => {
    const next = endActionKeys(actionKeysRef.current, keys);
    if (next === actionKeysRef.current) return;
    actionKeysRef.current = next;
    setActionKeys(next);
  }, []);

  async function refresh() {
    const seq = beginMemoryRequest(requestOrderRef.current, 'overview');
    setLoading(true);
    try {
      const next = await window.api.memory.centerOverview();
      commitMemoryRequestIfCurrent(requestOrderRef.current, 'overview', seq, mountedRef.current, () => {
        setOv(next);
        onErr(null);
      });
    } catch (e) {
      commitMemoryRequestIfCurrent(requestOrderRef.current, 'overview', seq, mountedRef.current, () => {
        onErr(errText(e));
      });
    } finally {
      if (isMemoryRequestCurrent(requestOrderRef.current, 'overview', seq) && mountedRef.current) setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  function normalizeAutoStatus(
    status: MemoryAutoStatus,
    rows?: MemoryAutoWrite[],
    opts?: { allowRowDerive?: boolean },
  ): MemoryAutoStatus {
                                                                            
                                                              
    let lastRunTs = typeof status.lastRunTs === 'number' ? status.lastRunTs : undefined;
    let lastHook = status.lastHook;
    if ((lastRunTs == null || !lastHook) && status.lastRuns) {
      for (const [hook, row] of Object.entries(status.lastRuns)) {
        if (row && typeof row.ts === 'number' && (lastRunTs == null || row.ts > lastRunTs)) {
          lastRunTs = row.ts;
          lastHook = hook as MemoryAutoStatus['lastHook'];
        }
      }
    }
                                                                          
                                                        
    let rowWrites: number | undefined;
    let rowUndone: number | undefined;
    if (opts?.allowRowDerive && rows) {
      const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
      rowWrites = rows.filter((w) => w.ts >= dayAgo).length;
      rowUndone = rows.filter((w) => w.undoneAt && w.undoneAt >= dayAgo).length;
    }
    const honest = resolveHonestCounters({
      writes24h: status.writes24h,
      undone24h: status.undone24h,
      auditCount: status.auditCount,
      sampleSize: rows?.length,
      allowRowDerive: !!opts?.allowRowDerive,
      rowWrites24h: rowWrites,
      rowUndone24h: rowUndone,
    });
    return {
      ...status,
      lastRunTs,
      lastHook,
      writes24h: honest.writes24h == null ? undefined : honest.writes24h,
      undone24h: honest.undone24h == null ? undefined : honest.undone24h,
    };
  }

  async function loadBrain() {
    const seq = beginMemoryRequest(requestOrderRef.current, 'brain');
    const mem = window.api?.memory;
    if (!mem) {
      commitMemoryRequestIfCurrent(requestOrderRef.current, 'brain', seq, mountedRef.current, () => {
        setBrainReady(false);
        setBrainLoadError(null);
        setAutoStatus(null);
        setAutoWrites([]);
        setAuditKnown(false);
      });
      return;
    }
    const capabilitiesApi = mem.brainCapabilities;
    const statusApi = mem.autoStatus;
    const listApi = mem.listAutoWrites;
    const legacyListApi = mem.getAutoWrites;
    const hasStatus = hasApi(statusApi);
    const hasList = hasApi(listApi);
    const hasGet = hasApi(legacyListApi);
    if (!hasApi(capabilitiesApi) && !hasStatus && !hasList && !hasGet) {
      commitMemoryRequestIfCurrent(requestOrderRef.current, 'brain', seq, mountedRef.current, () => {
        setBrainReady(false);
        setBrainLoadError(null);
        setAutoStatus(null);
        setAutoWrites([]);
        setAuditKnown(false);
      });
      return;
    }

    let capabilities: unknown = null;
    let capabilitiesError: unknown = null;
    if (hasApi(capabilitiesApi)) {
      try {
        capabilities = await capabilitiesApi();
      } catch (e) {
        if (!isMissingHandler(e)) capabilitiesError = e;
      }
    }

    let status: MemoryAutoStatus | null = null;
    let statusMissing = false;
    let statusError: unknown = null;
    if (hasStatus) {
      try {
        status = await statusApi();
      } catch (e) {
        if (isMissingHandler(e)) statusMissing = true;
        else statusError = e;
      }
    } else {
      statusMissing = true;
    }

    let rows: MemoryAutoWrite[] | undefined;
    let auditLoaded = false;
    let listMissing = false;
    let listError: unknown = null;
    if (hasList) {
      try {
        const listed = await listApi(MEMORY_AUDIT_REQUEST_LIMIT);
        if (Array.isArray(listed)) {
          rows = listed;
          auditLoaded = true;
        } else {
          listError = new Error('memory:listAutoWrites returned an invalid payload');
        }
      } catch (e) {
        if (isMissingHandler(e)) listMissing = true;
        else listError = e;
      }
    }
                                                                           
                                                                              
    if (rows === undefined && !hasList && hasGet) {
      try {
        const legacy = await legacyListApi(MEMORY_AUDIT_REQUEST_LIMIT);
        rows = Array.isArray(legacy?.writes) ? legacy.writes : [];
      } catch (e2) {
        if (isMissingHandler(e2)) listMissing = true;
        else listError = e2;
      }
    }

    const transientError = statusError || listError || capabilitiesError;
    commitMemoryRequestIfCurrent(requestOrderRef.current, 'brain', seq, mountedRef.current, () => {
      if (rows) setAutoWrites(rows);
      const ready = brainContractReady({
        api: mem,
        capabilities,
        statusLoaded: status != null && !statusMissing && !statusError,
        auditLoaded: auditLoaded && !listMissing && !listError,
      });
      setBrainReady((previousReady) =>
        resolveBrainReadinessAfterLoad(previousReady, ready, transientError != null),
      );
      setBrainLoadError(transientError ? errText(transientError) : null);

      if (status) {
        const mainHasCounters =
          typeof status.writes24h === 'number' && typeof status.undone24h === 'number';
                                                                                  
                                                                                  
        const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
        const oldestTs = rows?.reduce((min, row) => Math.min(min, row.ts), Number.POSITIVE_INFINITY);
        const canDerive =
          !mainHasCounters &&
          auditLoaded &&
          Array.isArray(rows) &&
          typeof status.auditCount === 'number' &&
          status.auditCount === rows.length &&
          (rows.length === 0 || (Number.isFinite(oldestTs) && (oldestTs as number) <= dayAgo));
        const normalized = normalizeAutoStatus(status, canDerive ? rows : undefined, {
          allowRowDerive: canDerive,
        });
        setAuditKnown(
          typeof normalized.writes24h === 'number' && typeof normalized.undone24h === 'number',
        );
        setAutoStatus(normalized);
      } else {
        setAutoStatus(null);
        setAuditKnown(false);
      }
                                                                             
                                                                               
      onErr(transientError ? errText(transientError) : null);
    });
  }

                                                                         
  async function refreshAllMemoryTruth() {
    await dispatchMemoryTruthRefresh(bqRef.current, queryRef.current, {
      loadAuditStatus: loadBrain,
      loadOverview: refresh,
      refreshBrainSearch: (query) => runBrainSearch(true, query),
      refreshLegacySearch: (query) => runSearch(true, query),
    });
  }

  useEffect(() => {
    if (tab === 'brain') void loadBrain();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, nonce]);

                                                                                
                                                                             
  useEffect(() => {
    const mem = window.api?.memory;
    if (!mem) return;
    const unsubs: Array<() => void> = [];
    try {
      const onModeChanged = mem.onAutoModeChanged;
      if (hasApi(onModeChanged)) {
        unsubs.push(
          onModeChanged((mode: MemoryAutoMode) => {
            if (!mountedRef.current) return;
                                                                                 
                                                                                 
                                                 
            dispatchMemoryModeEvent(
              mode,
              (nextMode) => setAutoStatus((s) => (s ? { ...s, mode: nextMode } : { mode: nextMode })),
              refreshAllMemoryTruth,
            );
          }),
        );
      }
      const onWritesChanged = mem.onAutoWritesChanged;
      if (hasApi(onWritesChanged)) {
        unsubs.push(
          onWritesChanged((entry: MemoryAutoWrite | null) => {
            if (!mountedRef.current) return;
                                                                                 
                                                                                
            dispatchMemoryWriteEvent<MemoryAutoWrite>(
              entry,
              (nextEntry) => setAutoWrites((prev) => applyAutoWriteEvent(prev, nextEntry)),
              refreshAllMemoryTruth,
            );
          }),
        );
      }
    } catch {
                                                                         
    }
    return () => {
      for (const u of unsubs) {
        try {
          u();
        } catch {
                      
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, nonce]);

                                                                            
                                                                              
  function engineMissing(e: unknown): boolean {
    if (!isMissingHandler(e)) return false;
    setBrainReady(false);
    onNotice('The auto-writeback engine has not landed in this build yet.');
    return true;
  }

  function autoWriteIdentity(row: MemoryAutoWrite) {
    return {
      surface: 'auto',
      id: row.id,
      target: row.target,
      claim: row.claim,
      workspaceDir: row.workspaceDir,
    };
  }

  function searchHitIdentity(row: BrainSearchHit, workspaceDir?: string) {
    return {
      surface: row.surface,
      id: row.id,
      scope: row.scope,
      key: row.key,
      claim: row.snippet,
      fullText: row.fullText,
      source: row.source,
      workspaceDir,
    };
  }

  function actionBusy(keys: string | readonly string[]): boolean {
    return actionInFlight(keys);
  }

  async function setAutoModeSafe(mode: MemoryAutoMode) {
    if (autoStatus?.mode === mode) return;
    const setMode = window.api?.memory?.setAutoMode;
    if (!hasApi(setMode)) {
      setBrainReady(false);
      onNotice('The auto-writeback engine has not landed in this build yet.');
      return;
    }
                                                                      
    const key = canonicalModeActionKey();
    const lockKeys = tryBeginAction(key);
    if (!lockKeys) return;
    try {
      const r = await setMode(mode);
      if (!r.ok) onErr(r.error || 'Mode change failed.');
      else {
        setAutoStatus((s) =>
          s
            ? { ...s, mode: r.mode || mode, coreWritesEnabled: r.coreWritesEnabled ?? s.coreWritesEnabled }
            : { mode: r.mode || mode, coreWritesEnabled: r.coreWritesEnabled },
        );
        onNotice(`Auto-writeback: ${AUTO_MODES.find((m) => m.id === mode)?.label || mode}.`);
        endAction(lockKeys);
        void refreshAllMemoryTruth();
        return;
      }
    } catch (e) {
      if (!engineMissing(e)) onErr(errText(e));
    } finally {
      endAction(lockKeys);
    }
  }

  async function captureNowAct() {
    const captureNow = window.api?.memory?.captureNow;
    if (!hasApi(captureNow)) {
      setBrainReady(false);
      onNotice('The auto-writeback engine has not landed in this build yet.');
      return;
    }
    const key = canonicalCaptureActionKey();
    const lockKeys = tryBeginAction(key);
    if (!lockKeys) return;
    try {
      const r = await captureNow();
      if (!r.ok && r.reason !== 'disabled' && r.reason !== 'privacy') {
        onErr(r.error || r.reason || 'Capture failed.');
      } else {
        const n = typeof r.writes === 'number' ? r.writes : 0;
        onNotice(
          r.reason === 'disabled'
            ? 'Auto-writeback is off.'
            : r.reason === 'privacy'
              ? 'Memory privacy is enabled - capture skipped.'
              : n > 0
                ? `Captured ${n} ${n === 1 ? 'entry' : 'entries'}.`
                : 'Capture ran - nothing new to write.',
        );
                                                                       
        endAction(lockKeys);
        void refreshAllMemoryTruth();
        return;
      }
    } catch (e) {
      if (!engineMissing(e)) onErr(errText(e));
    } finally {
      endAction(lockKeys);
    }
  }

  async function undoWrite(w: MemoryAutoWrite, rowIndex: number, countBefore: number) {
    const undoAutoWrite = window.api?.memory?.undoAutoWrite;
    if (!hasApi(undoAutoWrite)) {
      setBrainReady(false);
      onErr('Undo is not available in this build.');
      return;
    }
    const keys = canonicalRecordActionKeys(autoWriteIdentity(w));
    const lockKeys = tryBeginAction(keys);
    if (!lockKeys) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    try {
      const r = await undoAutoWrite(w.id);
      if (!r.ok) onErr(r.error || 'Undo failed.');
      else {
        setAutoWrites((prev) =>
          prev.map((row) => (row.id === w.id ? { ...row, undoneAt: Date.now() } : row)),
        );
        onNotice('Auto-write undone.');
        endAction(lockKeys);
        restoreMemoryActionFocus('brain', focusRecoveryIndex(rowIndex, countBefore), previous);
        void refreshAllMemoryTruth();
        return;
      }
    } catch (e) {
      if (!engineMissing(e)) onErr(errText(e));
    } finally {
      endAction(lockKeys);
    }
  }

  async function promoteEntry(payload: MemoryPromotePayload) {
    const promote = window.api?.memory?.promote;
    if (!hasApi(promote)) {
      setBrainReady(false);
      onErr('Promote-to-core is not available in this build.');
      return;
    }
    const keys = canonicalRecordActionKeys(payload);
    const lockKeys = tryBeginAction(keys);
    if (!lockKeys) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusIndexRaw = previous?.dataset.memoryActionIndex;
    const focusIndex = focusIndexRaw != null && /^\d+$/.test(focusIndexRaw) ? Number(focusIndexRaw) : null;
    try {
      const r = await promote(payload);
      if (!r.ok) onErr(r.error || 'Promote failed.');
      else {
        const promotedAt = r.promotedAt || Date.now();
                                                                            
        setAutoWrites((prev) =>
          prev.map((row) =>
            recordIdentitiesOverlap(payload, autoWriteIdentity(row))
                ? {
                    ...row,
                    promoted: true,
                    promotedAt,
                    promotedLine: r.line || row.promotedLine,
                  }
                : row,
          ),
        );
        setBHits((prev) =>
          prev
            ? prev.map((hit) =>
                recordIdentitiesOverlap(payload, searchHitIdentity(hit, ov?.core?.workspaceDir))
                  ? { ...hit, promoted: true, promotedAt }
                  : hit,
              )
            : prev,
        );
        onNotice(r.already ? 'Already in core memory.' : 'Promoted to core memory.');
                                                                  
        endAction(lockKeys);
        restoreMemoryActionFocus('brain', focusIndex, previous);
        void refreshAllMemoryTruth();
        return;
      }
    } catch (e) {
                                                                                            
      if (isMissingHandler(e)) {
        setBrainReady(false);
        onErr('Promote-to-core is not available in this build.');
      } else {
        onErr(errText(e));
      }
    } finally {
      endAction(lockKeys);
    }
  }

  async function pinEntry(payload: MemoryPinPayload) {
                                                
    const pin = window.api?.memory?.pin;
    if (!hasApi(pin)) {
      setBrainReady(false);
      onErr('Pin is not available in this build.');
      return;
    }
    const keys = canonicalRecordActionKeys(payload);
    const lockKeys = tryBeginAction(keys);
    if (!lockKeys) return;
    try {
      const r = await pin(payload);
      if (!r.ok) onErr(r.error || 'Pin failed.');
      else {
        const nextPinned = typeof r.pinned === 'boolean' ? r.pinned : payload.pinned;
                                                                         
        setAutoWrites((prev) =>
          prev.map((row) =>
            recordIdentitiesOverlap(payload, autoWriteIdentity(row))
              ? { ...row, pinned: nextPinned }
              : row,
          ),
        );
        setBHits((prev) =>
          prev
            ? prev.map((hit) =>
                recordIdentitiesOverlap(payload, searchHitIdentity(hit, ov?.core?.workspaceDir))
                  ? { ...hit, pinned: nextPinned }
                  : hit,
              )
            : prev,
        );
        onNotice(nextPinned ? 'Pinned (kept out of eviction).' : 'Unpinned.');
        endAction(lockKeys);
        void refreshAllMemoryTruth();
        return;
      }
    } catch (e) {
                                                                                  
      if (isMissingHandler(e)) {
        setBrainReady(false);
        onErr('Pin is not available in this build.');
      } else {
        onErr(errText(e));
      }
    } finally {
      endAction(lockKeys);
    }
  }

                                                                        
                                                               
                                                                             
                                                                                  
  async function runBrainSearch(rerun = false, queryOverride?: string) {
    const q = (queryOverride ?? bqRef.current).trim();
    if (!q) return;
                                                                                                   
    if (!rerun && bSearching) return;
    const seq = beginMemoryRequest(requestOrderRef.current, 'brainSearch');
    const isBackground = !!rerun && queryOverride != null;
    const foregroundToken = isBackground ? null : ++brainSearchForegroundRef.current;
    if (!isBackground) setBSearching(true);
    try {
      let hitsOut: BrainSearchHit[];
      const brainSearch = window.api?.memory?.brainSearch;
      if (!hasApi(brainSearch)) {
        setBrainReady(false);
        const r = await window.api.memory.centerSearch(q, 15);
        hitsOut = r.hits || [];
      } else {
        try {
          const r = await brainSearch(q, 15);
          hitsOut = r.hits || [];
        } catch (e) {
          if (!isMissingHandler(e)) throw e;
          setBrainReady(false);
          const r = await window.api.memory.centerSearch(q, 15);
          hitsOut = r.hits || [];
        }
      }
                                                                                        
      if (
        !shouldApplySearchResult({
          seq,
          latestSeq: requestOrderRef.current.brainSearch,
          issuedQuery: q,
          currentQuery: bqRef.current,
        })
      ) {
        return;
      }
      if (!mountedRef.current) return;
      setBHits(hitsOut);
      onErr(null);
    } catch (e) {
      if (isMemoryRequestCurrent(requestOrderRef.current, 'brainSearch', seq) && mountedRef.current) {
        onErr(errText(e));
      }
    } finally {
      if (shouldClearForegroundSearch({
        mounted: mountedRef.current,
        isBackground,
        foregroundToken,
        latestForegroundToken: brainSearchForegroundRef.current,
      })) {
        setBSearching(false);
      }
    }
  }

  function restoreMemoryActionFocus(
    scope: 'brain' | 'core' | 'kv',
    preferredIndex: number | null,
    previous: HTMLElement | null,
  ) {
    const restore = () => {
      if (previous?.isConnected && !previous.hasAttribute('disabled')) {
        previous.focus();
        return;
      }
      const root = document.querySelector<HTMLElement>(`[data-memory-focus-scope="${scope}"]`);
      const actionScope = previous?.dataset.memoryActionScope || scope;
      const exact = preferredIndex == null
        ? null
        : root?.querySelector<HTMLElement>(
            `[data-memory-action-scope="${actionScope}"][data-memory-action-index="${preferredIndex}"]:not([disabled])`,
          );
      const fallback = root?.querySelector<HTMLElement>(
        `[data-memory-action-scope="${scope}"]:not([disabled]), input:not([disabled]), button:not([disabled])`,
      );
      (exact || fallback || root)?.focus();
    };
    requestAnimationFrame(() => requestAnimationFrame(restore));
  }

  async function evictCoreByMatch(hit: BrainSearchHit, rowIndex: number, countBefore: number) {
    const identity = searchHitIdentity(hit, ov?.core?.workspaceDir);
    const keys = canonicalRecordActionKeys(identity);
    const lockKeys = tryBeginAction(keys);
    if (!lockKeys) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const match = hit.fullText || hit.snippet;
    const ok = await ask.confirm(`Evict this core-memory entry?\n\n${match.slice(0, 200)}`, {
      okLabel: 'Evict',
      danger: true,
    });
    if (!ok) {
      endAction(lockKeys);
      return;
    }
    try {
      const r = await window.api.memory.coreEdit('evict', { match });
      if (!r.ok) onErr(r.error || 'Evict failed (entry text must uniquely match).');
      else {
        setBHits((prev) => (prev ? prev.filter((_row, index) => index !== rowIndex) : prev));
        onNotice('Evicted 1 core entry.');
        endAction(lockKeys);
        restoreMemoryActionFocus('brain', focusRecoveryIndex(rowIndex, countBefore), previous);
        void refreshAllMemoryTruth();
        return;
      }
    } catch (e) {
      onErr(errText(e));
    } finally {
      endAction(lockKeys);
    }
  }

                                                                                               
  async function runSearch(rerun = false, queryOverride?: string) {
                                                                                   
    const issued = ((queryOverride ?? queryRef.current) || query).trim();
    if (!issued) return;
    const seq = beginMemoryRequest(requestOrderRef.current, 'legacySearch');
    const isBackground = !!rerun && queryOverride != null;
    const foregroundToken = isBackground ? null : ++legacySearchForegroundRef.current;
    if (!isBackground) setSearching(true);
    try {
      const r = await window.api.memory.centerSearch(issued, 15);
      if (
        !shouldApplySearchResult({
          seq,
          latestSeq: requestOrderRef.current.legacySearch,
          issuedQuery: issued,
          currentQuery: queryRef.current || query,
        })
      ) {
        return;
      }
      if (!mountedRef.current) return;
      setHits(r.hits || []);
      onErr(null);
    } catch (e) {
      if (!isMemoryRequestCurrent(requestOrderRef.current, 'legacySearch', seq) || !mountedRef.current) return;
      onErr(errText(e));
    } finally {
      if (shouldClearForegroundSearch({
        mounted: mountedRef.current,
        isBackground,
        foregroundToken,
        latestForegroundToken: legacySearchForegroundRef.current,
      })) {
        setSearching(false);
      }
    }
  }

  async function evictCore(index: number, text: string, rowIndex: number, countBefore: number) {
    const identity = { surface: 'core', index, claim: text, workspaceDir: ov?.core?.workspaceDir };
    const keys = canonicalRecordActionKeys(identity);
    const lockKeys = tryBeginAction(keys);
    if (!lockKeys) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const ok = await ask.confirm(`Evict this core-memory entry?\n\n${text.slice(0, 200)}`, {
      okLabel: 'Evict',
      danger: true,
    });
    if (!ok) {
      endAction(lockKeys);
      return;
    }
    try {
      const r = await window.api.memory.coreEdit('evict', { index });
      if (!r.ok) onErr(r.error || 'Evict failed.');
      else {
        setOv((prev) =>
          prev?.core
            ? { ...prev, core: { ...prev.core, entries: prev.core.entries.filter((entry) => entry.index !== index) } }
            : prev,
        );
        onNotice('Evicted 1 core entry.');
        endAction(lockKeys);
        restoreMemoryActionFocus('core', focusRecoveryIndex(rowIndex, countBefore), previous);
        void refreshAllMemoryTruth();
        return;
      }
    } catch (e) {
      onErr(errText(e));
    } finally {
      endAction(lockKeys);
    }
  }

  async function replaceCore(index: number, text: string, rowIndex: number) {
    const identity = { surface: 'core', index, claim: text, workspaceDir: ov?.core?.workspaceDir };
    const keys = canonicalRecordActionKeys(identity);
    const lockKeys = tryBeginAction(keys);
    if (!lockKeys) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const next = await ask.prompt('Replace this core-memory entry with:', {
      title: 'Edit core memory',
      defaultValue: text,
    });
    if (next == null) {
      endAction(lockKeys);
      return;
    }
    const trimmed = next.trim();
    if (!trimmed || trimmed === text) {
      endAction(lockKeys);
      return;
    }
    try {
      const r = await window.api.memory.coreEdit('replace', { index }, trimmed);
      if (!r.ok) onErr(r.error || 'Replace failed.');
      else {
        setOv((prev) =>
          prev?.core
            ? {
                ...prev,
                core: {
                  ...prev.core,
                  entries: prev.core.entries.map((entry) =>
                    entry.index === index ? { ...entry, text: trimmed } : entry,
                  ),
                },
              }
            : prev,
        );
        onNotice('Core entry updated.');
        endAction(lockKeys);
        restoreMemoryActionFocus('core', rowIndex, previous);
        void refreshAllMemoryTruth();
        return;
      }
    } catch (e) {
      onErr(errText(e));
    } finally {
      endAction(lockKeys);
    }
  }

  async function deleteKv(
    scope: MemoryScopeName,
    key: string,
    rowIndex: number,
    countBefore: number,
    claim?: string,
    source?: string,
  ) {
    const identity = { surface: 'kv', scope, key, claim, source };
    const keys = canonicalRecordActionKeys(identity);
    const lockKeys = tryBeginAction(keys);
    if (!lockKeys) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const ok = await ask.confirm(`Delete ${scope}/${key} from key-value memory?`, {
      okLabel: 'Delete',
      danger: true,
    });
    if (!ok) {
      endAction(lockKeys);
      return;
    }
    try {
      const r = await window.api.memory.kvDelete(scope, key);
      if (!r.ok) onErr(r.error || 'Delete failed.');
      else {
        setOv((prev) =>
          prev
            ? { ...prev, kv: prev.kv.filter((entry) => entry.scope !== scope || entry.key !== key) }
            : prev,
        );
        onNotice(`Deleted ${scope}/${key}.`);
        endAction(lockKeys);
        restoreMemoryActionFocus('kv', focusRecoveryIndex(rowIndex, countBefore), previous);
        void refreshAllMemoryTruth();
        return;
      }
    } catch (e) {
      onErr(errText(e));
    } finally {
      endAction(lockKeys);
    }
  }

  const frame = 'h-[55vh] min-h-[320px] overflow-y-auto pr-1';

  if (loading && !ov) {
    return (
      <div className={`${frame} flex items-center justify-center gap-2 text-xs text-text-tertiary`}>
        <Loader2 size={14} className="animate-spin" />
        Loading memory...
      </div>
    );
  }

                                                                                    
  if (tab === 'brain') {
    const core = ov?.core || null;
    const pct = core ? core.pctFull : 0;
    const visibleWrites = autoWrites.filter((w) => !w.undoneAt);
    return (
      <div className={frame} data-memory-focus-scope="brain" tabIndex={-1}>
        {                                                                    }
        <div className="mb-3 rounded-lg border border-border-subtle bg-bg-input px-3 py-2">
          <div className="flex items-center gap-2">
            <Brain size={13} className="text-accent shrink-0" />
            <span className="text-[11px] font-semibold text-text-secondary">Auto-writeback</span>
            <div className="ml-1 flex items-center gap-1" role="radiogroup" aria-label="Auto-writeback mode">
              {AUTO_MODES.map((m) => {
                const on = autoStatus?.mode === m.id;
                const modeKey = canonicalModeActionKey();
                const modeBusy = actionBusy(modeKey);
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={`Auto-writeback mode: ${m.label}`}
                    aria-busy={modeBusy || undefined}
                    title={m.hint}
                    disabled={modeBusy || brainReady !== true}
                    onClick={() => void setAutoModeSafe(m.id)}
                    className={cn(
                      'px-2 py-0.5 rounded-md text-[10px] transition-colors disabled:opacity-40',
                      focusRing,
                      on
                        ? 'bg-accent text-accent-foreground font-semibold'
                        : 'bg-bg-base text-text-tertiary hover:text-text-primary',
                    )}
                  >
                    {modeBusy ? <Loader2 size={10} className="animate-spin inline" /> : m.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              title="Run the capture hooks now (turn-end extraction on the active session)"
              aria-label={MEMORY_CENTER_A11Y.captureNow}
              aria-busy={actionBusy(canonicalCaptureActionKey()) || undefined}
              disabled={actionBusy(canonicalCaptureActionKey()) || brainReady !== true}
              onClick={() => void captureNowAct()}
              className={cn(
                'ml-auto h-6 px-2 rounded-md flex items-center gap-1 text-[10px] text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition disabled:opacity-40',
                focusRing,
              )}
            >
              {actionBusy(canonicalCaptureActionKey()) ? <Loader2 size={11} className="animate-spin" /> : <Zap size={11} />} Capture now
            </button>
          </div>
          {brainLoadError ? (
            <div
              role="status"
              aria-live="polite"
              className="mt-1.5 flex items-center gap-2 text-[10px] leading-relaxed text-danger"
            >
              <span className="min-w-0 flex-1">Could not refresh writeback status: {brainLoadError}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void loadBrain()}
                className="shrink-0"
              >
                Retry
              </Button>
            </div>
          ) : brainReady === false ? (
            <p className="mt-1.5 text-[10px] text-text-muted leading-relaxed">
              The auto-writeback engine has not landed in this build yet. Search below still works against the
              shipped memory surfaces; writeback controls activate with the next host update.
            </p>
          ) : autoStatus ? (
            <p className="mt-1.5 text-[10px] text-text-muted tabular-nums">
              {(() => {
                const c = resolveHonestCounters({
                  writes24h: autoStatus.writes24h,
                  undone24h: autoStatus.undone24h,
                });
                if (!c.known && auditKnown === false) {
                  return `${c.labelWrites} / ${c.labelUndone}`;
                }
                if (c.writes24h == null && auditKnown !== false) {
                  return 'No writes yet / 0 undone (24h)';
                }
                return `${c.labelWrites} / ${c.labelUndone}`;
              })()}
              {autoStatus.lastRunTs ? ` - last ${autoStatus.lastHook || 'hook'} ${relTime(autoStatus.lastRunTs)}` : ''}
              {autoStatus.coreWritesEnabled === false ? ' - core auto-writes gated' : ''}
              {autoStatus.caps?.writesPerDay != null ? ` - cap ${autoStatus.caps.writesPerDay}/day` : ''}
            </p>
          ) : null}
        </div>

        {                                                                        }
        {core && (
          <div className="mb-3 rounded-lg border border-border-subtle bg-bg-input px-3 py-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-text-secondary font-semibold">Core budget (.apex/MEMORY.md)</span>
              <span className={`tabular-nums ${core.nearFull ? 'text-warn font-semibold' : 'text-text-tertiary'}`}>
                {core.chars.toLocaleString()} / {core.cap.toLocaleString()} chars ({pct}% full)
              </span>
            </div>
            <div className="mt-1.5 h-1.5 rounded-full bg-bg-base overflow-hidden">
              <div
                className={`h-full transition-all ${core.nearFull ? 'bg-warn' : 'bg-accent'}`}
                style={{ width: `${Math.min(100, pct)}%` }}
              />
            </div>
            {core.nearFull && (
              <p className="mt-1.5 text-[10px] text-warn flex items-center gap-1">
                <AlertCircle size={11} /> Near full: evict stale entries (Core tab) so the block stays sharp.
              </p>
            )}
          </div>
        )}

        {                                                       }
        <div className="mb-3 flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              autoFocus
              value={bq}
              onChange={(e) => setBq(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void runBrainSearch();
              }}
              placeholder="What do you know about..."
              aria-label={MEMORY_CENTER_A11Y.brainSearch}
              className={cn(
                'w-full h-8 pl-8 pr-3 rounded-md bg-bg-input border border-border-subtle outline-none text-xs text-text-primary placeholder:text-text-muted transition-colors',
                focusRing,
              )}
            />
          </div>
          <button
            type="button"
            onClick={() => void runBrainSearch()}
            disabled={bSearching || !bq.trim()}
            aria-label={MEMORY_CENTER_A11Y.brainAsk}
            aria-busy={bSearching || undefined}
            className={cn(
              'h-8 px-3 rounded-md bg-accent hover:bg-accent-hover text-accent-foreground text-xs font-semibold transition-colors disabled:opacity-40 flex items-center gap-1.5',
              focusRing,
            )}
          >
            {bSearching ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
            Ask
          </button>
        </div>
        {bHits !== null && (
          <div className="mb-3">
            {bHits.length === 0 ? (
              <p className="text-xs text-text-tertiary">No hits for that query on any surface.</p>
            ) : (
              <ul className="space-y-1.5">
                {bHits.map((h, i) => {
                  const hitPromoted = isPromoted(h);
                  return (
                  <li key={`${h.surface}:${h.id || h.key || i}`} className="group rounded-lg border border-border-subtle bg-bg-input px-2.5 py-2">
                    <div className="flex items-center gap-2">
                      <SurfaceChip surface={h.surface} scope={h.scope} />
                      <span className="font-mono text-[11px] text-text-primary truncate" title={h.title || h.key || h.id}>
                        {h.title || h.key || h.id || '(entry)'}
                      </span>
                      {h.pinned && <Pin size={10} className="shrink-0 text-accent" aria-label="Pinned" />}
                      {hitPromoted && (
                        <span className="shrink-0 inline-flex items-center gap-0.5 text-[9px] text-accent" title={h.promotedAt ? new Date(h.promotedAt).toLocaleString() : 'Promoted'}>
                          <Check size={10} aria-hidden /> promoted
                        </span>
                      )}
                      {                                                              }
                      <span className="ml-auto shrink-0 text-[10px] text-text-muted tabular-nums">
                        {h.source ? `${h.source} - ` : ''}{h.ts ? `${relTime(h.ts)} - ` : ''}score {h.score.toFixed(2)}
                      </span>
                      <span className="shrink-0 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        {(h.surface === 'kv' || h.surface === 'episode') && (() => {
                          const identity = searchHitIdentity(h, core?.workspaceDir);
                          const recordKeys = canonicalRecordActionKeys(identity);
                          const pBusy = actionBusy(recordKeys);
                          if (hitPromoted) {
                            return (
                              <span
                                className="h-6 w-6 rounded-md flex items-center justify-center text-accent"
                                title={MEMORY_CENTER_A11Y.alreadyPromoted}
                                aria-label={MEMORY_CENTER_A11Y.alreadyPromoted}
                              >
                                <Check size={12} />
                              </span>
                            );
                          }
                          return (
                          <button
                            type="button"
                            title={MEMORY_CENTER_A11Y.promote}
                            aria-label={MEMORY_CENTER_A11Y.promote}
                            aria-busy={pBusy || undefined}
                            disabled={pBusy || brainReady !== true}
                            data-memory-action-scope="brain-search"
                            data-memory-action-index={i}
                            onClick={() => void promoteEntry({ ...identity, surface: h.surface, claim: h.fullText || h.snippet })}
                            className={cn(
                              'h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-accent hover:bg-bg-hover transition disabled:opacity-40',
                              focusRing,
                            )}
                          >
                            {pBusy ? <Loader2 size={12} className="animate-spin" /> : <ArrowUpRight size={12} />}
                          </button>
                          );
                        })()}
                        {(() => {
                          const identity = searchHitIdentity(h, core?.workspaceDir);
                          const recordKeys = canonicalRecordActionKeys(identity);
                          const pBusy = actionBusy(recordKeys);
                          return (
                        <button
                          type="button"
                          title={h.pinned ? 'Unpin' : 'Pin (protect from eviction/decay)'}
                          aria-label={h.pinned ? 'Unpin' : 'Pin'}
                          aria-busy={pBusy || undefined}
                          aria-pressed={!!h.pinned}
                          disabled={pBusy || brainReady !== true}
                          data-memory-action-scope="brain-search"
                          data-memory-action-index={i}
                          onClick={() => void pinEntry({ ...identity, surface: h.surface, pinned: !h.pinned })}
                          className={cn(
                            'h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition disabled:opacity-40',
                            focusRing,
                          )}
                        >
                          {pBusy ? <Loader2 size={12} className="animate-spin" /> : <Pin size={12} />}
                        </button>
                          );
                        })()}
                        {h.surface === 'core' && (() => {
                          const coreKeys = canonicalRecordActionKeys(searchHitIdentity(h, core?.workspaceDir));
                          const coreEvictState = memoryActionControlState(
                            'Evict this core entry',
                            actionBusy(coreKeys),
                          );
                          return (
                          <button
                            type="button"
                            title="Evict this core entry"
                            aria-label="Evict this core entry"
                            aria-busy={coreEvictState.ariaBusy || undefined}
                            disabled={coreEvictState.disabled}
                            data-memory-action-scope="brain-search"
                            data-memory-action-index={i}
                            onClick={() => void evictCoreByMatch(h, i, bHits.length)}
                            className={cn(
                              'h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition disabled:opacity-40',
                              focusRing,
                            )}
                          >
                            {coreEvictState.ariaBusy ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                          </button>
                          );
                        })()}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-text-tertiary leading-relaxed break-words">{h.snippet}</p>
                  </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {                                                                      }
        <div className="mb-1.5 flex items-center gap-2">
          <span className="text-[11px] font-semibold text-text-secondary">Last auto-writes</span>
          <span className="text-[10px] text-text-muted tabular-nums">{visibleWrites.length}</span>
        </div>
        {visibleWrites.length === 0 ? (
          <p className="text-[11px] text-text-muted leading-relaxed">
            {brainReady === false
              ? 'Auto-writes appear here once the writeback engine lands.'
              : 'Nothing written automatically yet. Turn-end, pre-compact, and session-end hooks record what they learn here, with one-tap undo.'}
          </p>
        ) : (
          <ul className="space-y-1.5">
            {visibleWrites.map((w, rowIndex) => {
              const kvScope =
                w.surface === 'kv' && w.target.includes(':')
                  ? (w.target.slice(0, w.target.indexOf(':')) as MemoryScopeName)
                  : undefined;
              const writePromoted = isPromoted(w);
              return (
              <li key={w.id} className="group rounded-lg border border-border-subtle bg-bg-input px-2.5 py-2">
                <div className="flex items-center gap-2">
                  <SurfaceChip surface={w.surface} scope={kvScope} />
                  <span className="shrink-0 px-1.5 py-px rounded bg-bg-base text-[9px] text-text-muted">{w.hook}</span>
                  {w.category && (
                    <span className="shrink-0 px-1.5 py-px rounded bg-bg-base text-[9px] text-text-muted">{w.category}</span>
                  )}
                  {w.pinned && <Pin size={10} className="shrink-0 text-accent" aria-label="Pinned" />}
                  {writePromoted && (
                    <span className="shrink-0 inline-flex items-center gap-0.5 text-[9px] text-accent" title={w.promotedAt ? new Date(w.promotedAt).toLocaleString() : 'Promoted'}>
                      <Check size={10} aria-hidden /> promoted
                    </span>
                  )}
                  <span className="ml-auto shrink-0 text-[10px] text-text-muted tabular-nums" title={new Date(w.ts).toLocaleString()}>
                    {relTime(w.ts)}
                  </span>
                  <span className="shrink-0 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    {w.surface !== 'core' && (() => {
                      const identity = autoWriteIdentity(w);
                      const recordKeys = canonicalRecordActionKeys(identity);
                      const pBusy = actionBusy(recordKeys);
                      if (writePromoted) {
                        return (
                          <span
                            className="h-6 w-6 rounded-md flex items-center justify-center text-accent"
                            title={MEMORY_CENTER_A11Y.alreadyPromoted}
                            aria-label={MEMORY_CENTER_A11Y.alreadyPromoted}
                          >
                            <Check size={12} />
                          </span>
                        );
                      }
                      return (
                      <button
                        type="button"
                        title={MEMORY_CENTER_A11Y.promote}
                        aria-label={MEMORY_CENTER_A11Y.promote}
                        aria-busy={pBusy || undefined}
                        disabled={pBusy || brainReady !== true}
                        data-memory-action-scope="brain-write"
                        data-memory-action-index={rowIndex}
                        onClick={() => void promoteEntry(identity)}
                        className={cn(
                          'h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-accent hover:bg-bg-hover transition disabled:opacity-40',
                          focusRing,
                        )}
                      >
                        {pBusy ? <Loader2 size={12} className="animate-spin" /> : <ArrowUpRight size={12} />}
                      </button>
                      );
                    })()}
                    {(() => {
                      const identity = autoWriteIdentity(w);
                      const recordKeys = canonicalRecordActionKeys(identity);
                      const pBusy = actionBusy(recordKeys);
                      return (
                    <button
                      type="button"
                      title={w.pinned ? 'Unpin' : 'Pin (protect from eviction/decay)'}
                      aria-label={w.pinned ? 'Unpin' : 'Pin'}
                      aria-busy={pBusy || undefined}
                      aria-pressed={!!w.pinned}
                      disabled={pBusy || brainReady !== true}
                      data-memory-action-scope="brain-write"
                      data-memory-action-index={rowIndex}
                      onClick={() => void pinEntry({ ...identity, pinned: !w.pinned })}
                      className={cn(
                        'h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition disabled:opacity-40',
                        focusRing,
                      )}
                    >
                      {pBusy ? <Loader2 size={12} className="animate-spin" /> : <Pin size={12} />}
                    </button>
                      );
                    })()}
                    {(() => {
                      const recordKeys = canonicalRecordActionKeys(autoWriteIdentity(w));
                      const uBusy = actionBusy(recordKeys);
                      return (
                    <button
                      type="button"
                      title="Undo this auto-write (removes it from memory)"
                      aria-label={MEMORY_CENTER_A11Y.undo}
                      aria-busy={uBusy || undefined}
                      disabled={uBusy || brainReady !== true}
                      data-memory-action-scope="brain-write"
                      data-memory-action-index={rowIndex}
                      onClick={() => void undoWrite(w, rowIndex, visibleWrites.length)}
                      className={cn(
                        'h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition disabled:opacity-40',
                        focusRing,
                      )}
                    >
                      {uBusy ? <Loader2 size={12} className="animate-spin" /> : <Undo2 size={12} />}
                    </button>
                      );
                    })()}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-text-secondary leading-relaxed break-words">{w.claim}</p>
                {                                                                  }
                {(w.sessionId || w.workspaceDir) && (
                  <p className="mt-0.5 text-[9.5px] text-text-muted truncate" title={w.workspaceDir || ''}>
                    from {w.sessionId ? `session ${w.sessionId.slice(0, 8)}` : 'session'}
                    {w.workspaceDir ? ` - ${w.workspaceDir}` : ''}
                    {w.target && w.surface !== 'core' ? ` - ${w.target}` : ''}
                  </p>
                )}
              </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

                                                                               
  if (tab === 'core') {
    const core = ov?.core || null;
    const pct = core ? core.pctFull : 0;
    return (
      <div
        className={frame}
        data-memory-focus-scope="core"
        tabIndex={-1}
        role="region"
        aria-label="Core memory entries"
      >
        {!core ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-center text-xs text-text-tertiary">
            <BookOpen size={20} className="opacity-60" />
            <p>No active workspace folder.</p>
            <p className="text-[11px] text-text-muted max-w-[380px]">
              Core memory is per-workspace (.apex/MEMORY.md). Open a workspace and the entries the agent
              records via the remember tool show up here.
            </p>
          </div>
        ) : (
          <>
            {                                                                      
                                                                                    }
            <div className="mb-3 rounded-lg border border-border-subtle bg-bg-input px-3 py-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-text-secondary font-semibold">
                  .apex/MEMORY.md - injected every turn
                </span>
                <span className={`tabular-nums ${core.nearFull ? 'text-warn font-semibold' : 'text-text-tertiary'}`}>
                  {core.chars.toLocaleString()} / {core.cap.toLocaleString()} chars ({pct}% full)
                </span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-bg-base overflow-hidden">
                <div
                  className={`h-full transition-all ${core.nearFull ? 'bg-warn' : 'bg-accent'}`}
                  style={{ width: `${Math.min(100, pct)}%` }}
                />
              </div>
              {core.nearFull && (
                <p className="mt-1.5 text-[10px] text-warn flex items-center gap-1">
                  <AlertCircle size={11} /> Near full: evict stale or duplicate entries so the block stays sharp.
                </p>
              )}
              <p className="mt-1 text-[10px] text-text-muted font-mono truncate" title={core.workspaceDir}>
                {core.workspaceDir}
              </p>
            </div>
            {core.entries.length === 0 ? (
              <p className="text-xs text-text-tertiary">No core entries yet. The agent adds them via the remember tool.</p>
            ) : (
              <ul className="space-y-1.5">
                {core.entries.map((e, rowIndex) => {
                  const recordKeys = canonicalRecordActionKeys({
                    surface: 'core',
                    index: e.index,
                    claim: e.text,
                    workspaceDir: core.workspaceDir,
                  });
                  const coreEditState = memoryActionControlState(
                    MEMORY_CENTER_A11Y.coreEdit,
                    actionBusy(recordKeys),
                  );
                  const coreEvictState = memoryActionControlState(
                    MEMORY_CENTER_A11Y.coreEvict,
                    actionBusy(recordKeys),
                  );
                  return (
                  <li
                    key={`${e.index}:${e.text.slice(0, 40)}`}
                    className="group flex items-start gap-2 rounded-lg border border-border-subtle bg-bg-input px-2.5 py-2"
                  >
                    <SurfaceChip surface="core" />
                    <span className="flex-1 min-w-0 text-[11.5px] leading-relaxed text-text-secondary break-words">
                      {e.text}
                    </span>
                    <span className="shrink-0 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button
                        type="button"
                        title="Edit / replace this entry"
                        aria-label={MEMORY_CENTER_A11Y.coreEdit}
                        aria-busy={coreEditState.ariaBusy || undefined}
                        disabled={coreEditState.disabled}
                        data-memory-action-scope="core"
                        data-memory-action-index={rowIndex}
                        onClick={() => void replaceCore(e.index, e.text, rowIndex)}
                        className={cn(
                          'h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition',
                          focusRing,
                        )}
                      >
                        {coreEditState.ariaBusy ? <Loader2 size={12} className="animate-spin" /> : <Pencil size={12} />}
                      </button>
                      <button
                        type="button"
                        title="Evict (remove) this entry"
                        aria-label={MEMORY_CENTER_A11Y.coreEvict}
                        aria-busy={coreEvictState.ariaBusy || undefined}
                        disabled={coreEvictState.disabled}
                        data-memory-action-scope="core"
                        data-memory-action-index={rowIndex}
                        onClick={() => void evictCore(e.index, e.text, rowIndex, core.entries.length)}
                        className={cn(
                          'h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition',
                          focusRing,
                        )}
                      >
                        {coreEvictState.ariaBusy ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                      </button>
                    </span>
                  </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    );
  }

                                                                                
  if (tab === 'kv') {
    const rows = (ov?.kv || []).filter((e) => scopeFilter === 'all' || e.scope === scopeFilter);
    return (
      <div
        className={frame}
        data-memory-focus-scope="kv"
        tabIndex={-1}
        role="region"
        aria-label="Key-value memory entries"
      >
        <div className="mb-2 flex items-center gap-1">
          {SCOPE_FILTERS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setScopeFilter(s)}
              aria-label={MEMORY_CENTER_A11Y.scopeFilter(s)}
              aria-pressed={scopeFilter === s}
              className={cn(
                'px-2 py-0.5 rounded-md text-[10px] transition-colors',
                focusRing,
                scopeFilter === s
                  ? 'bg-accent text-accent-foreground font-semibold'
                  : 'bg-bg-input text-text-tertiary hover:text-text-primary',
              )}
            >
              {s}
            </button>
          ))}
          <span className="ml-auto text-[10px] text-text-muted tabular-nums">
            {rows.length} {rows.length === 1 ? 'key' : 'keys'}
          </span>
        </div>
        {rows.length === 0 ? (
          <div className="h-[80%] flex flex-col items-center justify-center gap-2 text-center text-xs text-text-tertiary">
            <Database size={20} className="opacity-60" />
            <p>No key-value memory{scopeFilter !== 'all' ? ` in ${scopeFilter} scope` : ''} yet.</p>
            <p className="text-[11px] text-text-muted">Agents store facts here via memory_put (user / project / local scopes).</p>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {rows.map((e, rowIndex) => {
              const recordKeys = canonicalRecordActionKeys({
                surface: 'kv',
                scope: e.scope,
                key: e.key,
                claim: e.preview,
                source: e.source,
              });
              const kvDeleteState = memoryActionControlState(
                MEMORY_CENTER_A11Y.kvDelete,
                actionBusy(recordKeys),
              );
              return (
              <li
                key={`${e.scope}:${e.key}`}
                className="group rounded-lg border border-border-subtle bg-bg-input px-2.5 py-2"
              >
                <div className="flex items-center gap-2">
                  <SurfaceChip surface="kv" scope={e.scope} />
                  <span className="font-mono text-[11px] text-text-primary truncate" title={e.key}>
                    {e.key}
                  </span>
                  {e.category && (
                    <span className="shrink-0 px-1.5 py-px rounded bg-bg-base text-[9px] text-text-muted">{e.category}</span>
                  )}
                  {e.legacyGlobal && (
                    <span className="shrink-0 px-1.5 py-px rounded bg-bg-base text-[9px] text-text-muted" title="Legacy un-namespaced entry, visible from any workspace">
                      legacy-global
                    </span>
                  )}
                  <span className="ml-auto shrink-0 text-[10px] text-text-muted tabular-nums" title={new Date(e.ts).toLocaleString()}>
                    {relTime(e.ts)}
                  </span>
                  <button
                    type="button"
                    title={`Delete ${e.scope}/${e.key}`}
                    aria-label={MEMORY_CENTER_A11Y.kvDelete}
                    aria-busy={kvDeleteState.ariaBusy || undefined}
                    disabled={kvDeleteState.disabled}
                    data-memory-action-scope="kv"
                    data-memory-action-index={rowIndex}
                    onClick={() => void deleteKv(e.scope, e.key, rowIndex, rows.length, e.preview, e.source)}
                    className={cn(
                      'h-6 w-6 shrink-0 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition',
                      focusRing,
                    )}
                  >
                    {kvDeleteState.ariaBusy ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-text-tertiary leading-relaxed break-words">
                  {e.preview}
                  {e.length > e.preview.length ? '...' : ''}
                  <span className="ml-1.5 text-[9px] text-text-muted tabular-nums">({e.length} chars{e.source ? `, ${e.source}` : ''})</span>
                </p>
              </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

                                                                                 
  if (tab === 'episodes') {
    const eps = ov?.episodes || [];
    return (
      <div className={frame}>
        {eps.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-center text-xs text-text-tertiary">
            <Sparkles size={20} className="opacity-60" />
            <p>No episodes recorded yet.</p>
            <p className="text-[11px] text-text-muted max-w-[380px]">
              Episodes are notable past events (memory_record_episode + auto-capture). They auto-surface on
              future related turns.
            </p>
          </div>
        ) : (
          <>
            <p className="mb-2 text-[10px] text-text-muted tabular-nums">
              {eps.length < (ov?.episodesTotal || 0)
                ? `Showing newest ${eps.length} of ${ov?.episodesTotal} episodes`
                : `${eps.length} ${eps.length === 1 ? 'episode' : 'episodes'}`}
            </p>
            <ul className="space-y-1.5">
              {eps.map((ep) => (
                <li key={ep.id} className="rounded-lg border border-border-subtle bg-bg-input px-2.5 py-2">
                  <div className="flex items-center gap-2">
                    <SurfaceChip surface="episode" />
                    <span className="text-[11.5px] font-semibold text-text-primary truncate" title={ep.title}>
                      {ep.title}
                    </span>
                    <span className="shrink-0 px-1.5 py-px rounded bg-bg-base text-[9px] text-text-muted">{ep.source}</span>
                    <span className="ml-auto shrink-0 text-[10px] text-text-muted tabular-nums" title={new Date(ep.ts).toLocaleString()}>
                      {relTime(ep.ts)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-text-tertiary leading-relaxed break-words">{ep.summary}</p>
                  {ep.outcome && (
                    <p className="mt-0.5 text-[10.5px] text-text-secondary">
                      <span className="text-text-muted">outcome:</span> {ep.outcome}
                    </p>
                  )}
                  {ep.tags.length > 0 && (
                    <p className="mt-1 flex flex-wrap gap-1">
                      {ep.tags.map((t) => (
                        <span key={t} className="px-1.5 py-px rounded bg-bg-base text-[9px] text-text-muted">
                          {t}
                        </span>
                      ))}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    );
  }

                                                                                 
  return (
    <div className={frame}>
      <form
        className="mb-3 flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void runSearch();
        }}
        aria-label="Memory search"
      >
        <div className="relative flex-1">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search all memory surfaces (semantic recall over core + key-value + episodes)"
            aria-label={MEMORY_CENTER_A11Y.legacySearch}
            aria-controls="memory-center-search-results"
            className={cn(
              'w-full h-8 pl-8 pr-3 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-xs text-text-primary placeholder:text-text-muted transition-colors',
              focusRing,
            )}
          />
        </div>
        <button
          type="submit"
          disabled={searching || !query.trim()}
          aria-label={MEMORY_CENTER_A11Y.legacySearchSubmit}
          aria-busy={searching || undefined}
          className={cn(
            'h-8 px-3 rounded-md bg-accent hover:bg-accent-hover text-accent-foreground text-xs font-semibold transition-colors disabled:opacity-40 flex items-center gap-1.5',
            focusRing,
          )}
        >
          {searching ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
          Search
        </button>
      </form>
      <div
        id="memory-center-search-results"
        aria-live="polite"
        aria-busy={searching || undefined}
      >
      {hits === null ? (
        <p className="text-[11px] text-text-muted leading-relaxed">
          Runs the same memory_search_semantic recall agents use (bm25 over key-value memory + episodes) and
          matches core .apex/MEMORY.md entries. Every hit is cited with its surface, scope, and age.
        </p>
      ) : hits.length === 0 ? (
        <p className="text-xs text-text-tertiary">No hits for that query on any surface.</p>
      ) : (
        <ul className="space-y-1.5">
          {hits.map((h, i) => (
            <li key={`${h.surface}:${h.id || h.key || i}`} className="rounded-lg border border-border-subtle bg-bg-input px-2.5 py-2">
              <div className="flex items-center gap-2">
                <SurfaceChip surface={h.surface} scope={h.scope} />
                <span className="font-mono text-[11px] text-text-primary truncate" title={h.title || h.key || h.id}>
                  {h.title || h.key || h.id || '(entry)'}
                </span>
                {h.category && (
                  <span className="shrink-0 px-1.5 py-px rounded bg-bg-base text-[9px] text-text-muted">{h.category}</span>
                )}
                <span className="ml-auto shrink-0 text-[10px] text-text-muted tabular-nums">
                  {h.ts ? relTime(h.ts) : ''} score {h.score.toFixed(2)}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-text-tertiary leading-relaxed break-words">{h.snippet}</p>
            </li>
          ))}
        </ul>
      )}
      </div>
    </div>
  );
}
