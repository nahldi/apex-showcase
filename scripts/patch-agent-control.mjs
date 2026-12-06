                                                                         
                                                                        
                                                                      
import fs from 'node:fs';
import path from 'node:path';

const file = path.resolve('electron/main.ts');
let src = fs.readFileSync(file, 'utf-8');
const before = src;
const results = [];

function replaceOnce(anchor, insert, tag, { after = true } = {}) {
  if (src.includes(insert.trim().split('\n')[0])) { results.push(`SKIP (already present): ${tag}`); return; }
  const idx = src.indexOf(anchor);
  if (idx === -1) { throw new Error(`ANCHOR NOT FOUND for ${tag}: ${anchor.slice(0, 80)}`); }
  if (src.indexOf(anchor, idx + anchor.length) !== -1) { throw new Error(`ANCHOR NOT UNIQUE for ${tag}`); }
  if (after) {
    src = src.slice(0, idx + anchor.length) + insert + src.slice(idx + anchor.length);
  } else {
    src = src.slice(0, idx) + insert + src.slice(idx);
  }
  results.push(`OK: ${tag}`);
}

                                                                           
const importAnchor = `import { MobilePortal, type PortalStatus, type SessionMetaLite, type HistoryMsg, type HistoryResult, type FileEntryLite, type MobileAppErrorCode, type ProviderState, type PortalToolDetail, type PortalToolDetailResult } from './mobilePortal.js';`;
replaceOnce(
  importAnchor,
  `\nimport { AgentControl, type AgentControlStatus, type AgentControlStateSummary } from './agentControl.js';`,
  'import',
);

                                                  
const declAnchor = `let mobilePortal: MobilePortal | null = null;`;
replaceOnce(
  declAnchor,
  `\n// Agent Control — opt-in localhost control surface for the in-app agent.\n// Null until the operator toggles it on (or boot auto-restore re-enables it).\nlet agentControl: AgentControl | null = null;`,
  'decl',
);

                                                                                         
const handlerAnchor = `// Interactive widget responses from the renderer (resolves an awaiting tool).\nipcMain.handle('agent:widget-response',`;
const handlerBlock = `// --- Agent Control: opt-in localhost surface the in-app agent drives ------
function broadcastAgentControlStatus(status: AgentControlStatus) {
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed()) continue;
    try { w.webContents.send('agent-control:status', status); } catch {}
  }
}
function buildAgentControlSummary(): AgentControlStateSummary {
  try {
    const store = readWholeStoreCompat() as { sessions?: Array<{ id: string; title?: string; isArchived?: boolean }> };
    const sessions = (store.sessions || [])
      .filter((s) => s && s.id && !s.isArchived)
      .map((s) => ({ id: s.id, title: s.title }));
    return { sessions, activeSessionId: readFocusedSessionId() || null };
  } catch { return { sessions: [], activeSessionId: null }; }
}
function ensureAgentControl(): AgentControl {
  if (!agentControl) {
    agentControl = new AgentControl({
      userDataDir,
      getWindow: () => (win && !win.isDestroyed() ? win : (BrowserWindow.getAllWindows().find((x) => !x.isDestroyed()) || null)),
      getStateSummary: () => buildAgentControlSummary(),
      onStatus: (st) => broadcastAgentControlStatus(st),
      log: (...a: unknown[]) => console.log(...a),
    });
  }
  return agentControl;
}
const agentControlIdleStatus = (): AgentControlStatus => ({ enabled: false, controlling: false, port: null, pid: process.pid, lastAction: null, lastActionAt: null });
ipcMain.handle('agent-control:status', () => (agentControl ? agentControl.status() : agentControlIdleStatus()));
ipcMain.handle('agent-control:set-enabled', async (_e, on: boolean) => {
  try {
    const ac = ensureAgentControl();
    const st = on ? await ac.enable() : await ac.disable();
    const cur = readJson<Record<string, unknown>>(settingsFile, {});
    writeJson(settingsFile, { ...cur, agentControlEnabled: !!on });
    return { ok: true, ...st };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message || e), ...agentControlIdleStatus() };
  }
});

`;
replaceOnce(handlerAnchor, handlerBlock, 'handlers', { after: false });

                                                       
const bootAnchor = `try { initMobilePortal(); } catch (e) { console.warn('[mobile-portal] init failed', e); }`;
replaceOnce(
  bootAnchor,
  `\n  try { if (readJson<{ agentControlEnabled?: boolean }>(settingsFile, {}).agentControlEnabled) void ensureAgentControl().enable(); } catch (e) { console.warn('[agent-control] boot restore failed', e); }`,
  'boot',
);

if (src !== before) {
  fs.writeFileSync(file, src, 'utf-8');
  console.log('PATCHED electron/main.ts');
} else {
  console.log('NO CHANGE (all sections already present)');
}
console.log(results.join('\n'));
