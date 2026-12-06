import { contextBridge, ipcRenderer, webUtils } from 'electron';
import {
  MEMORY_AUDIT_REQUEST_LIMIT,
  parseBoundedInteger,
  validateAutoModePayload,
  validateBrainCapabilityManifest,
  validateAutoWriteChangePayload,
} from '../src/lib/memoryCenterState';
                                                                        
import type { AgentFailureReceipt, ClipboardImageResult, ContextInspectorSnapshot, PermissionAuthorityReceipt, PermissionMode } from '../src/types';

type ExportFormat = 'md' | 'json' | 'workbench';

export function createClaudeResetOrderer() {
  const tails = new Map<string, Promise<void>>();

  const track = (id: string, task: Promise<void>) => {
    tails.set(id, task);
    void task.then(
      () => { if (tails.get(id) === task) tails.delete(id); },
      () => { if (tails.get(id) === task) tails.delete(id); },
    );
  };

  const enqueue = (
    id: string,
    callback: () => unknown | Promise<unknown>,
  ) => {
    const prior = tails.get(id);
    if (!prior) {
      try {
        const result = callback();
        if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
          track(id, Promise.resolve(result).then(() => undefined));
        }
      } catch {
                                                                             
                                                                               
      }
      return;
    }
    const task = (prior || Promise.resolve())
      .catch(() => undefined)
      .then(() => callback())
      .then(() => undefined);
    track(id, task);
  };

  return {
    reset: (id: string, callback: () => unknown | Promise<unknown>) => enqueue(id, callback),
    after: (id: string, callback: () => unknown | Promise<unknown>) => enqueue(id, callback),
    idle: (id: string) => tails.get(id)?.catch(() => undefined) || Promise.resolve(),
  };
}

export async function waitForClaudeResetOrdererIdle(
  orderer: { idle: (id: string) => Promise<void> },
  id: string,
  timeoutMs = 2_000,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const drained = (async () => {
                                                                              
                                                                           
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await orderer.idle(id);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await orderer.idle(id);
    return true;
  })();
  const timedOut = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), Math.max(0, timeoutMs));
  });
  try {
    return await Promise.race([drained, timedOut]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function createActiveClaudeCallback<T extends unknown[]>(
  callback: (...args: T) => unknown | Promise<unknown>,
) {
  let active = true;
  return {
    run: (...args: T) => active ? callback(...args) : undefined,
    deactivate: () => { active = false; },
  };
}

const claudeResetOrderer = createClaudeResetOrderer();

                                                                               
                                                                 
type GrokRealtimeEvent = {
  type: 'state' | 'audio' | 'transcript' | 'error' | 'info';
  state?: 'connecting' | 'live' | 'closed';
  audio?: string;
  role?: 'user' | 'assistant';
  text?: string;
  final?: boolean;
  error?: string;
                                                                            
                                                              
  id?: string;
};

                                                                              
                                                                
                                                                         
                                                                   
                                                                         
const CAB_CHANNELS = [
  'cab:new-session',
  'cab:open-modal',
  'cab:open-settings-page',
  'cab:browser-find',
  'cab:browser-back',
  'cab:browser-forward',
  'cab:focus-url-bar',
  'cab:browser-send-selection',
  'cab:browser-reader-mode',
  'cab:bookmark-current',
  'cab:toggle-scratchpad',
  'cab:fork-session',
  'cab:resume-last',
  'cab:compact-current',
  'cab:recap-current',
  'cab:show-context-usage',
  'cab:set-permission-mode',
  'cab:toggle-voice',
  'cab:cycle-view-mode',
  'cab:set-workspace',
  'cab:open-model-picker',
  'cab:open-permission-picker',
  'cab:open-effort-picker',
  'cab:prefill-input',
  'cab:navigate-browser',
  'cab:browser-open-tab',
  'cab:browser-phone-view',
  'cab:autonomous-audit-template',
  'cab:spaces-changed',
  'cab:bookmarks-changed',
  'cab:keybindings-changed',
  'cab:stop-stream',
  'cab:cookie-sync-received',
  'cab:cookie-sync-done',
  'cab:model-fell-back',
  'cab:auth-changed',
  'cab:force-persist-now',
  'cab:open-terminal',
  'cab:focus-session',
  'deep-link',
                                                                             
                                                                              
                                                                               
                                                                               
                                                                           
  'elxr:approval-new',
  'elxr:approval-resolved',
  'browser:net-capture-changed',
  'skills:catalog-changed',
  'theme:changed',
  'github:signedIn',
] as const;
for (const ch of CAB_CHANNELS) {
  ipcRenderer.on(ch, (_e, detail) => {
    try {
      window.dispatchEvent(new CustomEvent(ch, { detail }));
    } catch {}
  });
}

const api = {
  settings: {
    get: () => ipcRenderer.invoke('settings:get') as Promise<Record<string, unknown>>,
    set: (data: Record<string, unknown>) => ipcRenderer.invoke('settings:set', data) as Promise<boolean>,
  },
  // Lane D:                                                                     
                                                                                  
                                                         
  continuity: {
    lastSession: () => ipcRenderer.invoke('continuity:last-session') as Promise<any | null>,
  },
  persona: {
    get: (sessionId?: string) => ipcRenderer.invoke('persona:get', sessionId) as Promise<{ dir: string; persona: any | null }>,
    set: (args: { sessionId?: string; profile?: string; name?: string; clear?: boolean }) =>
      ipcRenderer.invoke('persona:set', args) as Promise<{ ok: boolean; persona?: any | null; error?: string }>,
  },
  store: {
    get: () => ipcRenderer.invoke('store:get'),
    set: (data: unknown, meta?: unknown) => ipcRenderer.invoke('store:set', data, meta),
                                                                      
    getSessions: (ids: string[]) => ipcRenderer.invoke('store:getSessions', ids),
                                                                           
    hydrateOlder: (id: string, beforeIndex: number, count: number) =>
      ipcRenderer.invoke('store:hydrateOlder', id, beforeIndex, count) as Promise<{ messages: any[]; startIndex: number }>,
                                                                                   
                                                                 
    getFullMessages: (id: string) =>
      ipcRenderer.invoke('store:getFullMessages', id) as Promise<{ messages: any[] }>,
                                                                             
                                                                      
    onSessionsChanged: (cb: (info: unknown) => void) => {
      const h = (_: unknown, info: unknown) => cb(info);
      ipcRenderer.on('store:sessions-changed', h);
      return () => ipcRenderer.removeListener('store:sessions-changed', h);
    },
                                                                               
                                                                                 
                                                                                
                                                                             
                              
  },
  attachment: {
    pick: () => ipcRenderer.invoke('attachment:pick'),
    read: (path: string) => ipcRenderer.invoke('attachment:read', path),
    dataUrl: (path: string) => ipcRenderer.invoke('media:dataUrl', path),
                                                                         
                                                                               
                                                                                   
    fetchActivatedImage: (url: string) => ipcRenderer.invoke('media:fetchActivatedImage', url) as Promise<
      { ok: true; dataUrl: string; bytes: number } | { ok: false; error: string }
    >,
    videoFrames: (path: string, maxFrames?: number) => ipcRenderer.invoke('media:videoFrames', path, maxFrames),
    videoFramesFromData: (dataB64: string, ext?: string, maxFrames?: number) => ipcRenderer.invoke('media:videoFramesFromData', dataB64, ext, maxFrames),
    pdfPages: (path: string, maxPages?: number) => ipcRenderer.invoke('media:pdfPages', path, maxPages),
                                                                             
                                                                               
                                                                             
    resolveToolImages: (sessionId: string, callIds: string[]): Promise<Array<{ callId: string; media_type: string; data: string }>> => ipcRenderer.invoke('toolImages:resolve', sessionId, callIds),
    pathFor: (file: File) => {
      try {
        return webUtils.getPathForFile(file);
      } catch {
        return '';
      }
    },
  },
  exporter: {
    saveSession: (payload: { format: ExportFormat; filename: string; content: string }) =>
      ipcRenderer.invoke('export:session', payload),
    openExports: () => ipcRenderer.invoke('app:openExports'),
  },
                                                                                
                                                                                
                                                                                
                                                                                
  grok: {
      realtimeStart: (opts?: { model?: string; voiceId?: string; personaInstruction?: string }) =>
        ipcRenderer.invoke('grok:realtime:start', opts || {}) as Promise<{ ok: boolean; error?: string }>,
      realtimeSendAudio: (pcmBase64: string) => ipcRenderer.send('grok:realtime:audio', pcmBase64),
      realtimeCommit: () => ipcRenderer.send('grok:realtime:commit'),
      realtimeInterrupt: () => ipcRenderer.send('grok:realtime:interrupt'),
      realtimeStop: () => ipcRenderer.invoke('grok:realtime:stop') as Promise<void>,
      onRealtimeEvent: (cb: (ev: GrokRealtimeEvent) => void) => {
        const h = (_e: unknown, ev: GrokRealtimeEvent) => cb(ev);
        ipcRenderer.on('grok:realtime:event', h);
        return () => ipcRenderer.removeListener('grok:realtime:event', h);
      },
                                                                                     
      signIn: () => ipcRenderer.invoke('grok:signIn'),
      cancelSignIn: () => ipcRenderer.invoke('grok:cancelSignIn'),
      signOut: () => ipcRenderer.invoke('grok:signOut'),
      status: () => ipcRenderer.invoke('grok:status'),
      onOAuthProgress: (cb: (progress: {
        phase: string;
        message: string;
        user_code?: string;
        verification_uri?: string;
        verification_uri_complete?: string;
        expires_at?: number;
      }) => void) => {
        const handler = (_: unknown, progress: any) => cb(progress);
        ipcRenderer.on('grok:oauthProgress', handler);
        return () => ipcRenderer.removeListener('grok:oauthProgress', handler);
      },
    },
    voice: {
                                                                             
    transcribe: (audioB64: string, ext?: string) =>
      ipcRenderer.invoke('voice:transcribe', { audioB64, ext }) as Promise<{ ok: boolean; text?: string; error?: string }>,
  },
  agentTools: {
    list: () => ipcRenderer.invoke('tools:list') as Promise<Array<{ name: string; description: string; category?: string; status?: string; blocked_reason?: string | null; risk?: 'low' | 'high'; risk_tier?: 'A' | 'B' | 'C'; risk_reason?: string; mcp_annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean } | null; permission_requirement?: string; input_schema?: unknown; example_input?: Record<string, unknown>; failure_modes?: string[]; last_failure?: string | null }>>,
    health: () => ipcRenderer.invoke('tools:health'),
    clearHealth: () => ipcRenderer.invoke('tools:clearHealth') as Promise<boolean>,
  },
  processes: {
    list: () => ipcRenderer.invoke('processes:list'),
    logs: (id: string, tailLines?: number) => ipcRenderer.invoke('processes:logs', id, tailLines),
    stop: (id: string) => ipcRenderer.invoke('processes:stop', id),
  },
  procs: {
    list: () => ipcRenderer.invoke('procs:list'),
    clearExited: () => ipcRenderer.invoke('procs:clearExited') as Promise<{ ok: boolean; cleared: number }>,
    kill: (id: string) => ipcRenderer.invoke('procs:kill', id),
    getConfig: () => ipcRenderer.invoke('procs:getConfig'),
    setConfig: (patch: { autoKillIdle?: boolean; autoKillIdleMs?: number }) => ipcRenderer.invoke('procs:setConfig', patch),
    pin: (id: string, on: boolean) => ipcRenderer.invoke('procs:pin', id, on),
    onChanged: (cb: () => void) => {
      const h = () => cb();
      ipcRenderer.on('procs:changed', h);
      return () => ipcRenderer.removeListener('procs:changed', h);
    },
  },
  mcp: {
    listConfig: () => ipcRenderer.invoke('mcp:listConfig'),
    saveConfig: async (cfg: unknown) => {
      const saved = await ipcRenderer.invoke('mcp:saveConfig', cfg);
      if (!saved) throw new Error('MCP configuration could not be saved. Check Activity for details.');
      return true;
    },
    importDesktop: () => ipcRenderer.invoke('mcp:importDesktop'),
    importFromClaudeCode: () => ipcRenderer.invoke('mcp:importFromClaude'),
    start: (name: string) => ipcRenderer.invoke('mcp:start', name),
    stop: (name: string) => ipcRenderer.invoke('mcp:stop', name),
    status: () => ipcRenderer.invoke('mcp:status'),
    call: (server: string, tool: string, args: unknown) =>
      ipcRenderer.invoke('mcp:call', server, tool, args),
    onStatusChanged: (cb: () => void) => {
      const h = () => cb();
      ipcRenderer.on('mcp:status-changed', h);
      return () => ipcRenderer.removeListener('mcp:status-changed', h);
    },
  },
  skills: {
    list: () => ipcRenderer.invoke('skills:list'),
    importFromClaudeCode: () => ipcRenderer.invoke('skills:importFromClaude'),
    syncFromFolder: () => ipcRenderer.invoke('skills:syncFromFolder'),
    setEnabled: (name: string, enabled: boolean) => ipcRenderer.invoke('skills:setEnabled', name, enabled),
    delete: (name: string) => ipcRenderer.invoke('skills:delete', name),
    installFromUrl: (url: string, name?: string) => ipcRenderer.invoke('skills:installFromUrl', url, name),
    installFromMarketplace: (repo: string, skillName: string) =>
      ipcRenderer.invoke('skills:installFromMarketplace', repo, skillName),
    compose: (spec: { name: string; description?: string; instructions: string; allowedTools?: string[] }) =>
      ipcRenderer.invoke('skills:compose', spec),
    openDir: () => ipcRenderer.invoke('skills:openDir'),
                                                                            
                                                                                                           
                                                                               
    sessionLedger: (sessionId: string) => ipcRenderer.invoke('skills:sessionLedger', sessionId),
    setMode: (name: string, mode: string | null, opts?: { origin?: string; sessionId?: string }) =>
      ipcRenderer.invoke('skills:setMode', {
        name,
        mode,
        origin: opts?.origin,
        sessionId: opts?.sessionId,
      }),
    onLedgerChanged: (cb: (info: { sessionId: string }) => void) => {
      const h = (_e: Electron.IpcRendererEvent, payload: string | { sessionId?: string }) => {
        const sessionId = typeof payload === 'string' ? payload : String(payload?.sessionId || '');
        if (sessionId) cb({ sessionId });
      };
      ipcRenderer.on('skills:ledger-changed', h);
      return () => ipcRenderer.removeListener('skills:ledger-changed', h);
    },
  },
  devSession: {
    startupContext: (input: { sessionId: string; workspaceDir: string }) =>
      ipcRenderer.invoke('devSession:startupContext', input) as Promise<{
        text: string;
        receipt: string;
        openRequestCount: number;
        suppressed?: true;
      }>,
  },
  plugins: {
    list: () => ipcRenderer.invoke('plugins:list'),
    setEnabled: (name: string, enabled: boolean) => ipcRenderer.invoke('plugins:setEnabled', name, enabled),
    delete: (name: string) => ipcRenderer.invoke('plugins:delete', name),
    installFromUrl: (url: string, name?: string) => ipcRenderer.invoke('plugins:installFromUrl', url, name),
    previewFile: () => ipcRenderer.invoke('plugins:previewFile'),
    commitPreview: (opts: {
      stagedDir: string;
      safeName: string;
      sourcePath: string;
      ext: string;
      userConfig?: Record<string, string | number | boolean | string[]>;
    }) =>
      ipcRenderer.invoke('plugins:commitPreview', opts),
    previewUpdate: (name: string, sourceUrl?: string) => ipcRenderer.invoke('plugins:previewUpdate', name, sourceUrl),
    commitUpdatePreview: (opts: { stagedDir: string; safeName: string; sourceUrl?: string; expectedCurrentManifestHash?: string }) =>
      ipcRenderer.invoke('plugins:commitUpdatePreview', opts),
    runSandboxed: (name: string, input?: unknown) => ipcRenderer.invoke('plugins:runSandboxed', name, input),
    marketplace: () => ipcRenderer.invoke('plugins:marketplace'),
    openDir: () => ipcRenderer.invoke('plugins:openDir'),
  },
                                                                                 
                                                                                 
  github: {
    list: (): Promise<Array<{ id: string; login: string; name?: string; scopes?: string; addedAt: number; active: boolean }>> => ipcRenderer.invoke('github:list'),
    status: (): Promise<{ count: number; active: { id: string; login: string; name?: string; scopes?: string; addedAt: number; active: boolean } | null }> => ipcRenderer.invoke('github:status'),
    add: (token: string): Promise<{ ok: boolean; login?: string; error?: string }> => ipcRenderer.invoke('github:add', token),
    setActive: (id: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('github:setActive', id),
    remove: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('github:remove', id),
                                                                               
                                                                    
    signIn: (): Promise<{ ok: boolean; userCode?: string; verificationUri?: string; configured?: boolean; error?: string }> => ipcRenderer.invoke('github:signIn'),
    cancelSignIn: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('github:cancelSignIn'),
  },
  git: {
    status: (cwd: string) => ipcRenderer.invoke('git:status', cwd),
    summary: (cwd: string) => ipcRenderer.invoke('git:summary', cwd),
    branches: (cwd: string) => ipcRenderer.invoke('git:branches', cwd),
    log: (cwd: string, limit?: number) => ipcRenderer.invoke('git:log', cwd, limit),
    diff: (cwd: string, filePath?: string) => ipcRenderer.invoke('git:diff', cwd, filePath),
    show: (cwd: string, ref: string, filePath: string) => ipcRenderer.invoke('git:show', cwd, ref, filePath),
    commit: (cwd: string, message: string) => ipcRenderer.invoke('git:commit', cwd, message),
    checkout: (cwd: string, branch: string) => ipcRenderer.invoke('git:checkout', cwd, branch),
    blame: (cwd: string, filePath: string) => ipcRenderer.invoke('git:blame', cwd, filePath),
                                      
    worktreeList: (cwd: string) => ipcRenderer.invoke('git:worktreeList', cwd),
    defaultBranch: (cwd: string) => ipcRenderer.invoke('git:defaultBranch', cwd),
    worktreeAdd: (cwd: string, opts: { targetPath: string; newBranch: string; fromDefault?: boolean }, jobId: string) =>
      ipcRenderer.invoke('git:worktreeAdd', cwd, opts, jobId),
    worktreeStop: (jobId: string) => ipcRenderer.invoke('git:worktreeStop', jobId),
    worktreeRemove: (cwd: string, wtPath: string, force?: boolean) => ipcRenderer.invoke('git:worktreeRemove', cwd, wtPath, force),
    stageHunk: (cwd: string, patch: string) => ipcRenderer.invoke('git:stageHunk', cwd, patch),
    applyPatch: (cwd: string, patch: string, opts?: { staged?: boolean; check?: boolean; reverse?: boolean }) =>
      ipcRenderer.invoke('git:applyPatch', cwd, patch, opts || {}),
    mergeFile: (cwd: string, sources: { base: string; ours: string; theirs: string }) =>
      ipcRenderer.invoke('git:mergeFile', cwd, sources),
    hunks: (cwd: string, opts?: { staged?: boolean }) => ipcRenderer.invoke('git:hunks', cwd, opts || {}),
    createPR: (cwd: string, opts: { title: string; body?: string; base?: string; draft?: boolean }) =>
      ipcRenderer.invoke('git:createPR', cwd, opts),
  },
  memory: {
    list: () => ipcRenderer.invoke('memory:list'),
    read: (name: string) => ipcRenderer.invoke('memory:read', name),
    write: (name: string, content: string) => ipcRenderer.invoke('memory:write', name, content),
    delete: (name: string) => ipcRenderer.invoke('memory:delete', name),
    open: () => ipcRenderer.invoke('app:openMemory'),
                                                                           
    centerOverview: () => ipcRenderer.invoke('memoryCenter:overview'),
    centerSearch: (query: string, k?: number) =>
      ipcRenderer.invoke('memoryCenter:search', query, parseBoundedInteger(k, 12, 1, 30)),
    coreEdit: (action: 'append' | 'replace' | 'evict', selector: { match?: string; index?: number }, text?: string) =>
      ipcRenderer.invoke('memoryCenter:coreEdit', action, selector, text),
    kvDelete: (scope: string, key: string) => ipcRenderer.invoke('memoryCenter:kvDelete', scope, key),
    exportAll: () => ipcRenderer.invoke('memoryCenter:export'),
    importAll: () => ipcRenderer.invoke('memoryCenter:import'),
                                                                             
                                                                                   
                                                                                  
                                                         
                                                                               
                                                                               
    brainCapabilities: async () => {
      const raw = await ipcRenderer.invoke('memory:brainCapabilities');
      const manifest = validateBrainCapabilityManifest(raw);
      if (!manifest) throw new Error('memory:brainCapabilities returned an invalid or incomplete manifest');
      return manifest;
    },
    autoStatus: () => ipcRenderer.invoke('memory:autoStatus'),
    setAutoMode: (mode: string) => ipcRenderer.invoke('memory:setAutoMode', mode),
    listAutoWrites: (limit?: number, sessionId?: string) =>
      ipcRenderer.invoke('memory:listAutoWrites', {
        limit: parseBoundedInteger(limit, 20, 1, MEMORY_AUDIT_REQUEST_LIMIT),
        sessionId,
      }),
                                                                                           
    getAutoWrites: async (limit?: number) => {
      const rows = await ipcRenderer.invoke('memory:listAutoWrites', {
        limit: parseBoundedInteger(limit, 20, 1, MEMORY_AUDIT_REQUEST_LIMIT),
      });
      return { writes: Array.isArray(rows) ? rows : [] };
    },
    undoAutoWrite: (id: string) => ipcRenderer.invoke('memory:undoAutoWrite', id),
    captureNow: (sessionId?: string) => ipcRenderer.invoke('memory:captureNow', sessionId),
    brainSearch: (query: string, k?: number) =>
      ipcRenderer.invoke('memory:brainSearch', { query, k: parseBoundedInteger(k, 12, 1, 30) }),
    promote: (payload: {
      surface: string;
      id?: string;
      scope?: string;
      key?: string;
      claim?: string;
      target?: string;
      source?: string;
      workspaceDir?: string;
      fullText?: string;
      aliases?: string[];
    }) =>
      ipcRenderer.invoke('memory:promote', payload) as Promise<{
        ok: boolean;
        error?: string;
        already?: boolean;
        line?: string;
        promotedAt?: number;
      }>,
    pin: (payload: {
      surface: string;
      id?: string;
      scope?: string;
      key?: string;
      index?: number;
      claim?: string;
      target?: string;
      source?: string;
      workspaceDir?: string;
      fullText?: string;
      aliases?: string[];
      pinned: boolean;
    }) =>
      ipcRenderer.invoke('memory:pin', payload) as Promise<{
        ok: boolean;
        error?: string;
        pinned?: boolean;
      }>,
    onAutoModeChanged: (cb: (mode: string) => void) => {
      const h = (_e: Electron.IpcRendererEvent, raw: unknown) => {
        const mode = validateAutoModePayload(raw);
        if (mode) cb(mode);
      };
      ipcRenderer.on('memory:auto-mode-changed', h);
      return () => ipcRenderer.removeListener('memory:auto-mode-changed', h);
    },
    onAutoWritesChanged: (cb: (entry: unknown) => void) => {
                                                                           
                                                                           
      const h = (_e: Electron.IpcRendererEvent, raw: unknown) => {
        const parsed = validateAutoWriteChangePayload(raw);
        if (parsed.ok) cb(parsed.entry);
      };
      ipcRenderer.on('memory:auto-writes-changed', h);
      return () => ipcRenderer.removeListener('memory:auto-writes-changed', h);
    },
  },
                                                                               
                                                                    
                                                                              
  connectorGrant: {
    list: () => ipcRenderer.invoke('connectorGrant:list'),
    set: (connector: string, granted: boolean) =>
      ipcRenderer.invoke('connectorGrant:set', { connector, granted }),
  },
                                                                                  
  deployReceipt: {
    list: () => ipcRenderer.invoke('deployReceipt:list'),
    revoke: (id: string) => ipcRenderer.invoke('deployReceipt:revoke', { id }),
  },
  trust: {
    list: () => ipcRenderer.invoke('trust:list'),
    add: () => ipcRenderer.invoke('trust:add'),
    remove: (path: string) => ipcRenderer.invoke('trust:remove', path),
  },
  app: {
                                                                               
                                                                              
                                                              
    __testMode: !!process.env.APEX_TEST_BACKGROUND,
    version: () => ipcRenderer.invoke('app:version') as Promise<string>,
                                                                                
                                                                               
                                                                                 
                      
    lastExitDiagnosis: () =>
      ipcRenderer.invoke('app:lastExitDiagnosis') as Promise<{
        kind: 'orderly' | 'update' | 'native-abort' | 'renderer-crash' | 'hang' | 'unknown';
        whenISO: string | null;
        detail: string;
        hint?: string;
        sessionsSafe: boolean;
      }>,
    channelInfo: () => ipcRenderer.invoke('app:channelInfo'),
    updateStatus: () => ipcRenderer.invoke('app:updateStatus'),
    stageUpdate: () => ipcRenderer.invoke('app:stageUpdate'),
    applyUpdate: () => ipcRenderer.invoke('app:applyUpdate'),
    rollbackUpdate: () => ipcRenderer.invoke('app:rollbackUpdate'),
    onUpdaterState: (cb: (state: {
      state: string;
      message?: string;
      error?: string;
      releaseNotes?: string;
      releaseName?: string;
      version?: string;
      phase?: 'scan' | 'copy' | 'hash' | 'complete';
      bytesDone?: number;
      bytesTotal?: number;
      filesDone?: number;
      filesTotal?: number;
    }) => void) => {
      const h = (_: unknown, s: any) => cb(s);
      ipcRenderer.on('updater:state', h);
      return () => ipcRenderer.removeListener('updater:state', h);
    },
    openUserData: () => ipcRenderer.invoke('app:openUserData'),
    openChromeConnector: () => ipcRenderer.invoke('app:openChromeConnector'),
    releaseHistory: () => ipcRenderer.invoke('app:releaseHistory'),
  },
  backup: {
    exportUserData: () => ipcRenderer.invoke('backup:exportUserData'),
    restoreUserData: () => ipcRenderer.invoke('backup:restoreUserData'),
  },
  sync: {
    exportEncrypted: (passphrase: string) => ipcRenderer.invoke('sync:exportEncrypted', passphrase),
    importEncrypted: (passphrase: string) => ipcRenderer.invoke('sync:importEncrypted', passphrase),
  },
  collab: {
    start: (opts: { sessionId: string; bindHost?: string }) => ipcRenderer.invoke('collab:start', opts),
    stop: (shareId?: string) => ipcRenderer.invoke('collab:stop', shareId),
    status: () => ipcRenderer.invoke('collab:status'),
    sendSignal: (signal: unknown) => ipcRenderer.invoke('collab:sendSignal', signal),
    onSignal: (cb: (signal: any) => void) => {
      const h = (_: unknown, signal: any) => cb(signal);
      ipcRenderer.on('collab:signal', h);
      return () => ipcRenderer.removeListener('collab:signal', h);
    },
    onPeerStatus: (cb: (info: any) => void) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('collab:peerStatus', h);
      return () => ipcRenderer.removeListener('collab:peerStatus', h);
    },
  },
  compaction: {
    requestYield: (sessionId: string, requestId: string) =>
      ipcRenderer.invoke('compaction:request-yield', { sessionId, requestId }),
  },
  contextIntelligence: {
    inspect: (sessionId: string) =>
      ipcRenderer.invoke('context-intelligence:inspect', { sessionId }) as Promise<ContextInspectorSnapshot>,
  },
  theme: { set: (mode: 'system' | 'light' | 'dark') => ipcRenderer.invoke('theme:set', mode) },
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    notify: (payload: { title: string; body: string; silent?: boolean }) =>
      ipcRenderer.invoke('window:notify', payload),
    newWindow: () => ipcRenderer.invoke('window:newWindow'),
    openSessionWindow: (sessionId: string) =>
      ipcRenderer.invoke('window:openSessionWindow', sessionId),
    openMissionControlWindow: () =>
      ipcRenderer.invoke('window:openMissionControlWindow'),
    setIncognitoMode: (on: boolean) => ipcRenderer.invoke('window:setIncognitoMode', on),
    setContentProtection: (on: boolean) => ipcRenderer.invoke('window:setContentProtection', on),
    onIncognitoChanged: (cb: (on: boolean) => void) => {
      const h = (_: unknown, on: boolean) => cb(!!on);
      ipcRenderer.on('incognito:changed', h);
      return () => ipcRenderer.removeListener('incognito:changed', h);
    },
  },
  clipboard: {
                                                                                  
                                                                                   
                                                                                       
    readImage: () => ipcRenderer.invoke('clipboard:readImage') as Promise<ClipboardImageResult>,
    writeText: (text: string) => ipcRenderer.invoke('clipboard:writeText', text),
    readText: (): Promise<string> => ipcRenderer.invoke('clipboard:readText'),
  },
  account: {
    profile: () => ipcRenderer.invoke('account:profile'),
    organizations: () => ipcRenderer.invoke('account:organizations'),
    usage: (orgId?: string) => ipcRenderer.invoke('account:usage', orgId),
    rateLimits: () => ipcRenderer.invoke('account:rateLimits'),
  },
  auth: {
    status: () => ipcRenderer.invoke('auth:status'),
    signIn: () => ipcRenderer.invoke('auth:signIn'),
    signOut: () => ipcRenderer.invoke('auth:signOut'),
  },
  accounts: {
    list: () => ipcRenderer.invoke('accounts:list'),
    add: () => ipcRenderer.invoke('accounts:add'),
    switch: (id: string) => ipcRenderer.invoke('accounts:switch', id),
    remove: (id: string) => ipcRenderer.invoke('accounts:remove', id),
  },
  routine: {
    validate: (schedule: string) => ipcRenderer.invoke('routine:validate', schedule),
    stats: () => ipcRenderer.invoke('routine:stats'),
    trigger: (payload: { id?: string; name?: string; source?: string; input?: string }) => ipcRenderer.invoke('routine:trigger', payload),
    onFire: (cb: (info: { id: string; name: string; prompt: string }) => void) => {
      const handler = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('routine:fire', handler);
      return () => ipcRenderer.removeListener('routine:fire', handler);
    },
    onSpawnSession: (cb: (info: { id: string; name: string; prompt: string }) => void) => {
      const handler = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('routine:spawn-session', handler);
      return () => ipcRenderer.removeListener('routine:spawn-session', handler);
    },
    onOriginSend: (cb: (info: { id: string; name: string; prompt: string; sessionId?: string }) => void) => {
      const handler = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('routine:origin-send', handler);
      return () => ipcRenderer.removeListener('routine:origin-send', handler);
    },
  },
  autonomous: {
    run: (opts: any) => ipcRenderer.invoke('autonomous:run', opts),
    cancel: (routineId: string) => ipcRenderer.invoke('autonomous:cancel', routineId),
    logTail: (routineId: string, lines?: number) => ipcRenderer.invoke('autonomous:logTail', routineId, lines),
    list: () => ipcRenderer.invoke('autonomous:list'),
  },
  remoteControl: {
    start: (opts: { name?: string; cwd?: string; cabSessionId?: string }) =>
      ipcRenderer.invoke('remote-control:start', opts),
    stop: (id: string) => ipcRenderer.invoke('remote-control:stop', id),
    list: () => ipcRenderer.invoke('remote-control:list'),
    log: (id: string, lastN?: number) => ipcRenderer.invoke('remote-control:log', id, lastN),
    detect: () => ipcRenderer.invoke('remote-control:detect'),
    key: (id: string, ch: string) => ipcRenderer.invoke('remote-control:key', id, ch),
    onUpdate: (cb: (info: any) => void) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('remote-control:update', h);
      return () => ipcRenderer.removeListener('remote-control:update', h);
    },
    onExit: (cb: (info: any) => void) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('remote-control:exit', h);
      return () => ipcRenderer.removeListener('remote-control:exit', h);
    },
  },
  mobile: {
    start: (opts?: number | { port?: number; bindHost?: string }) => ipcRenderer.invoke('mobile:start', opts),
    stop: () => ipcRenderer.invoke('mobile:stop'),
    status: () => ipcRenderer.invoke('mobile:status'),
    rotateToken: () => ipcRenderer.invoke('mobile:rotate-token'),
                                                                               
                                                                               
                                                                              
    onRemotePrompt: (cb: (info: { sessionId: string; prompt: string; mode?: 'send' | 'steer'; liveRequestId?: string | null; attachments?: Array<{ name: string; mime: string; dataUrl: string }> }) => void) => {
      const handler = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('cab:remote-prompt', handler);
      return () => ipcRenderer.removeListener('cab:remote-prompt', handler);
    },
                                                                                  
                                                                                      
    notifyReady: () => ipcRenderer.send('mobile-portal:renderer-ready'),
                                                                                     
                                                                                       
                                                                              
    onPortalPing: (cb: () => void) => {
      const handler = () => cb();
      ipcRenderer.on('mobile-portal:ping', handler);
      return () => ipcRenderer.removeListener('mobile-portal:ping', handler);
    },
                                                                          
    onRemoteSet: (cb: (info: { kind: 'chatControl'; sessionId: string; value: any }) => void) => {
      const handler = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('cab:remote-set', handler);
      return () => ipcRenderer.removeListener('cab:remote-set', handler);
    },
                                                                                  
                                                                                 
                                  
    onPortalRequest: (cb: (req: { reqId: string; kind: string; payload?: any }) => void) => {
      const handler = (_: unknown, req: any) => cb(req);
      ipcRenderer.on('cab:portal-request', handler);
      return () => ipcRenderer.removeListener('cab:portal-request', handler);
    },
    portalRespond: (reqId: string, data: unknown) => ipcRenderer.send('portal:response', { reqId, data }),
  },
                                                                            
  mobilePortal: {
    get: () => ipcRenderer.invoke('mobile-portal:get'),
    setEnabled: (on: boolean) => ipcRenderer.invoke('mobile-portal:set-enabled', on),
    save: (patch: { relayUrl?: string; deviceName?: string; autoStart?: boolean }) =>
      ipcRenderer.invoke('mobile-portal:save', patch),
    signIn: (email: string, password: string) => ipcRenderer.invoke('mobile-portal:sign-in', { email, password }),
    signOut: () => ipcRenderer.invoke('mobile-portal:sign-out'),
                                                                                      
                                                                                 
    forwardUserMessage: (sessionId: string, msg: { id: string; text?: string; attachments?: Array<{ name?: string; mime?: string; type?: string }> }) =>
      ipcRenderer.invoke('mobile-portal:forward-user-message', { sessionId, msg }),
    onStatus: (cb: (info: { status: string; clients: number; device: string; error?: string }) => void) => {
      const handler = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('mobile-portal:status', handler);
      return () => ipcRenderer.removeListener('mobile-portal:status', handler);
    },
  },
                                                                                    
                                                                             
                                                                       
  agentControl: {
    status: () => ipcRenderer.invoke('agent-control:status'),
    setEnabled: (on: boolean) => ipcRenderer.invoke('agent-control:set-enabled', on),
    onStatus: (cb: (info: { enabled: boolean; controlling: boolean; port: number | null; pid: number; lastAction: string | null; lastActionAt: number | null }) => void) => {
      const handler = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('agent-control:status', handler);
      return () => ipcRenderer.removeListener('agent-control:status', handler);
    },
  },
  autostart: {
    get: () => ipcRenderer.invoke('autostart:get'),
    set: (enabled: boolean) => ipcRenderer.invoke('autostart:set', enabled),
  },
  push: {
    get: () => ipcRenderer.invoke('push:get'),
    set: (patch: { enabled?: boolean; topic?: string; server?: string }) => ipcRenderer.invoke('push:set', patch),
    test: () => ipcRenderer.invoke('push:test'),
  },
  usage: {
                                                                                  
    stats: () => ipcRenderer.invoke('usage:stats'),
    clear: () => ipcRenderer.invoke('usage:clear'),
                                                                                          
    forecast: () => ipcRenderer.invoke('usage:forecast'),
                                                                               
    get: () => ipcRenderer.invoke('usage:get'),
    onChanged: (cb: (info: { headers: Record<string, string | null>; at: number }) => void) => {
      const handler = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('usage:changed', handler);
      return () => ipcRenderer.removeListener('usage:changed', handler);
    },
    openai: {
      get: () => ipcRenderer.invoke('usage:openai:get'),
      onChanged: (cb: (info: any) => void) => {
        const handler = (_: unknown, info: any) => cb(info);
        ipcRenderer.on('usage:openai', handler);
        return () => ipcRenderer.removeListener('usage:openai', handler);
      },
    },
    xai: {
      get: () => ipcRenderer.invoke('usage:xai:get'),
      onChanged: (cb: (info: any) => void) => {
        const handler = (_: unknown, info: any) => cb(info);
        ipcRenderer.on('usage:xai', handler);
        return () => ipcRenderer.removeListener('usage:xai', handler);
      },
    },
    moonshot: {
      get: () => ipcRenderer.invoke('usage:moonshot:get'),
      onChanged: (cb: (info: any) => void) => {
        const handler = (_: unknown, info: any) => cb(info);
        ipcRenderer.on('usage:moonshot', handler);
        return () => ipcRenderer.removeListener('usage:moonshot', handler);
      },
    },
  },
  orchestrator: {
    headroom: (sessionId?: string) => ipcRenderer.invoke('orchestrator:headroom', sessionId),
  },
  openai: {
    status: () => ipcRenderer.invoke('openai:status'),
    accounts: {
      list: () => ipcRenderer.invoke('openai:accountsList'),
      add: () => ipcRenderer.invoke('openai:accountsAdd'),
      switch: (id: string) => ipcRenderer.invoke('openai:accountsSwitch', id),
      remove: (id: string) => ipcRenderer.invoke('openai:accountsRemove', id),
    },
    rateLimits: () => ipcRenderer.invoke('openai:rateLimits'),
    consumeRateLimitResetCredit: () => ipcRenderer.invoke('openai:consumeRateLimitResetCredit'),
    deleteThread: (threadId: string) => ipcRenderer.invoke('openai:deleteThread', threadId),
    archiveThread: (threadId: string) => ipcRenderer.invoke('openai:archiveThread', threadId),
    unarchiveThread: (threadId: string) => ipcRenderer.invoke('openai:unarchiveThread', threadId),
    startReview: (params: { threadId: string; target?: Record<string, unknown>; delivery?: 'inline' }) =>
      ipcRenderer.invoke('openai:startReview', params),
    compactThread: (params: { threadId: string }) => ipcRenderer.invoke('openai:compactThread', params),
                                                                                 
                                                                              
                                                                  
    compactSessionThread: (params: { sessionId: string }) => ipcRenderer.invoke('codex:compact-thread', params),
    forkThread: (params: { threadId: string }) => ipcRenderer.invoke('openai:forkThread', params),
    setGoal: (params: { threadId: string; goal: string }) => ipcRenderer.invoke('openai:setGoal', params),
    clearGoal: (params: { threadId: string }) => ipcRenderer.invoke('openai:clearGoal', params),
    signIn: () => ipcRenderer.invoke('openai:signIn'),
  },
  providerAuth: {
    status: () => ipcRenderer.invoke('providerAuth:status'),
    save: (provider: 'bedrock' | 'vertex', config: Record<string, unknown>) =>
      ipcRenderer.invoke('providerAuth:save', provider, config),
    clear: (provider: 'bedrock' | 'vertex') => ipcRenderer.invoke('providerAuth:clear', provider),
  },
  permission: {
    compareAndSwap: (command: {
      sessionId: string;
      expectedEpoch: number;
      mode: PermissionMode;
      currentMode: PermissionMode;
    }) => ipcRenderer.invoke('permission:compare-and-swap', command) as Promise<PermissionAuthorityReceipt>,
    onChanged: (cb: (receipt: PermissionAuthorityReceipt) => void) => {
      const h = (_: unknown, receipt: PermissionAuthorityReceipt) => cb(receipt);
      ipcRenderer.on('permission:changed', h);
      return () => ipcRenderer.removeListener('permission:changed', h);
    },
    onRequest: (cb: (info: { id: string; toolName: string; input: unknown; risk: string; appPolicy?: { appId: string; sensitive: boolean; warning?: string } }) => void) => {
      const handler = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('permission:request', handler);
      return () => ipcRenderer.removeListener('permission:request', handler);
    },
                                                                          
                                                                          
    onDismiss: (cb: (info: { id: string }) => void) => {
      const handler = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('permission:dismiss', handler);
      return () => ipcRenderer.removeListener('permission:dismiss', handler);
    },
                                                                         
                                                                              
                                                               
    respond: (id: string, decision: 'allow' | 'deny', appDecision?: 'once' | 'always' | 'never') =>
      ipcRenderer.invoke('permission:respond', id, decision, appDecision),
  },
                                                                             
                                                                             
  computerUsePolicy: {
    list: () => ipcRenderer.invoke('computerUsePolicy:list'),
    set: (appId: string, policy: 'allow-always' | 'deny' | null) => ipcRenderer.invoke('computerUsePolicy:set', appId, policy),
    ledger: (limit?: number) => ipcRenderer.invoke('computerUsePolicy:ledger', limit),
  },
  companion: {
    getState: () => ipcRenderer.invoke('companion:get-state'),
    selectSession: (sessionId: string) => ipcRenderer.invoke('companion:select-session', sessionId),
    setExpanded: (expanded: boolean) => ipcRenderer.invoke('companion:set-expanded', expanded),
    setPinned: (pinned: boolean) => ipcRenderer.invoke('companion:set-pinned', pinned),
    send: (payload: { sessionId: string; text: string; clientMsgId: string }) => ipcRenderer.invoke('companion:send', payload),
    stop: (sessionId: string) => ipcRenderer.invoke('companion:stop', sessionId),
    replyApproval: (payload: { requestId: string; decision: 'allow' | 'deny' | 'allow-session' }) =>
      ipcRenderer.invoke('companion:reply-approval', payload),
    openMain: (sessionId?: string) => ipcRenderer.invoke('companion:open-main', sessionId),
    onState: (cb: (state: import('../src/types').CompanionState) => void) => {
      const handler = (_: unknown, state: import('../src/types').CompanionState) => cb(state);
      ipcRenderer.on('companion:state', handler);
      return () => ipcRenderer.removeListener('companion:state', handler);
    },
  },
  browser: {
                                                                           
                                                                   
    setPhoneView: (webContentsId: number, on: boolean) =>
      ipcRenderer.invoke('browser:set-phone-view', { webContentsId, on }),
    setTabUA: (webContentsId: number, mode: string) =>
      ipcRenderer.invoke('browser:setTabUA', { webContentsId, mode }),
    bindPaneToSession: (sessionId: string, webContentsId: number) =>
      ipcRenderer.invoke('browser:bindPaneToSession', sessionId, webContentsId),
    unbindPane: (webContentsId: number) =>
      ipcRenderer.invoke('browser:unbindPane', webContentsId),
    screenshot: () => ipcRenderer.invoke('browser:screenshot'),
    savePdf: (webContentsId: number, sourceUrl?: string) =>
      ipcRenderer.invoke('browser:savePdf', webContentsId, sourceUrl),
    exec: (code: string) => ipcRenderer.invoke('browser:exec', code),
    clearCookies: () => ipcRenderer.invoke('browser:clearCookies'),
    clearCache: () => ipcRenderer.invoke('browser:clearCache'),
    clearSiteData: (url: string) => ipcRenderer.invoke('browser:clearSiteData', url),
                                                                                     
                                                                                    
    signalActivity: (sessionId: string) => ipcRenderer.send('browser:operator-activity', sessionId),
    openExternal: (url: string) => ipcRenderer.invoke('browser:openExternal', url),
    installUnpackedExtension: () => ipcRenderer.invoke('browser:installUnpackedExtension'),
    installExtensionPackage: () => ipcRenderer.invoke('browser:installExtensionPackage'),
    installFromWebStore: (id: string) => ipcRenderer.invoke('browser:installFromWebStore', id),
    listExtensions: () => ipcRenderer.invoke('browser:listExtensions'),
    removeExtension: (id: string) => ipcRenderer.invoke('browser:removeExtension', id),
    openExtensionsDir: () => ipcRenderer.invoke('browser:openExtensionsDir'),
    openExtensionPopup: (id: string, anchor?: { x?: number; y?: number }) => ipcRenderer.invoke('browser:openExtensionPopup', id, anchor),
    onExtensionsChanged: (cb: () => void) => {
      const h = () => cb();
      ipcRenderer.on('browser:extensions-changed', h);
      return () => ipcRenderer.removeListener('browser:extensions-changed', h);
    },
    route: {
      getState: () => ipcRenderer.invoke('browser:route:snapshot'),
      getCatalog: () => ipcRenderer.invoke('browser:route:catalog'),
      apply: (input: import('../src/types').ManagedBrowserRouteAssignmentInput) =>
        ipcRenderer.invoke('browser:route:assign', input),
      disable: (input: import('../src/types').ManagedBrowserRouteDisableInput) =>
        ipcRenderer.invoke('browser:route:disable', input),
      refresh: () => ipcRenderer.invoke('browser:route:refresh'),
      profiles: () => ipcRenderer.invoke('browser:route:profiles'),
      bindVisibleTab: (input: { sessionId: string; tabId: string }) =>
        ipcRenderer.invoke('browser:route:profiles', { action: 'bind-visible-tab', ...input }),
      releaseVisibleTab: (input: { sessionId: string; tabId: string }) =>
        ipcRenderer.invoke('browser:route:profiles', { action: 'release-visible-tab', ...input }),
      onChanged: (cb: (state: import('../src/types').ManagedBrowserRouteState) => void) => {
        const h = (_: unknown, state: import('../src/types').ManagedBrowserRouteState) => cb(state);
        ipcRenderer.on('browser:route:changed', h);
        return () => ipcRenderer.removeListener('browser:route:changed', h);
      },
    },
    downloads: {
      list: () => ipcRenderer.invoke('browser:downloads:list'),
      open: (id: string) => ipcRenderer.invoke('browser:downloads:open', id),
      reveal: (id: string) => ipcRenderer.invoke('browser:downloads:reveal', id),
      cancel: (id: string) => ipcRenderer.invoke('browser:downloads:cancel', id),
      clear: () => ipcRenderer.invoke('browser:downloads:clear'),
      onUpdate: (cb: (list: any[]) => void) => {
        const h = (_: unknown, list: any[]) => cb(list);
        ipcRenderer.on('browser:downloads', h);
        return () => ipcRenderer.removeListener('browser:downloads', h);
      },
    },
    permissions: {
      respond: (id: string, decision: 'allow' | 'deny', remember?: boolean) =>
        ipcRenderer.invoke('browser:permission-respond', id, decision, remember),
      reset: () => ipcRenderer.invoke('browser:permission-reset'),
      onRequest: (cb: (req: { id: string; origin: string; permission: string }) => void) => {
        const h = (_: unknown, req: any) => cb(req);
        ipcRenderer.on('browser:permission-request', h);
        return () => ipcRenderer.removeListener('browser:permission-request', h);
      },
    },
  },
  hooks: {
    fire: (event: string, payload?: { tool?: string }) =>
      ipcRenderer.invoke('hooks:fire', event, payload),
  },
  deepLink: {
    onUrl: (cb: (url: string) => void) => {
      const h = (_: unknown, url: string) => cb(url);
      ipcRenderer.on('deep-link', h);
      return () => ipcRenderer.removeListener('deep-link', h);
    },
  },
  history: {
    get: () => ipcRenderer.invoke('history:get'),
    add: (entry: { url: string; title?: string; kind: 'web' | 'app' | 'project'; sessionId?: string }) =>
      ipcRenderer.invoke('history:add', entry),
    clear: () => ipcRenderer.invoke('history:clear'),
    delete: (id: string) => ipcRenderer.invoke('history:delete', id),
  },
  projects: {
    list: () => ipcRenderer.invoke('projects:list'),
    create: (name: string, description?: string, color?: string) =>
      ipcRenderer.invoke('projects:create', name, description, color),
    update: (id: string, patch: any) => ipcRenderer.invoke('projects:update', id, patch),
    delete: (id: string) => ipcRenderer.invoke('projects:delete', id),
    onChanged: (cb: () => void) => {
      const h = () => cb();
      ipcRenderer.on('projects:changed', h);
      return () => ipcRenderer.removeListener('projects:changed', h);
    },
  },
  brain: {
    open: (workspaceDir: string) => ipcRenderer.invoke('brain:open', workspaceDir),
  },
                                                                                 
                                                                                   
                                                            
  dashboards: {
    list: () => ipcRenderer.invoke('dashboards:list'),
    get: (workspaceDir: string) => ipcRenderer.invoke('dashboards:get', workspaceDir),
    rename: (id: string, name: string) => ipcRenderer.invoke('dashboards:rename', id, name),
    remove: (id: string) => ipcRenderer.invoke('dashboards:remove', id),
    create: (opts?: { name?: string; workspaceDir?: string }) => ipcRenderer.invoke('dashboards:create', opts || {}),
    importFile: (opts?: { workspaceDir?: string }) => ipcRenderer.invoke('dashboards:importFile', opts || {}),
    duplicate: (id: string) => ipcRenderer.invoke('dashboards:duplicate', id),
    onChanged: (cb: () => void) => {
      const h = () => cb();
      ipcRenderer.on('dashboards:changed', h);
      return () => ipcRenderer.removeListener('dashboards:changed', h);
    },
  },
  folders: {
    create: (projectId: string, name: string) => ipcRenderer.invoke('folders:create', projectId, name),
    update: (id: string, patch: any) => ipcRenderer.invoke('folders:update', id, patch),
    delete: (id: string) => ipcRenderer.invoke('folders:delete', id),
  },
  notifications: {
    getPolicy: () => ipcRenderer.invoke('notifications:getPolicy'),
    setPolicy: (policy: any) => ipcRenderer.invoke('notifications:setPolicy', policy),
    list: (limit?: number) => ipcRenderer.invoke('notifications:list', limit),
    markAllRead: () => ipcRenderer.invoke('notifications:markAllRead'),
    clear: () => ipcRenderer.invoke('notifications:clear'),
    onAdded: (cb: (entry: any) => void) => {
      const h = (_: unknown, entry: any) => cb(entry);
      ipcRenderer.on('notifications:added', h);
      return () => ipcRenderer.removeListener('notifications:added', h);
    },
  },
  subagentJobs: {
    history: (limit?: number) => ipcRenderer.invoke('subagentJobs:history', limit),
    get: (id: string) => ipcRenderer.invoke('subagentJobs:get', id),
  },
  actionLedger: {
    list: (filter?: { tool?: string; decision?: string; sessionId?: string; limit?: number }) =>
      ipcRenderer.invoke('actionLedger:list', filter || {}),
  },
  offline: {
    get: () => ipcRenderer.invoke('offline:get'),
    onOffline: (cb: (state: any) => void) => {
      const handler = (_event: unknown, state: any) => cb(state);
      ipcRenderer.on('offline:state', handler);
      return () => ipcRenderer.removeListener('offline:state', handler);
    },
  },
  network: {
    list: (opts?: { webContentsId?: number }) => ipcRenderer.invoke('network:list', opts || {}),
    setCapture: (on: boolean) => ipcRenderer.invoke('browser:set-net-capture', on),
    clear: (opts?: { webContentsId?: number }) => ipcRenderer.invoke('network:clear', opts || {}),
    onEvent: (cb: (ev: any) => void) => {
      const h = (_: unknown, ev: any) => cb(ev);
      ipcRenderer.on('network:event', h);
      return () => ipcRenderer.removeListener('network:event', h);
    },
  },
  bookmarks: {
    get: () => ipcRenderer.invoke('bookmarks:get'),
    add: (b: { url: string; title?: string; group?: string }) => ipcRenderer.invoke('bookmarks:add', b),
    delete: (id: string) => ipcRenderer.invoke('bookmarks:delete', id),
    setGroup: (id: string, group: string) => ipcRenderer.invoke('bookmarks:setGroup', id, group),
  },
  keybindings: {
    get: () => ipcRenderer.invoke('keybindings:get'),
    set: (binds: Record<string, string>) => ipcRenderer.invoke('keybindings:set', binds),
  },
  elxr: {
    panel: () => ipcRenderer.invoke('elxr:panel'),
    daemon: (action: string, config?: Record<string, unknown>) =>
      ipcRenderer.invoke('elxr:daemon', action, config),
    approve: (id: string, approved: boolean) => ipcRenderer.invoke('elxr:approve', id, approved),
  },
  vantage: {
    fetch: (path: string, init?: { method?: string; body?: string }) =>
      ipcRenderer.invoke('vantage:fetch', path, init),
    desk: () => ipcRenderer.invoke('vantage:desk'),
  },
  cookieSync: {
    start: () => ipcRenderer.invoke('cookieSync:start') as Promise<{ ok: boolean; expiresAt?: number; error?: string }>,
    sites: () =>
      ipcRenderer.invoke('cookieSync:sites') as Promise<{ ok: boolean; sites: Array<{ site: string; count: number }>; windowOpen: boolean }>,
    import: (sites: string[]) =>
      ipcRenderer.invoke('cookieSync:import', sites) as Promise<{ ok: boolean; imported?: number; failed?: number; sites?: number; error?: string }>,
    lastResults: () =>
      ipcRenderer.invoke('cookieSync:lastResults') as Promise<{ ok: boolean; total: number; failed: number; failures: Array<{ name: string; ok: boolean; reason?: string }> }>,
    cancel: () => ipcRenderer.invoke('cookieSync:cancel') as Promise<{ ok: boolean; error?: string }>,
  },
  platform: {
    config: (platform: string, token: string, username?: string) =>
      ipcRenderer.invoke('platform:config', platform, token, username) as Promise<{ ok: boolean; data?: any; error?: string }>,
    status: () => ipcRenderer.invoke('platform:status') as Promise<{ ok: boolean; data?: any; error?: string }>,
    remove: (platform: string) => ipcRenderer.invoke('platform:remove', platform) as Promise<{ ok: boolean; data?: any; error?: string }>,
    test: (platform: string) => ipcRenderer.invoke('platform:test', platform) as Promise<{ ok: boolean; summary?: string; data?: any; error?: string }>,
  },
  browserTabs: {
    onRequest: (cb: (info: { id: string; op: string; input: any; sessionId?: string }) => void) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('browser-tabs:request', h);
      return () => ipcRenderer.removeListener('browser-tabs:request', h);
    },
    sendResult: (id: string, result: string) => ipcRenderer.send('browser-tabs:result', { id, result }),
                                                                               
                                                                                
                                                                         
    onAbort: (cb: (info: { id: string }) => void) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('browser-tabs:abort', h);
      return () => ipcRenderer.removeListener('browser-tabs:abort', h);
    },
                                                                                 
                                                                              
                                                                                
    onBgTabs: (
      cb: (info: {
        sessionId: string;
        tabs: { url: string; openedByAgentId?: string; openedByLabel?: string }[];
        activeIndex: number;
      }) => void,
    ) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('browser:bg-tabs', h);
      return () => ipcRenderer.removeListener('browser:bg-tabs', h);
    },
  },
  agentCursor: {
    onEvent: (cb: (info: any) => void) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('agent-cursor:event', h);
      return () => ipcRenderer.removeListener('agent-cursor:event', h);
    },
  },
                                                                      
                                                                        
                                                                               
                                                                             
                                                 
  activity: {
    browserTargets: () => ipcRenderer.invoke('activity:browser-targets') as Promise<any[]>,
    onBrowserTargets: (cb: (targets: any[]) => void) => {
      const h = (_: unknown, targets: any[]) => cb(Array.isArray(targets) ? targets : []);
      ipcRenderer.on('activity:browser-targets-changed', h);
      return () => ipcRenderer.removeListener('activity:browser-targets-changed', h);
    },
    focusBrowserTarget: (targetId: string) =>
      ipcRenderer.invoke('activity:browser-target-focus', targetId) as Promise<{ ok: boolean; error?: string }>,
    muteBrowserTarget: (targetId: string, muted: boolean) =>
      ipcRenderer.invoke('activity:browser-target-mute', targetId, muted) as Promise<{ ok: boolean; error?: string; muted?: boolean }>,
    closeBrowserTarget: (targetId: string) =>
      ipcRenderer.invoke('activity:browser-target-close', targetId) as Promise<{ ok: boolean; error?: string }>,
    unmanagedWarnings: () => ipcRenderer.invoke('activity:unmanaged-list') as Promise<any[]>,
    listErrors: (opts?: { sessionId?: string; limit?: number }) =>
      ipcRenderer.invoke('errors:list', opts) as Promise<any[]>,
    clearErrors: () =>
      ipcRenderer.invoke('errors:clear') as Promise<{ ok: boolean; cleared: number }>,
    onUnmanagedWarning: (cb: (w: any) => void) => {
      const h = (_: unknown, w: any) => cb(w);
      ipcRenderer.on('activity:unmanaged-warning', h);
      return () => ipcRenderer.removeListener('activity:unmanaged-warning', h);
    },
  },
  operatorAssurance: {
    get: (sessionId?: string) =>
      ipcRenderer.invoke('operatorAssurance:get', { sessionId }) as Promise<any>,
  },
  workflow: {
    onEvent: (cb: (ev: any) => void) => {
      const h = (_: unknown, ev: any) => cb(ev);
      ipcRenderer.on('workflow:event', h);
      return () => ipcRenderer.removeListener('workflow:event', h);
    },
    recent: (parentSessionId?: string) => ipcRenderer.invoke('workflow:recent', parentSessionId),
    clear: () => ipcRenderer.invoke('workflow:clear'),
                                                                                      
    killSubagent: (agentId: string) => ipcRenderer.invoke('workflow:kill-subagent', agentId),
                                                                                   
                                                                           
    steerSubagent: (agentId: string, message: string) =>
      ipcRenderer.invoke('workflow:steer-subagent', agentId, message) as Promise<{ ok: boolean; queued?: boolean; error?: string }>,
                                                                               
                                                                                
    pauseSubagent: (agentId: string) =>
      ipcRenderer.invoke('workflow:pause-subagent', agentId) as Promise<{ ok: boolean; paused?: boolean; error?: string }>,
    resumeSubagent: (agentId: string) =>
      ipcRenderer.invoke('workflow:resume-subagent', agentId) as Promise<{ ok: boolean; resumed?: boolean; error?: string }>,
    listInterrupted: (opts?: { parentSessionId?: string; includeDismissed?: boolean }) =>
      ipcRenderer.invoke('workflow:list-interrupted', opts) as Promise<{ version: number; jobs: any[] }>,
    resumeInterrupted: (jobId: string) =>
      ipcRenderer.invoke('workflow:resume-interrupted', { jobId }) as Promise<{ ok: boolean; already?: boolean; replacementJobId?: string; error?: string }>,
    dismissInterrupted: (jobId: string) =>
      ipcRenderer.invoke('workflow:dismiss-interrupted', { jobId }) as Promise<{ ok: boolean; already?: boolean; dismissed?: boolean; error?: string }>,
                                                                                   
                                                                                              
    onSubagentDone: (cb: (info: any) => void) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('claude:subagent-done', h);
      return () => ipcRenderer.removeListener('claude:subagent-done', h);
    },
  },
                                                                          
                                                                             
                                                        
  agents: {
    globalRoster: () => ipcRenderer.invoke('agents:global-roster') as Promise<any[]>,
    onGlobalRoster: (cb: (roster: any[]) => void) => {
      const h = (_: unknown, roster: any[]) => cb(Array.isArray(roster) ? roster : []);
      ipcRenderer.on('agents:global-roster-changed', h);
      return () => ipcRenderer.removeListener('agents:global-roster-changed', h);
    },
  },
  sessionNotes: {
                                                                         
                                                                             
                                                             
    onUpdated: (cb: (info: { id: string; notes: string }) => void) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('session:notes-updated', h);
      return () => ipcRenderer.removeListener('session:notes-updated', h);
    },
  },
  agentWidget: {
    onWidget: (cb: (p: { id: string; kind: 'confirm' | 'choice' | 'diff' | 'progress'; spec: any }) => void) => {
      const h = (_: unknown, p: any) => cb(p);
      ipcRenderer.on('agent:widget', h);
      return () => ipcRenderer.removeListener('agent:widget', h);
    },
    onRenderPanel: (cb: (p: { id: string; title?: string; html?: string; chartConfig?: any }) => void) => {
      const h = (_: unknown, p: any) => cb(p);
      ipcRenderer.on('agent:render-panel', h);
      return () => ipcRenderer.removeListener('agent:render-panel', h);
    },
    onTts: (cb: (p: { text: string; stop?: boolean; sessionId?: string; voiceId?: string; engine?: 'grok' | 'system' }) => void) => {
      const h = (_: unknown, p: any) => cb(p);
      ipcRenderer.on('agent:tts', h);
      return () => ipcRenderer.removeListener('agent:tts', h);
    },
    respond: (id: string, result: unknown) => ipcRenderer.invoke('agent:widget-response', { id, result }),
  },
  agent: {
                                                                          
                                                                       
                                                                    
    onOpenFile: (cb: (info: { path: string; sessionId?: string }) => void) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('agent:open-file', h);
      return () => ipcRenderer.removeListener('agent:open-file', h);
    },
    onSetWorkspace: (cb: (info: { path: string; sessionId?: string }) => void) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('agent:set-workspace', h);
      return () => ipcRenderer.removeListener('agent:set-workspace', h);
    },
    onTodos: (
      cb: (info: { sessionId: string; todos: Array<{ content: string; status: string }> }) => void,
    ) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('agent:todos', h);
      return () => ipcRenderer.removeListener('agent:todos', h);
    },
    getTodos: (sessionId: string) => ipcRenderer.invoke('agent:getTodos', sessionId),
    clearTodos: (sessionId: string) => ipcRenderer.invoke('agent:clearTodos', sessionId),
  },
  apps: {
    detect: (dir: string) => ipcRenderer.invoke('apps:detect', dir),
    spawn: (id: string, cwd: string, command: string) => ipcRenderer.invoke('apps:spawn', { id, cwd, command }),
    stop: (id: string) => ipcRenderer.invoke('apps:stop', id),
    list: () => ipcRenderer.invoke('apps:list'),
    savedList: () => ipcRenderer.invoke('apps:savedList'),
    saveList: (data: { apps: any[] }) => ipcRenderer.invoke('apps:saveList', data),
    onLog: (id: string, cb: (text: string) => void) => {
      const h = (_: unknown, t: string) => cb(t);
      ipcRenderer.on(`apps:log:${id}`, h);
      return () => ipcRenderer.removeListener(`apps:log:${id}`, h);
    },
    onReady: (id: string, cb: (info: { url: string; port: number }) => void) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on(`apps:ready:${id}`, h);
      return () => ipcRenderer.removeListener(`apps:ready:${id}`, h);
    },
    onExit: (id: string, cb: (info: { code: number | null }) => void) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on(`apps:exit:${id}`, h);
      return () => ipcRenderer.removeListener(`apps:exit:${id}`, h);
    },
  },
  embed: {
    open: (payload: { target: string; args?: string[]; bounds?: { x: number; y: number; w: number; h: number; dpr?: number }; separateUserData?: boolean; userConsent?: boolean; sessionId?: string | null }) => ipcRenderer.invoke('embed:open', payload),
                                                                                 
                                                                                
                                                                                      
                                                                                  
    pickAndOpen: (sessionId?: string | null) => ipcRenderer.invoke('embed:pickAndOpen', { sessionId }) as Promise<{ ok: boolean; id?: string; title?: string; canceled?: boolean; error?: string }>,
                                                                                  
                                                                                       
                                                                         
    openRobloxStudio: (sessionId?: string) => ipcRenderer.invoke('embed:openRobloxStudio', { sessionId }) as Promise<{ ok: boolean; id?: string; title?: string; error?: string }>,
    setBounds: (payload: { id: string; x: number; y: number; w: number; h: number; dpr?: number }) => ipcRenderer.invoke('embed:setBounds', payload),
    show: (id: string) => ipcRenderer.invoke('embed:show', id),
    hide: (id: string) => ipcRenderer.invoke('embed:hide', id),
    focus: (id: string) => ipcRenderer.invoke('embed:focus', id),
    hostFocus: () => ipcRenderer.invoke('embed:hostFocus'),
    close: (id: string) => ipcRenderer.invoke('embed:close', id),
    list: () => ipcRenderer.invoke('embed:list'),
    screenshot: (id: string) => ipcRenderer.invoke('embed:screenshot', id) as Promise<{ ok: boolean; w?: number; h?: number; dataUrl?: string; error?: string }>,
    click: (payload: { id: string; x: number; y: number; button?: string; double?: boolean }) => ipcRenderer.invoke('embed:click', payload),
    type: (payload: { id: string; text: string }) => ipcRenderer.invoke('embed:type', payload),
    key: (payload: { id: string; vk: number; ctrl?: boolean; shift?: boolean; alt?: boolean }) => ipcRenderer.invoke('embed:key', payload),
    onOpened: (cb: (info: { id: string; title: string; sessionId?: string | null }) => void) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('embed:opened', h);
      return () => ipcRenderer.removeListener('embed:opened', h);
    },
    onExited: (cb: (info: { id: string }) => void) => {
      const h = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('embed:exited', h);
      return () => ipcRenderer.removeListener('embed:exited', h);
    },
  },
  workspace: {
    pick: () => ipcRenderer.invoke('workspace:pick') as Promise<string | null>,
    listDir: (dir: string, opts?: { showHidden?: boolean }) => ipcRenderer.invoke('workspace:listDir', dir, opts),
    walkFiles: (root: string, opts?: { max?: number }) => ipcRenderer.invoke('workspace:walkFiles', root, opts),
    searchInFiles: (
      root: string,
      query: string,
      opts?: { regex?: boolean; caseSensitive?: boolean; wholeWord?: boolean; maxResults?: number },
    ) => ipcRenderer.invoke('workspace:searchInFiles', root, query, opts),
    readFile: (path: string) => ipcRenderer.invoke('workspace:readFile', path),
    writeFile: (path: string, content: string) => ipcRenderer.invoke('workspace:writeFile', path, content),
    newFile: (dir: string, name: string) => ipcRenderer.invoke('workspace:newFile', dir, name),
    rename: (oldPath: string, newName: string) => ipcRenderer.invoke('workspace:rename', oldPath, newName),
    delete: (path: string) => ipcRenderer.invoke('workspace:delete', path),
    openInExplorer: (p: string) => ipcRenderer.invoke('workspace:openInExplorer', p),
    revealItem: (p: string) => ipcRenderer.invoke('workspace:revealItem', p),
    openPath: (p: string) => ipcRenderer.invoke('workspace:openPath', p),
    pickFileOrFolder: () => ipcRenderer.invoke('workspace:pickFileOrFolder'),
    onFileEdit: (cb: (info: any) => void) => {
      const handler = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('file:edit', handler);
      return () => ipcRenderer.removeListener('file:edit', handler);
    },
                                                                                 
                                                                     
                                                                              
                                                       
    bootstrapScan: (dir: string) => ipcRenderer.invoke('workspace:bootstrapScan', dir),
    bootstrapImport: (dir: string, picks: string[]) =>
      ipcRenderer.invoke('workspace:bootstrapImport', { dir, picks }),
  },
                                                                               
                                                                               
                                                                           
                                                                                  
                                                                               
                                                                                 
                                                           
  shell: {
    run: (sessionId: string, command: string) => ipcRenderer.invoke('shell:run', { sessionId, command }),
  },
                                                                           
                                                                        
                                                           
  terminal: {
    list: () => ipcRenderer.invoke('terminal:list'),
    create: (opts: { shell: 'cmd' | 'powershell'; cwd?: string; name?: string; cols?: number; rows?: number }) =>
      ipcRenderer.invoke('terminal:create', opts),
    attach: (id: string) => ipcRenderer.invoke('terminal:attach', { id }),
    detach: (id: string) => ipcRenderer.invoke('terminal:detach', { id }),
    input: (id: string, data: string) => ipcRenderer.invoke('terminal:input', { id, data }),
    resize: (id: string, cols: number, rows: number) =>
      ipcRenderer.invoke('terminal:resize', { id, cols, rows }),
    interrupt: (id: string) => ipcRenderer.invoke('terminal:interrupt', { id }),
    close: (id: string) => ipcRenderer.invoke('terminal:close', { id }),
    show: (id: string) => ipcRenderer.invoke('terminal:show', { id }),
    pin: (id: string, pinned: boolean) => ipcRenderer.invoke('terminal:pin', { id, pinned }),
    onData: (cb: (event: { id: string; seq: number; data: string }) => void) => {
      const handler = (_: unknown, event: { id: string; seq: number; data: string }) => cb(event);
      ipcRenderer.on('terminal:data', handler);
      return () => ipcRenderer.removeListener('terminal:data', handler);
    },
    onExit: (cb: (event: { id: string; seq?: number; code: number | null; signal?: number | null; endedAt?: number }) => void) => {
      const handler = (_: unknown, event: { id: string; seq?: number; code: number | null; signal?: number | null; endedAt?: number }) => cb(event);
      ipcRenderer.on('terminal:exit', handler);
      return () => ipcRenderer.removeListener('terminal:exit', handler);
    },
  },
  kimi: {
    signIn: () => ipcRenderer.invoke('kimi:signIn'),
    cancelSignIn: () => ipcRenderer.invoke('kimi:cancelSignIn'),
    signOut: () => ipcRenderer.invoke('kimi:signOut'),
    onProgress: (cb: (progress: {
      phase: string;
      message: string;
      user_code?: string;
      verification_uri?: string;
      verification_uri_complete?: string;
      expires_at?: number;
    }) => void) => {
      const handler = (_: unknown, progress: any) => cb(progress);
      ipcRenderer.on('kimi:oauthProgress', handler);
      return () => ipcRenderer.removeListener('kimi:oauthProgress', handler);
    },
  },
  claude: {
    chat: (payload: { strictModel?: boolean } & Record<string, unknown>) =>
      ipcRenderer.invoke('claude:chat', payload),
    cancel: async (requestId: string) => {
      const receipt = await ipcRenderer.invoke('claude:cancel', requestId) as { ok: boolean; stopped: boolean; unconsumed: string[] };
      const resetCallbacksDrained = await waitForClaudeResetOrdererIdle(claudeResetOrderer, requestId);
      return { ...receipt, resetCallbacksDrained };
    },
    cancelNow: (requestId: string) => ipcRenderer.invoke('claude:cancel', requestId) as Promise<{ ok: boolean; stopped: boolean; unconsumed: string[] }>,
    stopAfterTool: (requestId: string) => ipcRenderer.invoke('claude:stopAfterTool', requestId),
                                                                                 
                                                                               
                                                                  
    steer: (requestId: string, text: string, opts?: { assistantMessageId?: string; mode?: 'note' | 'redirect' }) =>
      ipcRenderer.invoke('claude:steer', { requestId, text, assistantMessageId: opts?.assistantMessageId, mode: opts?.mode }) as Promise<{ accepted: boolean; native?: boolean; error?: string }>,
                                                                                     
                                                                             
    setAssistantId: (requestId: string, assistantMessageId: string) =>
      ipcRenderer.invoke('claude:setAssistantId', { requestId, assistantMessageId }) as Promise<boolean>,
    // Steer lifecycle                                                         
                                                                           
    onSteer: (id: string, cb: (info: { injected?: boolean; text?: string; assistantMessageId?: string; unconsumed?: string[] }) => void) => {
      const active = createActiveClaudeCallback(cb);
      const handler = (_: unknown, info: any) => claudeResetOrderer.after(id, () => active.run(info));
      ipcRenderer.on(`claude:steer:${id}`, handler);
      return () => {
        active.deactivate();
        ipcRenderer.removeListener(`claude:steer:${id}`, handler);
      };
    },
    listModels: () => ipcRenderer.invoke('claude:listModels'),
                                                                                     
    xaiStatus: () => ipcRenderer.invoke('xai:status'),
                                                                                      
    kimiStatus: () => ipcRenderer.invoke('kimi:status'),
                                                                               
                                                                        
    pullContinuationReceipts: (sessionIds: string[]) =>
      ipcRenderer.invoke('claude:pull-continuation-receipts', sessionIds) as Promise<any[]>,
    ackContinuationReceipt: (receiptId: string) =>
      ipcRenderer.invoke('claude:ack-continuation-receipt', receiptId) as Promise<{ ok: boolean; already?: boolean; error?: string }>,
    onResumedTurn: (cb: (info: {
      sessionId: string;
      requestId: string;
      phase: 'start' | 'thinking' | 'tool_use' | 'tool_result' | 'done' | 'error' | 'reset';
      receiptId?: string;
      text?: string;
      error?: AgentFailureReceipt;
      data?: { id?: string; name?: string; input?: unknown; result?: unknown; complete?: boolean };
      ts: number;
    }) => void) => {
      const handler = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('claude:resumed-turn', handler);
      return () => ipcRenderer.removeListener('claude:resumed-turn', handler);
    },
                                                                                
                                                                  
    onBehaviorEpoch: (cb: (info: { sessionId: string; epoch: number }) => void) => {
      const handler = (_: unknown, info: any) => cb(info);
      ipcRenderer.on('claude:behavior-epoch', handler);
      return () => ipcRenderer.removeListener('claude:behavior-epoch', handler);
    },
                                                                                
                                                                              
                                                                               
    sideChat: (payload: {
      requestId: string;
      model: string;
      effort?: string;
      referenceText: string;
      userText?: string;
      history: Array<{ role: 'user' | 'assistant'; content: string }>;
    }) => ipcRenderer.invoke('claude:sideChat', payload) as Promise<{ ok: boolean }>,
    onSideChat: (
      id: string,
      cbs: {
        chunk?: (t: string) => void;
        thinking?: (t: string) => void;
        reset?: () => void;
        done?: (info: { usage?: unknown; aborted?: boolean }) => void;
        error?: (msg: string) => void;
      },
    ) => {
      const mk = (suffix: string, fn?: (d: any) => void) => {
        const handler = (_: unknown, d: any) => fn?.(d);
        ipcRenderer.on(`claude:sideChat:${suffix}:${id}`, handler);
        return () => ipcRenderer.removeListener(`claude:sideChat:${suffix}:${id}`, handler);
      };
      const offs = [
        mk('chunk', cbs.chunk),
        mk('thinking', cbs.thinking),
        mk('reset', cbs.reset),
        mk('done', cbs.done),
        mk('error', cbs.error),
      ];
      return () => offs.forEach((o) => o());
    },
    onChunk: (id: string, cb: (text: string) => void) => {
      const active = createActiveClaudeCallback(cb);
      const handler = (_: unknown, t: string) => claudeResetOrderer.after(id, () => active.run(t));
      ipcRenderer.on(`claude:chunk:${id}`, handler);
      return () => {
        active.deactivate();
        ipcRenderer.removeListener(`claude:chunk:${id}`, handler);
      };
    },
    onThinking: (id: string, cb: (text: string) => void) => {
      const active = createActiveClaudeCallback(cb);
      const handler = (_: unknown, t: string) => claudeResetOrderer.after(id, () => active.run(t));
      ipcRenderer.on(`claude:thinking:${id}`, handler);
      return () => {
        active.deactivate();
        ipcRenderer.removeListener(`claude:thinking:${id}`, handler);
      };
    },
                                                                          
                                                                          
                                                                         
    onReset: (id: string, cb: () => void | Promise<void>) => {
      const active = createActiveClaudeCallback(cb);
      const handler = () => claudeResetOrderer.reset(id, () => active.run());
      ipcRenderer.on(`claude:reset:${id}`, handler);
      return () => {
        active.deactivate();
        ipcRenderer.removeListener(`claude:reset:${id}`, handler);
      };
    },
    onDone: (id: string, cb: (info: unknown) => void) => {
      const active = createActiveClaudeCallback(cb);
      const handler = (_: unknown, info: unknown) => claudeResetOrderer.after(id, () => active.run(info));
      ipcRenderer.on(`claude:done:${id}`, handler);
      return () => {
        active.deactivate();
        ipcRenderer.removeListener(`claude:done:${id}`, handler);
      };
    },
    onError: (id: string, cb: (err: string) => void) => {
      const active = createActiveClaudeCallback(cb);
      const handler = (_: unknown, e: string) => claudeResetOrderer.after(id, () => active.run(e));
      ipcRenderer.on(`claude:error:${id}`, handler);
      return () => {
        active.deactivate();
        ipcRenderer.removeListener(`claude:error:${id}`, handler);
      };
    },
    onToolUse: (id: string, cb: (info: any) => void) => {
      const active = createActiveClaudeCallback(cb);
      const handler = (_: unknown, info: any) => claudeResetOrderer.after(id, () => active.run(info));
      ipcRenderer.on(`claude:tool_use:${id}`, handler);
      return () => {
        active.deactivate();
        ipcRenderer.removeListener(`claude:tool_use:${id}`, handler);
      };
    },
    onToolResult: (id: string, cb: (info: any) => void) => {
      const active = createActiveClaudeCallback(cb);
      const handler = (_: unknown, info: any) => claudeResetOrderer.after(id, () => active.run(info));
      ipcRenderer.on(`claude:tool_result:${id}`, handler);
      return () => {
        active.deactivate();
        ipcRenderer.removeListener(`claude:tool_result:${id}`, handler);
      };
    },
    onUsage: (id: string, cb: (info: any) => void) => {
      const active = createActiveClaudeCallback(cb);
      const handler = (_: unknown, info: any) => claudeResetOrderer.after(id, () => active.run(info));
      ipcRenderer.on(`claude:usage:${id}`, handler);
      return () => {
        active.deactivate();
        ipcRenderer.removeListener(`claude:usage:${id}`, handler);
      };
    },
    onHeartbeat: (id: string, cb: (info: {
      requestId: string;
      sessionId?: string;
      source: 'main-inflight' | 'provider-probe';
    provider?: 'claude' | 'openai' | 'xai' | 'moonshot';
      status: 'active' | 'expired';
      at: number;
      phase: 'provider' | 'tool' | 'subagent-wait';
      phaseStartedAt: number;
      lastProgressAt: number;
      hardDeadlineAt: number;
      toolNames?: string[];
      threadId?: string;
      turnId?: string | null;
      quietMs?: number;
      hardLimitMs?: number;
    }) => void) => {
      const active = createActiveClaudeCallback(cb);
      const handler = (_: unknown, info: Parameters<typeof cb>[0]) => claudeResetOrderer.after(id, () => active.run(info));
      ipcRenderer.on(`claude:heartbeat:${id}`, handler);
      return () => {
        active.deactivate();
        ipcRenderer.removeListener(`claude:heartbeat:${id}`, handler);
      };
    },
    onProviderState: (id: string, cb: (info: any) => void) => {
      const active = createActiveClaudeCallback(cb);
      const handler = (_: unknown, info: any) => claudeResetOrderer.after(id, () => active.run(info));
      ipcRenderer.on(`claude:provider_state:${id}`, handler);
      return () => {
        active.deactivate();
        ipcRenderer.removeListener(`claude:provider_state:${id}`, handler);
      };
    },
  },
};

contextBridge.exposeInMainWorld('api', api);
