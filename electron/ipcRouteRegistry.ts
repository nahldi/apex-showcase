   
                                                
  
                                                                                  
                                                                                  
                                                                                
                                                                    
   

import type { EffectClass } from './decisionRelations.js';

export const IPC_TYPED_SENDER_REGISTRY_FLAG = 'ipc.typedSenderRegistryV1';
export const IPC_TYPED_SENDER_REGISTRY_ENV = 'APEX_IPC_TYPED_SENDER_REGISTRY_V1';
export const IPC_TYPED_SENDER_REGISTRY_DEFAULT = true;

export type IpcWindowRole =
  | 'shell-main'
  | 'shell-session'
  | 'shell-mission'
  | 'shell-companion'
  | 'embedded-browser'
  | 'headless-browser'
  | 'extension-popup'
  | 'oauth'
  | 'utility'
  | 'unregistered';

export type IpcRouteScope = 'app' | 'companion' | 'session' | 'browser' | 'oauth' | 'extension';
export type IpcApprovalClass = 'none' | 'policy' | 'operator';
export type IpcRegistryMode = 'off' | 'shadow' | 'enforce';

export interface IpcRateBudgetV1 {
  windowMs: number;
  maxRequests: number;
  burst: number;
}

export interface IpcRouteV1 {
  schemaVersion: 'ipc_route_v1';
  channelId: string;
  allowedRoles: readonly IpcWindowRole[];
  exactShellOrigin: 'main-owned-shell-url';
  mainFramePolicy: 'main-frame-only';
  inputSchemaVersion: 'legacy-v1';
  outputSchemaVersion: 'legacy-v1';
  sideEffectClass: EffectClass;
  approvalClass: IpcApprovalClass;
  rateBudget: IpcRateBudgetV1;
  handlerIdentity: string;
  scope: IpcRouteScope;
}

export const IPC_ROUTE_CHANNELS = Object.freeze([
  "account:organizations",
  "account:profile",
  "account:rateLimits",
  "account:usage",
  "accounts:add",
  "accounts:list",
  "accounts:remove",
  "accounts:switch",
  "actionLedger:list",
  "activity:browser-target-close",
  "activity:browser-target-focus",
  "activity:browser-target-mute",
  "activity:browser-targets",
  "activity:browser-targets-changed",
  "activity:unmanaged-list",
  "activity:unmanaged-warning",
  "operatorAssurance:get",
  "agent-control:set-enabled",
  "agent-control:status",
  "agent-cursor:event",
  "agent:clearTodos",
  "agent:getTodos",
  "agent:open-file",
  "agent:render-panel",
  "agent:set-workspace",
  "agent:todos",
  "agent:tts",
  "agent:widget",
  "agent:widget-response",
  "agents:global-roster",
  "agents:global-roster-changed",
  "app:applyUpdate",
  "app:channelInfo",
  "app:lastExitDiagnosis",
  "app:openChromeConnector",
  "app:openExports",
  "app:openMemory",
  "app:openUserData",
  "app:releaseHistory",
  "app:rollbackUpdate",
  "app:stageUpdate",
  "app:updateStatus",
  "app:version",
  "apps:detect",
  "apps:list",
  "apps:saveList",
  "apps:savedList",
  "apps:spawn",
  "apps:stop",
  "attachment:pick",
  "attachment:read",
  "auth:signIn",
  "auth:signOut",
  "auth:status",
  "autonomous:cancel",
  "autonomous:list",
  "autonomous:logTail",
  "autonomous:run",
  "autostart:get",
  "autostart:set",
  "backup:exportUserData",
  "backup:restoreUserData",
  "bookmarks:add",
  "bookmarks:delete",
  "bookmarks:get",
  "bookmarks:setGroup",
  "brain:open",
  "browser-tabs:abort",
  "browser-tabs:request",
  "browser-tabs:result",
  "browser:bg-tabs",
  "browser:bindPaneToSession",
  "browser:clearCache",
  "browser:clearCookies",
  "browser:clearSiteData",
  "browser:downloads",
  "browser:downloads:cancel",
  "browser:downloads:clear",
  "browser:downloads:list",
  "browser:downloads:open",
  "browser:downloads:reveal",
  "browser:exec",
  "browser:extensions-changed",
  "browser:installExtensionPackage",
  "browser:installFromWebStore",
  "browser:installUnpackedExtension",
  "browser:listExtensions",
  "browser:net-capture-changed",
  "browser:openExtensionPopup",
  "browser:openExtensionsDir",
  "browser:openExternal",
  "browser:operator-activity",
  "browser:permission-request",
  "browser:permission-reset",
  "browser:permission-respond",
  "browser:removeExtension",
  "browser:route:assign",
  "browser:route:catalog",
  "browser:route:changed",
  "browser:route:disable",
  "browser:route:profiles",
  "browser:route:refresh",
  "browser:route:snapshot",
  "browser:savePdf",
  "browser:screenshot",
  "browser:set-net-capture",
  "browser:set-phone-view",
  "browser:setTabUA",
  "browser:unbindPane",
  "cab:auth-changed",
  "cab:autonomous-audit-template",
  "cab:bookmark-current",
  "cab:bookmarks-changed",
  "cab:browser-back",
  "cab:browser-find",
  "cab:browser-forward",
  "cab:browser-open-tab",
  "cab:browser-phone-view",
  "cab:browser-reader-mode",
  "cab:browser-send-selection",
  "cab:compact-current",
  "cab:cookie-sync-done",
  "cab:cookie-sync-received",
  "cab:cycle-view-mode",
  "cab:focus-session",
  "cab:focus-url-bar",
  "cab:force-persist-now",
  "cab:fork-session",
  "cab:keybindings-changed",
  "cab:model-fell-back",
  "cab:navigate-browser",
  "cab:new-session",
  "cab:open-effort-picker",
  "cab:open-modal",
  "cab:open-model-picker",
  "cab:open-permission-picker",
  "cab:open-settings-page",
  "cab:open-terminal",
  "cab:portal-request",
  "cab:prefill-input",
  "cab:recap-current",
  "cab:remote-prompt",
  "cab:remote-set",
  "cab:resume-last",
  "cab:set-permission-mode",
  "cab:set-workspace",
  "cab:show-context-usage",
  "cab:spaces-changed",
  "cab:stop-stream",
  "cab:toggle-scratchpad",
  "cab:toggle-voice",
  "claude:ack-continuation-receipt",
  "claude:behavior-epoch",
  "claude:cancel",
  "claude:chat",
  "claude:listModels",
  "claude:pull-continuation-receipts",
  "claude:resumed-turn",
  "claude:setAssistantId",
  "claude:sideChat",
  "claude:steer",
  "claude:stopAfterTool",
  "claude:subagent-done",
  "clipboard:readImage",
  "clipboard:readText",
  "clipboard:writeText",
  "codex:compact-thread",
  "collab:peerStatus",
  "collab:sendSignal",
  "collab:signal",
  "collab:start",
  "collab:status",
  "collab:stop",
  "compaction:request-yield",
  "companion:get-state",
  "companion:open-main",
  "companion:reply-approval",
  "companion:select-session",
  "companion:send",
  "companion:set-expanded",
  "companion:set-pinned",
  "companion:state",
  "companion:stop",
  "computerUsePolicy:ledger",
  "computerUsePolicy:list",
  "computerUsePolicy:set",
  "connectorGrant:list",
  "connectorGrant:set",
  "context-intelligence:inspect",
  "continuity:last-session",
  "cookieSync:cancel",
  "cookieSync:import",
  "cookieSync:lastResults",
  "cookieSync:sites",
  "cookieSync:start",
  "dashboards:changed",
  "dashboards:create",
  "dashboards:duplicate",
  "dashboards:get",
  "dashboards:importFile",
  "dashboards:list",
  "dashboards:remove",
  "dashboards:rename",
  "deep-link",
  "deployReceipt:list",
  "deployReceipt:revoke",
  "deployReceipt:set",
  "devSession:startupContext",
  "elxr:approval-new",
  "elxr:approval-resolved",
  "elxr:approve",
  "elxr:approve-list",
  "elxr:approve-resolve",
  "elxr:daemon",
  "elxr:panel",
  "embed:click",
  "embed:close",
  "embed:exited",
  "embed:focus",
  "embed:hide",
  "embed:hostFocus",
  "embed:key",
  "embed:list",
  "embed:open",
  "embed:openRobloxStudio",
  "embed:opened",
  "embed:pickAndOpen",
  "embed:screenshot",
  "embed:setBounds",
  "embed:show",
  "embed:type",
  "errors:clear",
  "errors:list",
  "export:session",
  "file:edit",
  "folders:create",
  "folders:delete",
  "folders:update",
  "git:applyPatch",
  "git:blame",
  "git:branches",
  "git:checkout",
  "git:commit",
  "git:createPR",
  "git:defaultBranch",
  "git:diff",
  "git:hunks",
  "git:log",
  "git:mergeFile",
  "git:show",
  "git:stageHunk",
  "git:status",
  "git:summary",
  "git:worktreeAdd",
  "git:worktreeList",
  "git:worktreeRemove",
  "git:worktreeStop",
  "github:add",
  "github:cancelSignIn",
  "github:list",
  "github:remove",
  "github:setActive",
  "github:signIn",
  "github:signedIn",
  "github:status",
  "grok:cancelSignIn",
  "grok:oauthProgress",
  "grok:realtime:audio",
  "grok:realtime:commit",
  "grok:realtime:event",
  "grok:realtime:interrupt",
  "grok:realtime:start",
  "grok:realtime:stop",
  "grok:signIn",
  "grok:signOut",
  "grok:status",
  "history:add",
  "history:clear",
  "history:delete",
  "history:get",
  "hooks:fire",
  "incognito:changed",
  "keybindings:get",
  "keybindings:set",
  "kimi:cancelSignIn",
  "kimi:oauthProgress",
  "kimi:signIn",
  "kimi:signOut",
  "kimi:status",
  "mcp:call",
  "mcp:importDesktop",
  "mcp:importFromClaude",
  "mcp:listConfig",
  "mcp:saveConfig",
  "mcp:start",
  "mcp:status",
  "mcp:status-changed",
  "mcp:stop",
  "media:dataUrl",
  "media:fetchActivatedImage",
  "media:pdfPages",
  "media:videoFrames",
  "media:videoFramesFromData",
  "memory:auto-mode-changed",
  "memory:auto-writes-changed",
  "memory:autoStatus",
  "memory:brainCapabilities",
  "memory:brainSearch",
  "memory:captureNow",
  "memory:delete",
  "memory:list",
  "memory:listAutoWrites",
  "memory:pin",
  "memory:promote",
  "memory:read",
  "memory:setAutoMode",
  "memory:undoAutoWrite",
  "memory:write",
  "memoryCenter:coreEdit",
  "memoryCenter:export",
  "memoryCenter:import",
  "memoryCenter:kvDelete",
  "memoryCenter:overview",
  "memoryCenter:search",
  "mobile-portal:forward-user-message",
  "mobile-portal:get",
  "mobile-portal:ping",
  "mobile-portal:renderer-ready",
  "mobile-portal:save",
  "mobile-portal:set-enabled",
  "mobile-portal:sign-in",
  "mobile-portal:sign-out",
  "mobile-portal:status",
  "mobile:rotate-token",
  "mobile:start",
  "mobile:status",
  "mobile:stop",
  "network:clear",
  "network:event",
  "network:list",
  "notifications:added",
  "notifications:clear",
  "notifications:getPolicy",
  "notifications:list",
  "notifications:markAllRead",
  "notifications:setPolicy",
  "offline:get",
  "offline:state",
  "openai:accountsAdd",
  "openai:accountsList",
  "openai:accountsRemove",
  "openai:accountsSwitch",
  "openai:archiveThread",
  "openai:clearGoal",
  "openai:compactThread",
  "openai:consumeRateLimitResetCredit",
  "openai:deleteThread",
  "openai:forkThread",
  "openai:rateLimits",
  "openai:setGoal",
  "openai:signIn",
  "openai:startReview",
  "openai:status",
  "openai:unarchiveThread",
  "orchestrator:headroom",
  "permission:changed",
  "permission:compare-and-swap",
  "permission:dismiss",
  "permission:request",
  "permission:respond",
  "persona:get",
  "persona:set",
  "platform:config",
  "platform:remove",
  "platform:status",
  "platform:test",
  "plugins:commitPreview",
  "plugins:commitUpdatePreview",
  "plugins:delete",
  "plugins:installFromUrl",
  "plugins:list",
  "plugins:marketplace",
  "plugins:openDir",
  "plugins:previewFile",
  "plugins:previewUpdate",
  "plugins:runSandboxed",
  "plugins:setEnabled",
  "portal:response",
  "processes:list",
  "processes:logs",
  "processes:stop",
  "procs:changed",
  "procs:clearExited",
  "procs:getConfig",
  "procs:kill",
  "procs:list",
  "procs:pin",
  "procs:setConfig",
  "projects:changed",
  "projects:create",
  "projects:delete",
  "projects:list",
  "projects:update",
  "providerAuth:clear",
  "providerAuth:save",
  "providerAuth:status",
  "push:get",
  "push:set",
  "push:test",
  "remote-control:detect",
  "remote-control:exit",
  "remote-control:key",
  "remote-control:list",
  "remote-control:log",
  "remote-control:start",
  "remote-control:stop",
  "remote-control:update",
  "routine:fire",
  "routine:origin-send",
  "routine:spawn-session",
  "routine:stats",
  "routine:trigger",
  "routine:validate",
  "session:notes-updated",
  "settings:get",
  "settings:set",
  "shell:kill",
  "shell:resize",
  "shell:run",
  "shell:start",
  "shell:write",
  "skills:catalog-changed",
  "skills:compose",
  "skills:delete",
  "skills:importFromClaude",
  "skills:installFromMarketplace",
  "skills:installFromUrl",
  "skills:ledger-changed",
  "skills:list",
  "skills:openDir",
  "skills:sessionLedger",
  "skills:setEnabled",
  "skills:setMode",
  "skills:syncFromFolder",
  "store:get",
  "store:getFullMessages",
  "store:getSessions",
  "store:hydrateOlder",
  "store:sessions-changed",
  "store:set",
  "subagentJobs:get",
  "subagentJobs:history",
  "sync:exportEncrypted",
  "sync:importEncrypted",
  "terminal:attach",
  "terminal:close",
  "terminal:create",
  "terminal:data",
  "terminal:detach",
  "terminal:exit",
  "terminal:input",
  "terminal:interrupt",
  "terminal:list",
  "terminal:pin",
  "terminal:resize",
  "terminal:show",
  "theme:changed",
  "theme:set",
  "toolImages:resolve",
  "tools:clearHealth",
  "tools:health",
  "tools:list",
  "trust:add",
  "trust:list",
  "trust:remove",
  "updater:state",
  "usage:changed",
  "usage:clear",
  "usage:forecast",
  "usage:get",
  "usage:moonshot",
  "usage:moonshot:get",
  "usage:openai",
  "usage:openai:get",
  "usage:stats",
  "usage:xai",
  "usage:xai:get",
  "vantage:desk",
  "vantage:fetch",
  "voice:transcribe",
  "window:close",
  "window:maximize",
  "window:minimize",
  "window:newWindow",
  "window:notify",
  "window:openMissionControlWindow",
  "window:openSessionWindow",
  "window:setContentProtection",
  "window:setIncognitoMode",
  "workflow:clear",
  "workflow:dismiss-interrupted",
  "workflow:event",
  "workflow:kill-subagent",
  "workflow:list-interrupted",
  "workflow:pause-subagent",
  "workflow:recent",
  "workflow:resume-interrupted",
  "workflow:resume-subagent",
  "workflow:steer-subagent",
  "workspace:bootstrapImport",
  "workspace:bootstrapScan",
  "workspace:delete",
  "workspace:listDir",
  "workspace:newFile",
  "workspace:openInExplorer",
  "workspace:openPath",
  "workspace:pick",
  "workspace:pickFileOrFolder",
  "workspace:readFile",
  "workspace:rename",
  "workspace:revealItem",
  "workspace:searchInFiles",
  "workspace:walkFiles",
  "workspace:writeFile",
  "apps:log:${id}",
  "apps:ready:${id}",
  "apps:exit:${id}",
  "claude:steer:${id}",
  "claude:sideChat:${suffix}:${id}",
  "claude:chunk:${id}",
  "claude:thinking:${id}",
  "claude:reset:${id}",
  "claude:done:${id}",
  "claude:error:${id}",
  "claude:tool_use:${id}",
  "claude:tool_result:${id}",
  "claude:usage:${id}",
  "claude:heartbeat:${id}",
  "claude:provider_state:${id}",
  "xai:status",
] as const);

const SHELL_ROLES: readonly IpcWindowRole[] = Object.freeze([
  'shell-main',
  'shell-session',
  'shell-mission',
  'shell-companion',
]);

const IPC_EFFECT_OVERRIDES = Object.freeze({
  'app:updateStatus': 'readonly',
  'apps:savedList': 'readonly',
  'memory:listAutoWrites': 'readonly',
  'deployReceipt:list': 'readonly',
  'elxr:approve-list': 'readonly',
  'notifications:markAllRead': 'external_mutation',
} satisfies Record<string, EffectClass>);

function sideEffectFor(channel: string): EffectClass {
  const override = IPC_EFFECT_OVERRIDES[channel as keyof typeof IPC_EFFECT_OVERRIDES];
  if (override) return override;
  const value = channel.toLowerCase();
  if (/^(cab:|deep-link$)/.test(value)) return 'none';
  if (/(sign-?in|sign-?out|accounts?:|providerauth|token|credential|auth:)/.test(value)) {
    return 'credential_material';
  }
  if (/(shell:|terminal:|apps:spawn|apps:stop|remote-control:|autonomous:run|collab:start|mobile:start)/.test(value)) {
    return 'process_launch';
  }
  if (/(workspace:(write|new|rename|delete|bootstrapimport)|git:(apply|commit|merge|checkout)|store:set|settings:set|plugins:(install|commit|delete)|skills:(install|compose|delete))/.test(value)) {
    return 'workspace_write';
  }
  if (/(^|:)(get|list|status|stats|read|inspect|search|detect|health|forecast|summary|diff|log|history|snapshot)(:|$)/.test(value)) {
    return 'readonly';
  }
  if (/(set|save|add|remove|delete|clear|write|open|close|start|stop|cancel|respond|approve|rotate|import|export|run|trigger|create|update|switch|pin|focus|send)/.test(value)) {
    return 'external_mutation';
  }
  return 'readonly';
}

function routeFor(channelId: string): IpcRouteV1 {
  const companion = channelId.startsWith('companion:');
  const sideEffectClass = sideEffectFor(channelId);
  const approvalClass: IpcApprovalClass =
    sideEffectClass === 'credential_material' || sideEffectClass === 'external_mutation'
      ? 'operator'
      : sideEffectClass === 'workspace_write' || sideEffectClass === 'process_launch'
        ? 'policy'
        : 'none';
  const maxRequests =
    sideEffectClass === 'credential_material' ? 20
      : sideEffectClass === 'external_mutation' ? 60
        : sideEffectClass === 'process_launch' || sideEffectClass === 'workspace_write' ? 90
          : 360;
  return Object.freeze({
    schemaVersion: 'ipc_route_v1',
    channelId,
    allowedRoles: companion ? Object.freeze(['shell-companion'] as IpcWindowRole[]) : SHELL_ROLES,
    exactShellOrigin: 'main-owned-shell-url',
    mainFramePolicy: 'main-frame-only',
    inputSchemaVersion: 'legacy-v1',
    outputSchemaVersion: 'legacy-v1',
    sideEffectClass,
    approvalClass,
    rateBudget: Object.freeze({ windowMs: 60_000, maxRequests, burst: Math.max(4, Math.ceil(maxRequests / 6)) }),
    handlerIdentity: `legacy:${channelId}`,
    scope: companion ? 'companion' : 'app',
  });
}

export const IPC_ROUTES_V1: readonly IpcRouteV1[] = Object.freeze(IPC_ROUTE_CHANNELS.map(routeFor));
const ROUTES = new Map<string, IpcRouteV1>(IPC_ROUTES_V1.map((route) => [route.channelId, route]));

interface WebContentsLike {
  id: number;
  isDestroyed?: () => boolean;
  getURL?: () => string;
}

interface SenderFrameLike {
  url?: string;
  parent?: unknown;
  isDestroyed?: () => boolean;
}

interface IpcEventLike {
  sender: WebContentsLike;
  senderFrame?: SenderFrameLike | null;
}

interface IpcMainLike {
  handle: (channel: string, listener: (event: any, ...args: any[]) => any) => any;
  on: (channel: string, listener: (event: any, ...args: any[]) => any) => any;
  removeListener?: (channel: string, listener: (event: any, ...args: any[]) => any) => any;
}

interface WindowRoleRecord {
  schemaVersion: 'ipc_window_role_v1';
  webContents: WebContentsLike;
  role: IpcWindowRole;
  expectedShellIdentity: string;
  scopes: ReadonlySet<IpcRouteScope>;
  generation: number;
}

const roleRecords = new Map<number, WindowRoleRecord>();
const rateWindows = new Map<string, { openedAt: number; count: number }>();
let generation = 0;
const installed = new WeakSet<object>();

function shellIdentity(raw: string): string {
  try {
    const parsed = new URL(raw);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol === 'http:' || protocol === 'https:') {
      return `${protocol}//${parsed.host.toLowerCase()}${parsed.pathname}`;
    }
    if (protocol === 'file:') return `file://${decodeURIComponent(parsed.pathname).replace(/\\/g, '/').toLowerCase()}`;
    return `${protocol}//${parsed.host.toLowerCase()}${parsed.pathname}`;
  } catch {
    return 'invalid:';
  }
}

export function registerIpcWebContentsRole(
  webContents: WebContentsLike,
  role: IpcWindowRole,
  options: { expectedShellUrl: string; scopes: readonly IpcRouteScope[] },
): void {
  if (!webContents || !Number.isInteger(webContents.id) || webContents.id <= 0) {
    throw new Error('IPC role registration requires a live WebContents id');
  }
  const expectedShellIdentity = shellIdentity(options.expectedShellUrl);
  if (expectedShellIdentity === 'invalid:') throw new Error('IPC role registration requires an exact shell URL');
  const record: WindowRoleRecord = {
    schemaVersion: 'ipc_window_role_v1',
    webContents,
    role,
    expectedShellIdentity,
    scopes: new Set(options.scopes),
    generation: ++generation,
  };
  roleRecords.set(webContents.id, record);
  try {
    (webContents as WebContentsLike & { once?: (event: 'destroyed', listener: () => void) => unknown }).once?.('destroyed', () => {
      if (roleRecords.get(webContents.id) === record) {
        roleRecords.delete(webContents.id);
        const prefix = `${webContents.id}:`;
        for (const key of rateWindows.keys()) {
          if (key.startsWith(prefix)) rateWindows.delete(key);
        }
      }
    });
  } catch {}
}

export function registerIpcWindowRole(
  window: { webContents: WebContentsLike },
  role: IpcWindowRole,
  options: { expectedShellUrl: string; scopes: readonly IpcRouteScope[] },
): void {
  registerIpcWebContentsRole(window.webContents, role, options);
}

export function ipcWindowRoleFor(webContents: WebContentsLike | null | undefined): IpcWindowRole {
  if (!webContents || webContents.isDestroyed?.()) return 'unregistered';
  const record = roleRecords.get(webContents.id);
  return record?.webContents === webContents ? record.role : 'unregistered';
}

function deny(reason: string): { ok: false; reason: string } {
  return { ok: false, reason };
}

function consumeRate(route: IpcRouteV1, senderId: number, role: IpcWindowRole, nowMs: number): boolean {
  const key = `${senderId}:${role}:${route.sideEffectClass}:${route.channelId}`;
  const current = rateWindows.get(key);
  if (!current || nowMs - current.openedAt >= route.rateBudget.windowMs) {
    rateWindows.set(key, { openedAt: nowMs, count: 1 });
    return true;
  }
  current.count += 1;
  return current.count <= route.rateBudget.maxRequests + route.rateBudget.burst;
}

export function validateIpcSender(
  route: IpcRouteV1,
  event: IpcEventLike,
  nowMs = Date.now(),
): { ok: true; role: IpcWindowRole } | { ok: false; reason: string } {
  const sender = event?.sender;
  if (!sender || sender.isDestroyed?.()) return deny('destroyed_sender');
  const record = roleRecords.get(sender.id);
  if (!record) return deny('unregistered_sender');
  if (record.webContents !== sender) return deny('stale_sender');
  if (!route.allowedRoles.includes(record.role)) return deny('role_mismatch');
  if (!record.scopes.has(route.scope)) return deny('scope_mismatch');
  const frame = event.senderFrame;
  if (!frame || frame.isDestroyed?.()) return deny('destroyed_frame');
  if (route.mainFramePolicy === 'main-frame-only' && frame.parent != null) return deny('subframe');
  if (shellIdentity(String(frame.url || '')) !== record.expectedShellIdentity) return deny('origin_mismatch');
  if (!consumeRate(route, sender.id, record.role, nowMs)) return deny('rate_budget');
  return { ok: true, role: record.role };
}

export function ipcRegistryMode(env = process.env): IpcRegistryMode {
  const configured = String(env[IPC_TYPED_SENDER_REGISTRY_ENV] || '').toLowerCase();
  if (configured === '0' || configured === 'false' || configured === 'off') return 'off';
  if (configured === 'shadow') return 'shadow';
  return IPC_TYPED_SENDER_REGISTRY_DEFAULT ? 'enforce' : 'off';
}

export function installIpcSenderRegistry(
  ipcMain: IpcMainLike,
  options: { mode?: IpcRegistryMode } = {},
): void {
  if (installed.has(ipcMain as object)) return;
  const mode = options.mode || ipcRegistryMode();
  const originalHandle = ipcMain.handle.bind(ipcMain);
  const originalOn = ipcMain.on.bind(ipcMain);
  const originalRemoveListener = ipcMain.removeListener?.bind(ipcMain);
  const wrappedOnListeners = new Map<string, WeakMap<Function, Function>>();
  const requireRoute = (channel: string): IpcRouteV1 => {
    const route = ROUTES.get(channel);
    if (!route) throw new Error(`Unclassified IPC channel refused at registration: ${channel}`);
    return route;
  };
  ipcMain.handle = ((channel: string, listener: (event: IpcEventLike, ...args: unknown[]) => unknown) => {
    const route = requireRoute(channel);
    return originalHandle(channel, (event, ...args) => {
      if (mode === 'off') return listener(event, ...args);
      const verdict = validateIpcSender(route, event);
      if (!verdict.ok) {
        if (mode === 'shadow') {
          console.warn(`[ipc-route-shadow] ${channel}: ${verdict.reason}`);
          return listener(event, ...args);
        }
        throw new Error(`IPC sender rejected before payload decoding: ${channel} (${verdict.reason})`);
      }
      return listener(event, ...args);
    });
  }) as IpcMainLike['handle'];
  ipcMain.on = ((channel: string, listener: (event: IpcEventLike, ...args: unknown[]) => unknown) => {
    const route = requireRoute(channel);
    const wrapped = (event: IpcEventLike, ...args: unknown[]) => {
      if (mode === 'off') return listener(event, ...args);
      const verdict = validateIpcSender(route, event);
      if (!verdict.ok) {
        if (mode === 'shadow') {
          console.warn(`[ipc-route-shadow] ${channel}: ${verdict.reason}`);
          return listener(event, ...args);
        }
        console.warn(`[ipc-route] dropped ${channel}: ${verdict.reason}`);
        return undefined;
      }
      return listener(event, ...args);
    };
    let channelListeners = wrappedOnListeners.get(channel);
    if (!channelListeners) {
      channelListeners = new WeakMap();
      wrappedOnListeners.set(channel, channelListeners);
    }
    channelListeners.set(listener, wrapped);
    return originalOn(channel, wrapped);
  }) as IpcMainLike['on'];
  if (originalRemoveListener) {
    ipcMain.removeListener = ((channel: string, listener: Function) => {
      const wrapped = wrappedOnListeners.get(channel)?.get(listener) ?? listener;
      wrappedOnListeners.get(channel)?.delete(listener);
      return originalRemoveListener(channel, wrapped as (event: any, ...args: any[]) => any);
    }) as NonNullable<IpcMainLike['removeListener']>;
  }
  installed.add(ipcMain as object);
}

export function resetIpcRouteRegistryForTests(): void {
  roleRecords.clear();
  rateWindows.clear();
  generation = 0;
}
