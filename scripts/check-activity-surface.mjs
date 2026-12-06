                                                                           
                                                                        
                                                                            
                                                                         
                                                                          
                                                                                
                                                                              
                                                                    
                                                 
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:activity-surface FAIL: ' + m); process.exit(1); };
                                                                                        
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

const types = read('src/types.ts');
const preload = read('electron/preload.ts');
const panel = read('src/components/ActivityPanel.tsx');
const wf = read('src/components/WorkflowPanel.tsx');
const app = read('src/App.tsx');
const meta = read('src/components/chat/toolMeta.ts');
const main = read('electron/main.ts');
const registryStart = main.indexOf("type ActivityBrowserTargetKind =");
const registryEnd = main.indexOf('const sessionWebContentsMap', registryStart);
if (registryStart < 0 || registryEnd <= registryStart) fail('main activity registry section must exist as executable code');
const registry = main.slice(registryStart, registryEnd);

                                                                                           
if (!/export interface AgentBrowserTarget \{/.test(types)) fail('types.ts must declare AgentBrowserTarget');
if (!/targetId: string;/.test(types)) fail('AgentBrowserTarget must carry a STABLE targetId (never key by URL)');
if (!/audible\?: boolean;/.test(types) || !/muted\?: boolean;/.test(types)) fail('AgentBrowserTarget must carry audible + muted state');
if (!/export interface UnmanagedWorkerWarning \{/.test(types)) fail('types.ts must declare UnmanagedWorkerWarning');
if (!/activity\?: \{/.test(types)) fail('window.api.activity must be OPTIONAL (older preload/main stays tsc-safe)');

const channels = [
  'activity:browser-targets',
  'activity:browser-targets-changed',
  'activity:browser-target-focus',
  'activity:browser-target-mute',
  'activity:browser-target-close',
  'activity:unmanaged-list',
  'activity:unmanaged-warning',
];
for (const ch of channels) {
  if (!preload.includes(`'${ch}'`)) fail(`preload must wire the '${ch}' channel (main implements the same name)`);
}

                                                                              
                                                                               
                                                          
const mainHandlers = [
  'activity:browser-targets',
  'activity:browser-target-focus',
  'activity:browser-target-mute',
  'activity:browser-target-close',
  'activity:unmanaged-list',
];
for (const ch of mainHandlers) {
  if (!registry.includes(`ipcMain.handle('${ch}'`)) fail(`main must register the '${ch}' handler inside the activity registry`);
}
for (const ch of ['activity:browser-targets-changed', 'activity:unmanaged-warning']) {
  const direct = registry.includes(`.send('${ch}'`);
  const typedHelper = registry.includes(`sendActivityEvent('${ch}'`);
  if (!direct && !typedHelper) fail(`main must emit the '${ch}' event`);
}
if (!/interface ActivityBrowserTargetEntry(?:\s+extends\s+[A-Za-z0-9_]+)?\s*\{/.test(registry) || !/new Map<string, ActivityBrowserTargetEntry>\(\)/.test(registry)) {
  fail('main must own one typed stable browser-target registry');
}
if (!/const targetId\s*=\s*`browser-\$\{wc\.id\}`/.test(registry)) fail('main targetId must be stable per webContents, never derived from URL');
for (const field of ['ownerAgentId', 'ownerLabel', 'provider', 'sessionId', 'kind', 'url', 'title', 'audible', 'muted']) {
  if (!registry.includes(field)) fail(`main target snapshots must carry ${field}`);
}
if (!/did-navigate/.test(registry) || !/media-started-playing/.test(registry) || !/destroyed/.test(registry)) {
  fail('main target registry must refresh on navigation, audio, and destroy');
}
if (!/syncActivitySessionMutes\(stripped\.sessions\)/.test(main)) fail('persisted session mute must be enforced across hidden browser pools');
if (!/function emitUnmanagedWorkerWarning/.test(registry) || !/UNMANAGED_WORKER_WARNING_LIMIT/.test(registry)) {
  fail('unmanaged warnings must use one bounded, de-duplicated main helper');
}
if (!/registerActivityBrowserTarget\(backgroundWindow, meta\)/.test(main) || !/registerActivityBrowserTarget\(ghost, \{/.test(main)) {
  fail('both pooled headless windows and one-shot ghost windows must enter the same registry');
}
if (!/focusActivityBrowserTarget/.test(registry) || !/setAudioMuted/.test(registry) || !/closeActivityBrowserTarget/.test(registry)) {
  fail('main activity controls must perform real focus/adopt, mute, and close operations');
}
const focusStart = registry.indexOf('async function focusActivityBrowserTarget');
const focusEnd = registry.indexOf("ipcMain.handle('activity:browser-targets'", focusStart);
const focusBody = focusStart >= 0 && focusEnd > focusStart ? registry.slice(focusStart, focusEnd) : '';
if (!/entry\.win\.show\(\)/.test(focusBody) || !/entry\.win\.focus\(\)/.test(focusBody)) {
  fail('Focus must reveal the original BrowserWindow so live DOM, POST, and SPA state survive');
}
if (!/activityRevealedWindows\.add\(entry\.win\)/.test(focusBody) || !/entry\.kind\s*=\s*'visible'/.test(focusBody)) {
  fail('Focus must atomically transition the original target out of hidden containment before reveal');
}
if (!/detachActivityBrowserTargetFromPools\(entry\)/.test(focusBody)) {
  fail('Focus must remove an adopted target from agent hidden pools without deleting its registry identity');
}
const revealIndex = focusBody.indexOf('activityRevealedWindows.add(entry.win)');
const showIndex = focusBody.indexOf('entry.win.show()');
if (revealIndex < 0 || showIndex < 0 || revealIndex >= showIndex) {
  fail('Focus must authorize the visible transition before Electron emits show/focus containment events');
}
if (!/activityRevealedWindows\.has\(win2\)/.test(main)) {
  fail('headless containment must explicitly preserve operator-adopted BrowserWindows');
}
if (/closeActivityBrowserTarget\(targetId\)/.test(focusBody) || /cab:navigate-browser/.test(focusBody)) {
  fail('Focus must never URL-replay then destroy the original live browser target');
}

                                                                                                                                     
if (!/key=\{t\.targetId\}/.test(panel)) fail('ActivityPanel must key browser-target rows by stable targetId (duplicate URLs stay distinct)');
if (!/focusBrowserTarget/.test(panel) || !/muteBrowserTarget/.test(panel) || !/closeBrowserTarget/.test(panel)) {
  fail('ActivityPanel must offer focus/mute/close controls per target');
}
if (!/ownerLabel/.test(panel)) fail('ActivityPanel must show the owning agent (ownerLabel)');
if (!/audible && !t\.muted/.test(panel)) fail('ActivityPanel must surface live audible state (no hidden blasting audio)');
if (!/onUnmanagedWarning/.test(panel)) fail('ActivityPanel must subscribe to unmanaged provider-worker warnings');
if (!/workflow\.recent\(\)/.test(panel) && !/refreshAgents/.test(panel)) fail('ActivityPanel must summarize agents/jobs');
if (!/killSubagent/.test(panel)) fail('ActivityPanel must allow stopping a running agent');
if (!/cab:open-workflow/.test(panel)) fail('ActivityPanel must deep-link into the Workflow drawer instead of duplicating it');
if (!/targetsAvailable === false/.test(panel)) fail('ActivityPanel must truthfully show when the main activity registry is unavailable');
                                                                   
if (!/clearInterval\(timerRef\.current\)/.test(panel)) fail('ActivityPanel must tear down its poll interval');
                                                         
if (!/role="dialog"/.test(panel) || !/e\.key === 'Escape'/.test(panel)) fail('ActivityPanel must keep dialog role + Escape-to-close');

                                                                                                             
if (!/onUnmanagedWarning/.test(app)) fail('App must toast unmanaged provider-worker warnings');
if (!/Hidden agent page is playing audio/.test(app)) fail('App must toast when a hidden agent page starts playing audio');
if (!/cab:open-workflow/.test(app)) fail('App must listen for cab:open-workflow (Activity -> Workflow deep link)');
if (!/workflow\?\.onSubagentDone\?\./.test(app) || !/Agent finished:/.test(app)) {
  fail('App must keep the compact human-facing sub-agent completion notification');
}
if (/ev\?\.phase === 'start'[\s\S]{0,240}setWorkflowOpen\(true\)/.test(app)) {
  fail('sub-agent start must never auto-open the full Workflow drawer');
}

                                                                             
                                                                            
                                                              
const audioHelperStart = app.indexOf('export function reconcileAudioToastState');
const audioHelperEnd = app.indexOf('\nfunction MainAppShell', audioHelperStart);
if (audioHelperStart < 0 || audioHelperEnd <= audioHelperStart) fail('App must expose the pure audio-toast reconciliation helper before MainAppShell');
const audioHelperSource = app.slice(audioHelperStart, audioHelperEnd);
let audioHelper;
try {
  const transformed = await transform(audioHelperSource, { loader: 'tsx', format: 'esm', target: 'es2022' });
  audioHelper = await import(`data:text/javascript;base64,${Buffer.from(transformed.code).toString('base64')}`);
} catch (error) {
  fail(`audio-toast reconciliation helper must execute in the guard: ${error?.message || error}`);
}
const toasted = new Set(['closed', 'steady', 'quiet', 'muted']);
const firstBurst = audioHelper.reconcileAudioToastState(toasted, [
  { targetId: 'steady', kind: 'headless', audible: true, muted: false },
  { targetId: 'quiet', kind: 'headless', audible: false, muted: false },
  { targetId: 'muted', kind: 'headless', audible: true, muted: true },
  { targetId: 'fresh', kind: 'headless', audible: true, muted: false },
]);
if (toasted.has('closed')) fail('a target absent from the current snapshot must be pruned from audioToastedRef');
if (!toasted.has('steady') || firstBurst.has('steady')) fail('a still-present audible target must remain latched without duplicate notification');
if (toasted.has('quiet') || toasted.has('muted')) fail('present quiet/muted targets must keep the existing re-arm behavior');
if (!toasted.has('fresh') || !firstBurst.has('fresh')) fail('a new audible target must latch and request one notification');
const quietBurst = audioHelper.reconcileAudioToastState(toasted, [
  { targetId: 'fresh', kind: 'headless', audible: false, muted: false },
]);
if (toasted.has('fresh') || quietBurst.size !== 0) fail('a quiet snapshot must re-arm without notifying');
const laterBurst = audioHelper.reconcileAudioToastState(toasted, [
  { targetId: 'fresh', kind: 'headless', audible: true, muted: false },
]);
if (!toasted.has('fresh') || !laterBurst.has('fresh')) fail('a later audio burst must notify again after re-arm');

                                                                                                                                                                                  
if (!/import \{ providerForModel \} from '\.\.\/lib\/models'/.test(wf)) fail('WorkflowPanel must resolve providers via the canonical providerForModel seam');
if (/rgb\(168 85 247\)/.test(wf)) fail('WorkflowPanel must use the --provider-xai-rgb token, not the old hardcoded violet');
if (!/--provider-xai-rgb/.test(wf)) fail('WorkflowPanel xai dot must use the themeable provider token');
if (!/neutral gray - unattributed/.test(wf)) fail('WorkflowPanel unknown-provider dot must be neutral, never painted as a specific provider');
if (!/providerForModel|providerLabel/.test(panel)) fail('ActivityPanel provider labels must go through providerForModel/providerLabel');

                                                                                        
                                                                               
                                                                              
if (!/\^codex_/.test(meta)) fail('toolMeta must recognize provider-native codex_* tools');
if (/via Apex \(\$\{name\}\)/.test(meta)) fail('toolMeta codex_* label must NOT expose the raw wire name as "... via Apex (<raw name>)" - clean native verb only');
for (const [leaf, verb] of [['shell', 'Ran a command'], ['file_change', 'Edited files'], ['web_search', 'Searched the web'], ['subagent', 'Sub-agent working']]) {
  if (!meta.includes(`'${verb}'`)) fail(`toolMeta codex_${leaf} must map to the clean native label "${verb}"`);
}
                                                                              
if (!/\[a-z0-9\]\)\(\[A-Z\]/.test(meta)) fail('toolMeta codex_* fallback must split camelCase so unknown wire types never render raw');
                                                                             
                                                                            
if (!/summarizeTool/.test(wf)) fail('WorkflowPanel ToolRow must render the clean native label via summarizeTool, not the raw codex wire name');
if (!/nativeViaApex/.test(wf) || !/via Apex/.test(wf)) fail('WorkflowPanel ToolRow must still badge codex_* calls "via Apex" (truthful attribution)');

                                                                                                      
                                                                              
                                                                             
                                                  
const models = read('src/lib/models.ts');
if (!models.includes('/^bedrock([:/-]|$)/i') || !models.includes('/^vertex([:/-]|$)/i')) {
  fail("providerForModel must accept BARE 'bedrock'/'vertex' ids (anchor `([:/-]|$)`), never default them to Claude");
}
if (models.includes('/^bedrock[:/-]/i') || models.includes('/^vertex[:/-]/i')) {
  fail('old separator-only bedrock/vertex regex must not survive (bare ids would fall through to Claude)');
}

                                                                     
                                                                            
                                                                            
                             
if (!/agentId: `codex-unmanaged-/.test(registry)) {
  fail("main emitUnmanagedWorkerWarning must mirror onto the workflow stream with the 'codex-unmanaged-' agentId prefix (renderer filter keys off it)");
}
if (!/UNMANAGED_AGENT_PREFIX = 'codex-unmanaged-'/.test(panel)) fail("ActivityPanel must pin the 'codex-unmanaged-' prefix (in sync with main's mirror emit)");
if (!/if \(isUnmanagedWorkflowEvent\(ev\)\) return prev;/.test(panel)) fail('foldAgentEvent must skip unmanaged mirror events - they must never become agent rows');
if (!/warningFromWorkflowEvent/.test(panel)) fail('ActivityPanel must keep the workflow->warning fallback for older preload/main without the activity channels');

                                                           
if (/rgb\(148 155 165\)/.test(wf) || /rgb\(148 155 165\)/.test(panel)) fail('raw rgb(148 155 165) must be the --text-tertiary-rgb token');
if (/rgba\(0,\s?0,\s?0,\s?\.25\)/.test(panel)) fail('raw rgba(0,0,0,.25) inset must be the --cd-wellin token');
if (!/--text-tertiary-rgb/.test(wf)) fail('WorkflowPanel neutral dot must use rgb(var(--text-tertiary-rgb))');
if (!/--cd-wellin/.test(panel)) fail('ActivityPanel toggle well must use var(--cd-wellin)');
const css = read('src/index.css');
if (!/--text-tertiary-rgb:/.test(css) || !/--cd-wellin:/.test(css)) fail('index.css must define the tokens the activity surface consumes (--text-tertiary-rgb, --cd-wellin)');

                                                                         
                                                                              
                                                                                
                                           
if (!/tabIndex=\{-1\}/.test(panel)) fail('ActivityPanel dialog root must be focusable (tabIndex={-1})');
if (!/document\.activeElement === document\.body\) el\.focus\(\)/.test(panel)) fail('ActivityPanel must focus itself on open (Workflow drawer pattern)');
if (!/e\.key === 'Escape'\) \{ e\.stopPropagation\(\);/.test(panel)) fail('ActivityPanel Escape must stopPropagation (keyboard containment)');
if (/window\.addEventListener\('keydown'/.test(panel)) fail('ActivityPanel must not use a window-level keydown listener (contain keys in the dialog)');
if (!/document\.activeElement === document\.body\) el\.focus\(\)/.test(app)) fail('App Workflow drawer must keep its focus-on-open pattern (ActivityPanel mirrors it)');

console.log('check:activity-surface OK - truthful activity surface contract intact (targets, controls, warnings, neutral providers, via-Apex labels, review truths)');
