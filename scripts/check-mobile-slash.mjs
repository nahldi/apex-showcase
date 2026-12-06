                                        
                                                                                   
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

let failures = 0;
function assert(cond, msg) {
  if (cond) { console.log('  ok - ' + msg); }
  else { console.error('  FAIL - ' + msg); failures++; }
}

function extractNamedFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) return '';
  const brace = source.indexOf('{', start);
  if (brace < 0) return '';
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let i = brace; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  return '';
}

function evalNamedFunction(source, name) {
  const fn = extractNamedFunction(source, name);
  return fn ? new Function(`return (${fn});`)() : null;
}

                                                              
const app = read('mobile-portal/web/app.js');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const appTsx = read('src/App.tsx');
console.log('mobile-portal/web/app.js:');
assert(/const SLASH_COMMANDS = \[/.test(app), 'phone slash-command registry exists');
assert(/name: '\/btw'/.test(app), "registry includes '/btw'");
assert(/kind: 'sidechat'/.test(app), "'/btw' is kind:'sidechat'");
assert(/function renderSlashMenu\(/.test(app) && /class: 'slash-item/.test(app), 'slash menu renders slash-item entries');
assert(/function slashKeydown\(/.test(app) && /ArrowDown/.test(app.match(/function slashKeydown\([\s\S]{0,900}/)[0]), 'ArrowUp/Down/Enter keyboard driving');
assert(/function handleSlashSubmit\(/.test(app), 'composer submit routes slash commands');
assert(/handleSlashSubmit\(typed\)/.test(app), 'onPrimary intercepts slash text before send/steer/queue');
assert(/relay\.send\('sidechat\.ask'/.test(app), "/btw asks via the 'sidechat.ask' relay frame");
assert(/relay\.on\('sidechat\.result'/.test(app), "phone listens for 'sidechat.result'");
assert(/Side chat needs a desktop update/.test(app), 'not-supported desktop degrade message');
assert(/Doesn\\u2019t interrupt the agent|Doesn’t interrupt the agent/.test(app), 'panel labeled as non-interrupting');
                                                                                
                                                                                  
                                                                                
const submitFn = extractNamedFunction(app, 'handleSlashSubmit');
assert(/const CONTROL_COMMANDS = \[/.test(app), 'the phone still names its desktop-only commands');
assert(/CONTROL_COMMANDS\.indexOf\(name\) !== -1\)[\s\S]{0,400}?showToast\([\s\S]{0,240}?return true;/.test(submitFn),
  'desktop-only control commands get a toast hint and are swallowed (return true), not sent');
assert(/showToast\([^)]*,\s*name \+/.test(submitFn) || /showToast\([\s\S]{0,200}?name \+/.test(submitFn),
  'the refusal names the command the operator actually typed');
assert(submitFn.indexOf('CONTROL_COMMANDS.indexOf(name)') < submitFn.lastIndexOf('return false'),
  'the refusal branch runs BEFORE the unknown-command fallthrough (otherwise it is sent as a message)');

                                                                  
const portal = read('electron/mobilePortal.ts');
console.log('electron/mobilePortal.ts:');
assert(/case 'sidechat\.ask': \{/.test(portal), "'sidechat.ask' frame handler exists");
assert(/sideChatAsk\?: \(\s*sessionId: string,\s*question: string,\s*history: Array<\{ role: 'user' \| 'assistant'; content: string \}>,\s*context: MobileSideChatContext,?\s*\) => Promise<MobileSideChatResult>/.test(portal), 'PortalDeps sideChatAsk carries authenticated request context + AbortSignal');
assert(/notSupported: true/.test(portal), 'unwired capability degrades to notSupported (phone shows the update hint)');
assert(/this\.reply\(f, 'sidechat\.result'/.test(portal), "handler replies 'sidechat.result'");
assert(/abortSideChats/.test(portal) && /sideChatControllers/.test(portal), 'relay disconnect/presence loss aborts in-flight side chats');
assert(/clientAskId, \.\.\.payload/.test(portal) && /pendingKey = `\$\{generation\}:\$\{clientAskId\}`/.test(portal), 'relay replies + in-flight ownership bind to the page-stable clientAskId');
assert(/globalThis\.crypto\.randomUUID/.test(app) && /`btw-\$\{btwClientId\}-\$\{\(\+\+btwAskSeq\)\.toString\(36\)\}`/.test(app), 'each phone tab namespaces asks with a cryptographically random page id');

                                                                                       
console.log('electron/main.ts mobile side-chat wiring:');
assert(/async function runMobileSideChat\(/.test(main), 'mobile side-chat backend exists');
assert((main.match(/sideChatAsk:\s*runMobileSideChat/g) || []).length === 2, 'portal + LAN deps both wire sideChatAsk');
const isolatedStart = main.indexOf('async function runIsolatedSideChat(');
const isolatedEnd = main.indexOf('/** Mobile /btw:', isolatedStart);
const isolatedRunner = isolatedStart >= 0 && isolatedEnd > isolatedStart ? main.slice(isolatedStart, isolatedEnd) : '';
assert(/enableTools:\s*false/.test(isolatedRunner), 'shared isolated runner disables tools');
assert(!/sessionId\s*:/.test(isolatedRunner), 'shared isolated runner does not attach to the live session');
assert(/data = \{ found: false, archived: false, messages: \[\], complete: true, replayFence \}/.test(appTsx), 'renderer history miss returns an explicit found:false proof tied to the requested replay fence');
assert(/data = \{ found: true, archived: !!s\.isArchived, model: s\.model/.test(appTsx), 'renderer history hit returns explicit found + archived state');
const proofAt = main.indexOf('const sessionProof = resolveMobileSideChatSession(live, stored);');
const providerGateAt = main.indexOf('mobileSideChatGate.run(context.principal');
assert(proofAt >= 0 && providerGateAt > proofAt, 'main rejects invalid/archived session proof before the provider gate');

                                                                                              
console.log('mobile side-chat backend behavior:');
const gatePath = path.join(root, 'electron', 'mobileSideChatGate.ts');
let gateModule = null;
if (existsSync(gatePath)) {
  try {
    const source = readFileSync(gatePath, 'utf8');
    const js = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
    }).outputText;
    gateModule = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
  } catch (error) {
    console.error('  backend behavior loader:', error instanceof Error ? error.message : error);
  }
}
assert(!!gateModule, 'shared side-chat gate is executable outside Electron');
if (gateModule) {
  const unknown = gateModule.resolveMobileSideChatSession({ found: false, messages: [] }, undefined);
  const archived = gateModule.resolveMobileSideChatSession({ found: true, archived: true, messages: [] }, undefined);
  assert(!unknown.ok && unknown.code === 'SIDECHAT_INVALID_SESSION', 'empty renderer history cannot prove an unknown session exists');
  assert(!archived.ok && archived.code === 'SIDECHAT_ARCHIVED_SESSION', 'archived renderer session is rejected before inference');

  let timeoutAbortObserved = false;
  const gate = gateModule.createMobileSideChatGate({ maxActivePerPrincipal: 1, timeoutMs: 30 });
  const first = gate.run('principal-a', new AbortController().signal, (controller) => new Promise((_resolve, reject) => {
    controller.signal.addEventListener('abort', () => {
      timeoutAbortObserved = true;
      reject(controller.signal.reason || new Error('aborted'));
    }, { once: true });
  }));
  const busy = await gate.run('principal-a', new AbortController().signal, async () => 'must-not-run');
  const timedOut = await first;
  assert(!busy.ok && busy.code === 'SIDECHAT_BUSY', 'per-principal concurrency limit rejects excess work deterministically');
  assert(!timedOut.ok && timedOut.code === 'SIDECHAT_TIMEOUT' && timeoutAbortObserved, 'deadline aborts the provider controller and returns SIDECHAT_TIMEOUT');

  let releaseStubborn;
  const strictGate = gateModule.createMobileSideChatGate({ maxActivePerPrincipal: 1, timeoutMs: 20 });
  const stubbornTimeout = await strictGate.run('principal-stubborn', new AbortController().signal, () => new Promise((resolve) => { releaseStubborn = resolve; }));
  const blockedAfterTimeout = await strictGate.run('principal-stubborn', new AbortController().signal, async () => 'must-not-run');
  assert(!stubbornTimeout.ok && stubbornTimeout.code === 'SIDECHAT_TIMEOUT' && !blockedAfterTimeout.ok && blockedAfterTimeout.code === 'SIDECHAT_BUSY', 'timed-out work keeps its principal slot until the provider task actually settles');
  releaseStubborn();
  await new Promise((resolve) => setTimeout(resolve, 0));

  let callerAbortObserved = false;
  const caller = new AbortController();
  const cancelledPromise = gate.run('principal-b', caller.signal, (controller) => new Promise((_resolve, reject) => {
    controller.signal.addEventListener('abort', () => {
      callerAbortObserved = true;
      reject(controller.signal.reason || new Error('aborted'));
    }, { once: true });
  }));
  caller.abort(new Error('client disconnected'));
  const cancelled = await cancelledPromise;
  assert(!cancelled.ok && cancelled.code === 'SIDECHAT_CANCELLED' && callerAbortObserved, 'client AbortSignal reaches provider inference and returns SIDECHAT_CANCELLED');
}

                                                                                 
const server = read('electron/mobileServer.ts');
console.log('electron/mobileServer.ts:');
assert(/pathname === '\/mobile\/api\/sidechat'/.test(server), 'POST /mobile/api/sidechat route exists');
assert(/sideChatAsk\?: \(\s*sessionId: string,\s*question: string,\s*history: Array<\{ role: 'user' \| 'assistant'; content: string \}>,\s*context: MobileSideChatContext,?\s*\) => Promise<MobileSideChatResult>/.test(server), 'mobile server sideChatAsk carries authenticated request context + AbortSignal');
assert(/sendJSON\(res, 501, \{ error: 'side chat not available' \}\)/.test(server), "501 'side chat not available' fallback when unwired");
const jsStart = server.indexOf('const MOBILE_JS = `');
const jsOpen = server.indexOf('`', jsStart) + 1;
const jsClose = server.indexOf('\n`;', jsOpen);
assert(jsStart !== -1 && jsClose > jsOpen, 'embedded MOBILE_JS client found');
const mobileJs = server.slice(jsOpen, jsClose);
assert(/SLASH_COMMANDS = \[/.test(mobileJs) && /'\/btw'/.test(mobileJs), "embedded LAN client has its slash registry including '/btw'");
assert(/\/mobile\/api\/sidechat/.test(mobileJs), 'embedded LAN client posts to /mobile/api/sidechat');
const createSideChatHistoryStore = evalNamedFunction(mobileJs, 'createSideChatHistoryStore');
assert(!!createSideChatHistoryStore, 'embedded LAN client exposes its real per-session history store helper');
if (createSideChatHistoryStore) {
  const historyFor = createSideChatHistoryStore();
  historyFor('session-a').push({ role: 'user', content: 'alpha' });
  assert(historyFor('session-b').length === 0, 'LAN /btw history does not leak into another selected session');
  assert(historyFor('session-a')[0]?.content === 'alpha', 'LAN /btw history remains stable when returning to its session');
}
                                                                                    
                                                                            
let parseOk = true;
try { new Function(new Function('return `' + mobileJs + '\n`')()); }
catch { parseOk = false; }
assert(parseOk, 'embedded MOBILE_JS client parses as valid JavaScript');

                                                                                     
console.log('mobile-portal/web ordered /btw asks:');
const createBtwAskQueue = evalNamedFunction(app, 'createBtwAskQueue');
assert(!!createBtwAskQueue, 'relay PWA exposes its real ordered ask queue helper');
if (createBtwAskQueue) {
  const dispatched = [];
  const completed = [];
  const queue = createBtwAskQueue((item) => {
    dispatched.push(item.id);
    return `wire-${item.id}`;
  });
  queue.enqueue({ id: 'ask-a', sessionId: 'session-a', onResult: () => completed.push('ask-a') });
  queue.enqueue({ id: 'ask-b', sessionId: 'session-a', onResult: () => completed.push('ask-b') });
  assert(dispatched.join(',') === 'ask-a', 'second /btw ask waits until the first reply settles');
  assert(queue.settle('wire-ask-b', 'ask-a', { ok: true }) === false, 'out-of-order reply id cannot settle the active ask');
  assert(queue.settle('wire-ask-a', 'ask-from-another-tab', { ok: true }) === false, 'same frame id from another phone tab cannot settle this page queue');
  queue.settle('wire-ask-a', 'ask-a', { ok: true });
  assert(dispatched.join(',') === 'ask-a,ask-b', 'settling the first ask dispatches the second in order');
  queue.settle('wire-ask-b', 'ask-b', { ok: true });
  assert(completed.join(',') === 'ask-a,ask-b', 'multi-turn replies commit in enqueue order');
}

                                                                                 
console.log('Mission Control pop-out window:');
assert(/let missionControlWindow:\s*BrowserWindow\s*\|\s*null\s*=\s*null/.test(main), 'Mission Control window has one module-level singleton');
assert(/ipcMain\.handle\('window:openMissionControlWindow'/.test(main), 'Mission Control window IPC handler exists');
assert(/privilegedRendererShellUrl\('\/mission'\)/.test(main), "Mission Control window loads the '#/mission' renderer route");
assert(/openMissionControlWindow:\s*\(\)\s*=>\s*\n?\s*ipcRenderer\.invoke\('window:openMissionControlWindow'\)/.test(preload), 'preload exposes window.api.window.openMissionControlWindow()');

                                                                                        
                                                                                  
                                                                                 
                                                                   
console.log('desktop-only refusal mutation probes:');
function refusalHolds(source) {
  const fn = extractNamedFunction(source, 'handleSlashSubmit');
  if (!fn) return false;
  const at = fn.indexOf('CONTROL_COMMANDS.indexOf(name)');
  return /const CONTROL_COMMANDS = \[/.test(source)
    && at >= 0
    && /CONTROL_COMMANDS\.indexOf\(name\) !== -1\)[\s\S]{0,400}?showToast\([\s\S]{0,240}?return true;/.test(fn)
    && at < fn.lastIndexOf('return false');
}
function swallowToFallthrough(source) {
  const at = source.indexOf('if (CONTROL_COMMANDS.indexOf(name) !== -1)');
  if (at < 0) return source;
  const hit = source.indexOf('return true;', at);
  if (hit < 0) return source;
  return source.slice(0, hit) + 'return false;' + source.slice(hit + 'return true;'.length);
}
const refusalMutations = [
  ['refusal branch deleted (the command falls through and is sent to the agent as chat text)',
    app.replace(/if \(CONTROL_COMMANDS\.indexOf\(name\) !== -1\)[\s\S]*?return true;[\s\S]{0,20}?\}/, '')],
  ['refusal stops swallowing (return true -> return false, so the command is ALSO sent)',
    swallowToFallthrough(app)],
  ['refusal goes silent (toast removed, so the command vanishes with no feedback)',
    app.replace(/showToast\('warn', 'Desktop-only command'[\s\S]*?\);/, '')],
  ['CONTROL_COMMANDS list removed entirely',
    app.replace(/const CONTROL_COMMANDS = \[[^\]]*\];/, '')],
];
let refusalSurvivors = 0;
for (const [name, mutated] of refusalMutations) {
  if (refusalHolds(mutated)) { console.error('  FAIL - mutation survived: ' + name); refusalSurvivors++; failures++; }
  else console.log('  ok - mutation rejected: ' + name);
}

if (failures) {
  console.error('\ncheck-mobile-slash: ' + failures + ' FAILURE(S)');
  process.exit(1);
}
console.log('\ncheck-mobile-slash: all locked (' + (refusalMutations.length - refusalSurvivors) + '/'
  + refusalMutations.length + ' refusal mutations rejected).');
