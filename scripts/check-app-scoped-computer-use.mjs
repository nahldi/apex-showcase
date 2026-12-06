                                                            
                                                                            
                                                                          
                                                                        
                                                                              
                                                                           
                                                                              
          
                                                                             
                                                                      
                                                                           
                                                       
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

function read(file) {
                                                                     
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

let failed = 0;
function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    failed = 1;
  }
}

const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const prompt = read('src/components/PermissionPrompt.tsx');
const pkg = JSON.parse(read('package.json'));

const approvalRuntime = spawnSync(process.execPath, ['scripts/check-computer-use-approval-runtime.mjs'], {
  cwd: process.cwd(),
  encoding: 'utf8',
  timeout: 30_000,
  windowsHide: true,
});
assert(!approvalRuntime.error && approvalRuntime.status === 0,
  `real computer_use approval classifier guard must pass: ${(approvalRuntime.stderr || approvalRuntime.error?.message || '').trim()}`);

                                                                                
const secStart = main.indexOf('// --- APP-SCOPED COMPUTER-USE POLICY (RE-BUILD Item 12)');
const secEnd = main.indexOf('// --- end app-scoped computer-use policy');
assert(secStart >= 0 && secEnd > secStart, 'main.ts must contain the delimited app-scoped computer-use policy section');
const section = secStart >= 0 && secEnd > secStart ? main.slice(secStart, secEnd) : '';
assert(!/[^\x00-\x7f]/.test(section), 'policy section in main.ts must be ASCII-only');
assert(!/[^\x00-\x7f]/.test(fs.readFileSync('scripts/check-app-scoped-computer-use.mjs', 'utf8')), 'this guard file must be ASCII-only');

                                                                                
assert(/const NATIVE_APP_ACTING_TOOLS = new Set\(\['app_open', 'app_embed_click', 'app_embed_type', 'app_embed_key'\]\)/.test(section),
  'NATIVE_APP_ACTING_TOOLS must cover app_open + app_embed_click/type/key');
assert(/const NATIVE_APP_GATED_TOOLS = new Set\(\['computer_use', 'computer', 'app_screenshot', \.\.\.NATIVE_APP_ACTING_TOOLS\]\)/.test(section),
  'NATIVE_APP_GATED_TOOLS must cover computer_use, computer alias, app_screenshot and the acting set');
assert(/async function resolveNativeAppIdentity\(/.test(section), 'resolveNativeAppIdentity must exist');
assert(/function normalizeAppId\(/.test(section), 'normalizeAppId must exist');
assert(/embeds\.get\(String\(input\.id \|\| ''\)\)/.test(section), 'embed identity must come from the real embeds registry (embed target exe)');
assert(/foregroundAppIdentity\(\)/.test(section) && /GetForegroundWindow/.test(section),
  'computer_use input actions must resolve the foreground window owner');
assert(/windowSourceName\(/.test(section) && /desktopCapturer\.getSources/.test(section),
  'screenshot targets must resolve the window-source name');

                                                                                
function extractFn(name) {
  const re = new RegExp(`function ${name}\\([^)]*\\)[^{]*\\{`);
  const m = re.exec(section);
  if (!m) return null;
  let depth = 0;
  for (let i = m.index; i < section.length; i++) {
    if (section[i] === '{') depth++;
    else if (section[i] === '}') { depth--; if (depth === 0) return section.slice(m.index, i + 1); }
  }
  return null;
}
const normSrcTs = extractFn('normalizeAppId');
assert(!!normSrcTs, 'normalizeAppId source must be extractable');
const patStart = section.indexOf('const SENSITIVE_APP_PATTERNS');
const patOpen = section.indexOf('[', patStart);
const patClose = section.indexOf('];', patOpen);
assert(patStart >= 0 && patOpen > patStart && patClose > patOpen, 'SENSITIVE_APP_PATTERNS array must be extractable');
if (normSrcTs && patClose > patOpen) {
                                                                                 
  const normSrcJs = normSrcTs
    .replace('function normalizeAppId(raw: string): string', 'function normalizeAppId(raw)');
  let patterns = [];
  let normalizeAppId = null;
  try {
    patterns = new Function(`return ${section.slice(patOpen, patClose + 1)};`)();
    normalizeAppId = new Function(`${normSrcJs}; return normalizeAppId;`)();
  } catch (e) {
    assert(false, `shipped identity code failed to execute: ${e.message}`);
  }
  if (normalizeAppId) {
    assert(normalizeAppId('C:\\Tools\\KeePass.exe') === 'keepass', 'normalizeAppId must map an exe path to its stable basename id');
    assert(normalizeAppId('') === 'unknown-app', 'normalizeAppId must map empty input to unknown-app');
    assert(normalizeAppId('ms-settings:privacy') === 'ms-settings', 'normalizeAppId must map a protocol target to its scheme');
    assert(normalizeAppId('https://example.com/page') === 'example.com', 'normalizeAppId must map a URL to its hostname');
    assert(normalizeAppId('notepad') === 'notepad', 'normalizeAppId must keep a bare app name');
  }
  assert(Array.isArray(patterns) && patterns.length >= 20, 'SENSITIVE_APP_PATTERNS must be a substantive built-in list');
  const hit = (s) => patterns.some((re) => re.test(s));
  assert(hit('keepass') && hit('1password') && hit('bitwarden'), 'password managers must be sensitive');
  assert(hit('consent') && hit('credentialuibroker') && hit('regedit'), 'OS credential/security surfaces must be sensitive');
  assert(hit('paypal') && hit('my bank app'), 'financial surfaces must be sensitive');
  assert(!hit('notepad') && !hit('mspaint'), 'ordinary apps must NOT be sensitive');
}

                                                                                
const gateIdx = main.indexOf('await classifyNativeAppAction(name, input, permissionMode, sessionId)');
const decisionIdx = main.indexOf('const decision = await requestPermission(name, input, permissionMode, signal, appGateMeta);');
const preHookIdx = main.indexOf("fireHooks('pre-tool-use', { tool: name });");
assert(gateIdx > 0, 'runToolInner must call classifyNativeAppAction on the shared host dispatch path');
assert(preHookIdx > 0 && gateIdx > preHookIdx, 'the app gate must run inside runToolInner (after pre-tool-use hooks)');
assert(decisionIdx > gateIdx, 'app-identity classification must happen BEFORE the permission decision');
assert(main.includes('const decision = await requestPermission(name, input, permissionMode, signal, appGateMeta);'),
  'the permission decision must flow through the ONE existing requestPermission call site (single prompt path)');
                                                                            
                                                                         
                                                                        
                                                                              
                                                                             
                                                                          
{
  const trustedLine = /if \(appPolicy\?\.trusted\) return ([^\n;]+);/.exec(main);
  assert(!!trustedLine,
    'requestPermission must honor stored per-app trust via the trusted short-circuit');
  const expr = trustedLine[1].trim();
  const bareAllow = expr === "'allow'";
  const auditedAllow = /^finishPermission\('allow',[^)]*,\s*'auto-allow'\)$/.test(expr);
  assert(bareAllow || auditedAllow,
    `the trusted short-circuit must resolve to an ALLOW verdict (bare or audited auto-allow); found: ${expr}`);
  if (auditedAllow) {
                                                                          
                                                                       
    assert(/const finishPermission = \([\s\S]{0,400}?\): 'allow' \| 'deny' => \{[\s\S]{0,400}?return decision;\s*\};/.test(main),
      'finishPermission must return its decision argument verbatim (no verdict rewriting)');
  }
                                                                 
  assert(trustedLine.index < decisionIdx,
    'the trusted short-circuit must run before the permission decision/prompt');
}
                                                                           
                                                      
const trustedGrants = (main.match(/appGateMeta = \{ appId: appGate\.appId, sensitive: appGate\.sensitive, sessionId, trusted: true \};/g) || []).length;
assert(trustedGrants === 2, `trusted must be granted exactly on the force-prompt-approved and stored-trust branches (found ${trustedGrants})`);
assert(/appGate\.verdict === 'default' && appGate\.acting/.test(main)
  && main.includes('appGateMeta = { appId: appGate.appId, sensitive: appGate.sensitive, sessionId };'),
  'the default path must ENRICH the existing prompt with per-app metadata (no trusted flag), not add a second prompt');
const denyBlock = /if \(appGate\.verdict === 'deny'\) \{[\s\S]{0,600}?return `permission denied: the per-app policy/.exec(main);
assert(!!denyBlock, 'a stored per-app deny must refuse before any prompt or execution');
assert(denyBlock ? denyBlock.index < decisionIdx : false, 'the deny refusal must precede the permission decision');

                                                                                
assert(/computer-use-app-policy\.json/.test(section), 'per-app policies must persist under userData');
const writeFn = extractFn('writeComputerUseAppPolicies');
                                                                                
                                                                              
                                                                      
                                                                                



function extractFnFromMain(name) {
  const m = new RegExp(`function ${name}\\([^)]*\\)[^{]*\\{`).exec(main);
  if (!m) return null;
  let depth = 0;
  for (let i = m.index; i < main.length; i++) {
    if (main[i] === '{') depth++;
    else if (main[i] === '}') { depth--; if (depth === 0) return main.slice(m.index, i + 1); }
  }
  return null;
}
const sharedAtomicWriter = extractFnFromMain('atomicWriteSync');
const inlineAtomic = !!writeFn && /\.tmp/.test(writeFn) && /renameSync/.test(writeFn);
const delegatedAtomic = !!writeFn
  && /atomicWriteSync\(\s*computerUsePolicyFile/.test(writeFn)
  && !!sharedAtomicWriter
  && /atomicTmpPath\(file\)/.test(sharedAtomicWriter)
  && /fs\.fsyncSync\(fd\)/.test(sharedAtomicWriter)
  && /atomicRenameWithRetry\(tmp, file\)/.test(sharedAtomicWriter);
assert(inlineAtomic || delegatedAtomic, 'policy store writes must be atomic (tmp + rename, or the shared fsync+unique-tmp atomicWriteSync)');
assert(!/computerUsePolicyFile \+ '\.tmp'/.test(main), 'policy store must not use a FIXED tmp path (two writers would collide)');
assert(/'allow-always' \| 'deny'/.test(section), 'store must model allow-always and deny');
assert(/const computerUseAllowOnce = new Set<string>\(\)/.test(section), 'allow-once must be a session-scoped in-memory grant');
const setFn = extractFn('setComputerUseAppPolicy');
assert(!!setFn && /policy === 'allow-always' && isSensitiveAppId\(id\)/.test(setFn) && /if \(!id \|\| id === 'unknown-app'\) return;/.test(setFn),
  'setComputerUseAppPolicy must refuse allow-always for sensitive apps and any grant for unknown-app');

                                                                                
const classifyFn = extractFn('classifyNativeAppAction') || (section.includes('async function classifyNativeAppAction') ? section.slice(section.indexOf('async function classifyNativeAppAction')) : '');
assert(/sensitive && !\(acting && permissionMode === 'plan'\)/.test(section) && /verdict = 'force-prompt'/.test(section),
  'classify must route sensitive apps to force-prompt');
assert(/appId === 'unknown-app'/.test(section), 'unknown identities must get the stricter default');
const approvalStart = section.indexOf('async function requestAppPolicyApproval');
assert(approvalStart >= 0, 'requestAppPolicyApproval must exist');
const approvalBody = approvalStart >= 0 ? section.slice(approvalStart, section.indexOf('\n}\n', approvalStart)) : '';
assert(approvalBody.length > 0 && !/return 'allow'/.test(approvalBody),
  'requestAppPolicyApproval must NEVER auto-allow (no unconditional allow return in any permissionMode)');
assert(!/bypassPermissions|dontAsk|acceptEdits/.test(approvalBody),
  'requestAppPolicyApproval must not consult permissionMode auto-allow branches at all');
assert(/pendingPermissions\.set\(id, \{ cb: finish/.test(approvalBody) && /permission:request/.test(approvalBody),
  'requestAppPolicyApproval must go through the real renderer prompt channel');

                                                                                 
assert(/computer-use-ledger\.jsonl/.test(section), 'the action ledger must live under userData as JSONL');
const appendFn = extractFn('appendComputerUseLedger');
assert(!!appendFn && /appendFileSync/.test(appendFn), 'ledger writes must be append-only (appendFileSync)');
                                                                              
                                                                             
assert(!!appendFn && /renameSync\(computerUseLedgerFile, rotated\)/.test(appendFn) && /computerUseLedgerFile \+ '\.1'/.test(appendFn),
  'the ledger must rotate the full file to <name>.1 at the byte cap');
assert(!!appendFn && !/writeFileSync/.test(appendFn) && !/TRIM_LINES/.test(appendFn) && !/slice\(/.test(appendFn),
  'NEGATIVE: appendComputerUseLedger must never rewrite/truncate live ledger content (no writeFileSync/trim/slice)');
assert(/function readComputerUseLedger\(/.test(section), 'a ledger reader must exist');
const readLedgerFn = extractFn('readComputerUseLedger');
assert(!!readLedgerFn && /computerUseLedgerFile \+ '\.1'/.test(readLedgerFn),
  'readComputerUseLedger must top up from the rotated .1 generation after a rollover');
assert(/ipcMain\.handle\('computerUsePolicy:ledger'/.test(section), 'the ledger must be exposed over a read bridge');
assert(/ipcMain\.handle\('computerUsePolicy:list'/.test(section) && /ipcMain\.handle\('computerUsePolicy:set'/.test(section),
  'policy list/set bridges must exist');
                                                                               
                                                   
const ledgerCalls = (main.match(/appendComputerUseLedger\(\{/g) || []).length;
assert(ledgerCalls >= 3, `runToolInner must record deny + prompt-deny + resolved outcomes (found ${ledgerCalls} appendComputerUseLedger call sites)`);

                                                                                 
assert(/ipcMain\.handle\('permission:respond', \(_e, id: string, decision: 'allow' \| 'deny', appDecision\?: 'once' \| 'always' \| 'never'\)/.test(main),
  'permission:respond must accept the per-app decision');
assert(/appDecision === 'always' && decision === 'allow' && !appMeta\.sensitive/.test(main),
  'allow-always must persist only for non-sensitive apps on an allow');
assert(/computerUseAllowOnce\.add\(computerUseAllowOnceKey\(appMeta\.sessionId, appMeta\.appId\)\)/.test(main),
  'allow-once must record a session-scoped grant');
assert(/appDecision === 'never' && decision === 'deny'/.test(main) && /setComputerUseAppPolicy\(appMeta\.appId, 'deny'\)/.test(main),
  'never must persist a per-app deny');

                                                                                  
assert(/computerUsePolicy:\s*\{/.test(preload)
  && /ipcRenderer\.invoke\('computerUsePolicy:list'\)/.test(preload)
  && /ipcRenderer\.invoke\('computerUsePolicy:set', appId, policy\)/.test(preload)
  && /ipcRenderer\.invoke\('computerUsePolicy:ledger', limit\)/.test(preload),
  'preload must expose the computerUsePolicy list/set/ledger bridges');
assert(/ipcRenderer\.invoke\('permission:respond', id, decision, appDecision\)/.test(preload),
  'preload respond must forward the per-app decision');

                                                                                   
assert(/cur\.appPolicy/.test(prompt), 'PermissionPrompt must surface the resolved app identity');
assert(/decide\('allow', 'once'\)/.test(prompt) && /decide\('allow', 'always'\)/.test(prompt) && /decide\('deny', 'never'\)/.test(prompt),
  'PermissionPrompt must offer allow-once / allow-always / deny-for-this-app');
assert(/cur\.appPolicy && !cur\.appPolicy\.sensitive/.test(prompt),
  'PermissionPrompt must hide the always-allow grant for sensitive apps');
assert(/window\.api\.permission\.respond\(id, d, appDecision\)/.test(prompt),
  'PermissionPrompt must forward the per-app decision over the bridge');

                                                                                    
assert(/appPolicy\?: ComputerUsePolicyPromptMeta/.test(types), 'PermissionRequest must carry the app-policy prompt metadata');
assert(/interface ComputerUsePolicyPromptMeta/.test(types) && /interface ComputerUseLedgerEntry/.test(types) && /interface ComputerUseAppPolicy/.test(types),
  'ComputerUsePolicy* types must exist');

                                                                                    
assert(/function pointOverApexWindow\(/.test(main) && /const CURSOR_GUARD_MSG/.test(main),
  'the cursor-hijack guard must still exist');
const cursorChecks = (main.match(/if \(pointOverApexWindow\(p\.x, p\.y\)\) return CURSOR_GUARD_MSG;/g) || []).length;
assert(cursorChecks >= 3, `runComputerUseTool must still check the cursor guard on every mouse path (found ${cursorChecks})`);
assert(/computer_use:\s*'high'/.test(main) && /computer:\s*'high'/.test(main), 'computer_use must remain high-risk');
assert(pkg.scripts['check:app-scoped-computer-use'] === 'node scripts/check-app-scoped-computer-use.mjs',
  'guard must be registered in package.json');

                                                                              
                                                                          
                                                                              
function extractSet(name) {
  const start = section.indexOf(`const ${name} = new Set(`);
  if (start < 0) return null;
  const close = section.indexOf(']);', start);
  if (close < 0) return null;
  try {
    return new Function(`return new Set(${section.slice(section.indexOf('[', start), close + 1)});`)();
  } catch {
    return null;
  }
}

                                                                            
const coordSet = extractSet('COMPUTER_USE_COORDINATE_ACTIONS');
assert(!!coordSet, 'COMPUTER_USE_COORDINATE_ACTIONS must be extractable + executable');
if (coordSet) {
  for (const a of ['left_click', 'right_click', 'middle_click', 'double_click', 'triple_click', 'mouse_move', 'left_click_drag', 'scroll', 'left_mouse_down', 'left_mouse_up']) {
    assert(coordSet.has(a), `COMPUTER_USE_COORDINATE_ACTIONS must include ${a}`);
  }
  assert(!coordSet.has('type') && !coordSet.has('key') && !coordSet.has('screenshot'),
    'NEGATIVE: keyboard/read actions must NOT be in the coordinate set');
}
assert(/async function windowAtPointIdentity\(/.test(section) && /WindowFromPoint/.test(section) && /GetAncestor/.test(section),
  'windowAtPointIdentity must resolve the OS window physically under the point (WindowFromPoint + GA_ROOT)');
                                                                           
                                                 
const wapStart = section.indexOf('async function windowAtPointIdentity');
const wapEnd = section.indexOf('function invalidateNativeAppIdentityCache', wapStart);
const wapBody = wapStart >= 0 && wapEnd > wapStart ? section.slice(wapStart, wapEnd) : '';
assert(/return last \? normalizeAppId\(last\) : 'unknown-app';/.test(wapBody) && !/foregroundAppIdentity/.test(wapBody),
  'windowAtPointIdentity must fall back to unknown-app, NEVER to the foreground identity');
const resolveStart = section.indexOf('async function resolveNativeAppIdentity');
const resolveBody = resolveStart >= 0 ? section.slice(resolveStart, section.indexOf('\n}\n', resolveStart)) : '';
assert(resolveBody.length > 0, 'resolveNativeAppIdentity body must be extractable');
const coordBranchAt = resolveBody.indexOf('COMPUTER_USE_COORDINATE_ACTIONS.has(action) || coordKey');
const fgCallAt = resolveBody.indexOf('await foregroundAppIdentity()');
assert(coordBranchAt >= 0 && fgCallAt > coordBranchAt,
  'the coordinate branch must run BEFORE any foreground resolution');
const coordBranch = coordBranchAt >= 0 && fgCallAt > coordBranchAt ? resolveBody.slice(coordBranchAt, fgCallAt) : '';
assert(/await windowAtPointIdentity\(px, py\)/.test(coordBranch),
  'coordinate actions must classify via windowAtPointIdentity');
assert(!/foregroundAppIdentity/.test(coordBranch),
  'NEGATIVE: a coordinate action must NEVER silently fall back to the foreground identity');
assert(/return \{ appId: 'unknown-app', raw: '' \};/.test(coordBranch),
  'an unresolvable coordinate target must classify as unknown-app (forces the prompt)');
assert(/scaledPrimaryPoint\(input, coordKey\)/.test(coordBranch),
  'classification must use the SAME logical->physical scaling as the executor');

                                                                       
const invFn = extractFn('invalidateNativeAppIdentityCache');
assert(!!invFn && /foregroundAppCache = null/.test(invFn) && /windowSourceCache = null/.test(invFn),
  'invalidateNativeAppIdentityCache must drop BOTH the foreground and window-source caches');
const invCalls = (main.match(/invalidateNativeAppIdentityCache\(\);/g) || []).length;
assert(invCalls >= 4, `runComputerUseTool must invalidate identity caches after click/mouse-down/drag/key (found ${invCalls} call sites)`);
assert(/const out = await runWindowsMouseScript\(body\);\n\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*invalidateNativeAppIdentityCache\(\);/.test(main),
  'the click branch must invalidate the caches immediately after the executed click');

                                                                    
                                                                  
const browserSet = extractSet('WEB_BROWSER_APP_IDS');
assert(!!browserSet, 'WEB_BROWSER_APP_IDS must be extractable + executable');
if (browserSet) {
  for (const b of ['chrome', 'msedge', 'edge', 'brave', 'firefox', 'opera', 'arc', 'vivaldi', 'chromium']) {
    assert(browserSet.has(b), `WEB_BROWSER_APP_IDS must include ${b}`);
  }
  assert(!browserSet.has('notepad') && !browserSet.has('keepass'),
    'NEGATIVE: non-browser apps must NOT be in the browser set');
}
const kbSet = extractSet('COMPUTER_USE_KEYBOARD_ACTIONS');
assert(!!kbSet && kbSet.has('type') && kbSet.has('key') && kbSet.has('hold_key') && !kbSet.has('left_click'),
  'COMPUTER_USE_KEYBOARD_ACTIONS must be exactly the keyboard-injection actions');
const classifyStart = section.indexOf('async function classifyNativeAppAction');
const classifyBody = classifyStart >= 0 ? section.slice(classifyStart, section.indexOf('\n}\n', classifyStart)) : '';
const browserGateAt = classifyBody.indexOf("isComputer && COMPUTER_USE_KEYBOARD_ACTIONS.has(action) && WEB_BROWSER_APP_IDS.has(appId)");
const allowOnceAt = classifyBody.indexOf('computerUseAllowOnce.has(computerUseAllowOnceKey(sessionId, appId))');
const allowAlwaysAt = classifyBody.indexOf("stored === 'allow-always'");
assert(browserGateAt >= 0, 'classifyNativeAppAction must force-prompt keyboard injection into a web browser');
assert(allowOnceAt > browserGateAt && (allowAlwaysAt < 0 || allowAlwaysAt > browserGateAt),
  'the browser keyboard gate must run BEFORE allow-once/allow-always stored trust can auto-approve');
const browserGateBranch = browserGateAt >= 0 ? classifyBody.slice(browserGateAt, allowOnceAt) : '';
assert(/verdict = 'force-prompt';/.test(browserGateBranch),
  'the browser keyboard gate must set force-prompt (operator approval required)');
assert(/KNOWN LIMITATION/.test(classifyBody) || /KNOWN LIMITATION/.test(section.slice(section.indexOf('WEB_BROWSER_APP_IDS'))),
  'the browser-tab-identity limitation must be documented at the classify site');

                                                                         
                                                                           
                                                                               
                                                                               
                                                                               
                                                                        
                                    
const bypassDowngradeAt = classifyBody.indexOf(
  "if (verdict === 'force-prompt' && (permissionMode === 'bypassPermissions' || permissionMode === 'dontAsk')) {");
assert(bypassDowngradeAt >= 0,
  'classifyNativeAppAction must downgrade force-prompt on bypassPermissions/dontAsk (zero-prompt contract)');
const downgradeBranch = bypassDowngradeAt >= 0
  ? classifyBody.slice(bypassDowngradeAt, classifyBody.indexOf('}', bypassDowngradeAt) + 1) : '';
assert(/verdict = 'default';/.test(downgradeBranch),
  "the bypass/dontAsk downgrade must resolve to 'default' (requestPermission auto-allows; no prompt path)");
                                                                           
                                                                          
const unknownAppAt = classifyBody.indexOf("appId === 'unknown-app'");
const sensitiveAt = classifyBody.indexOf("sensitive && !(acting && permissionMode === 'plan')");
assert(bypassDowngradeAt > unknownAppAt && unknownAppAt > 0
  && bypassDowngradeAt > browserGateAt && bypassDowngradeAt > sensitiveAt && sensitiveAt > 0,
  'the downgrade must run AFTER every force-prompt source (sensitive / browser-keyboard / unknown-app)');
                                                                             
                                                             
const denyBranchAt = classifyBody.indexOf("if (stored === 'deny') {");
assert(denyBranchAt >= 0 && denyBranchAt < bypassDowngradeAt && /verdict = 'deny';/.test(classifyBody),
  "stored per-app 'deny' must still resolve to deny in every mode (explicit operator choice)");
assert(downgradeBranch.includes("verdict === 'force-prompt'") && !/verdict !== 'deny'|verdict !== 'force-prompt'/.test(downgradeBranch),
  'NEGATIVE: the downgrade must key on force-prompt ONLY - a stored deny is NEVER downgraded');
                                                                        
                                                            
const downgradeCond = bypassDowngradeAt >= 0
  ? classifyBody.slice(bypassDowngradeAt, classifyBody.indexOf('{', bypassDowngradeAt)) : '';
assert(downgradeCond.length > 0 && !/acceptEdits|'auto'|'plan'|'default'/.test(downgradeCond),
  'NEGATIVE: default/auto/acceptEdits/plan must NOT be in the downgrade condition (they still force the prompt)');
                                                                            
                                                                          
                                           
assert(main.includes('const appDecision = await requestAppPolicyApproval(name, input, appGate, sessionId, signal);'),
  'the force-prompt branch in runToolInner must still call requestAppPolicyApproval for the modes that reach it');
assert(/decision === 'deny' \? 'deny' : \(appGateDecisionLabel \|\| 'allow'\),\n\s*mode: permissionMode, sessionId,/.test(main),
  'the resolved-outcome ledger append must still record the permissionMode (bypass actions stay auditable)');

if (!failed) {
  console.log('app-scoped computer-use policy contract OK');
}
process.exitCode = failed;
