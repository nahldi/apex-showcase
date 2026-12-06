                                                                                    
  
                                                       
                                                                     
                                                          
                                                                        
                                                                              
                                                                                 
                                                           
                                                                       
                                                                              
                                                                  
                                                               
                                                                             
                                                        
                                                              
                                                                       
                                                                              
                                                                        
                                                                          
                                                                       
  
                                                                          
                                                                   

import { readFileSync, existsSync } from 'node:fs';

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');                                     

const main = read('electron/main.ts');

                                                                                                                                                                                                                     
function extractFn(src, marker) {
  const at = src.indexOf(marker);
  if (at < 0) return null;
  const open = src.indexOf('{', at);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(at, i + 1); }
  }
  return null;
}

                                                                                                                                                               
const defAt = main.indexOf("name: 'app_verify'");
ok(defAt > 0, "TOOL_DEFS entry `name: 'app_verify'` missing");
if (defAt > 0) {
  const defSlice = main.slice(defAt, defAt + 3000);
  for (const field of ['url:', 'launchId:', 'waitForSelector:', 'clickSelector:']) {
    ok(defSlice.includes(field), `app_verify input_schema missing ${field.replace(':', '')}`);
  }
  ok(/input_schema:\s*\{/.test(defSlice), 'app_verify def has no input_schema');
}

                                                                                                           
const fn = extractFn(main, 'async function runAppVerify(');
ok(!!fn, 'runAppVerify function missing from electron/main.ts');
if (fn) {
                                                                                       
  ok(fn.includes('bgProcesses.get(launchId)'), 'reuse branch: no bgProcesses lookup by launchId');
  ok(fn.includes('launchedApps.get(launchId)'), 'reuse branch: no launchedApps lookup by launchId');
  ok(/exitCode === null/.test(fn), 'reuse branch: no alive-check (exitCode === null)');
  ok(fn.includes("'reused-process'") && fn.includes("'reused-launched-app'"), 'reuse branch: serverSource reuse markers missing');
                                                                        
  const startAt = fn.indexOf('startBgProcess(');
  ok(startAt > 0, 'start branch: startBgProcess( call missing');
  const reuseAt = Math.max(fn.indexOf('bgProcesses.get(launchId)'), fn.indexOf('runningTwin'));
  ok(reuseAt > 0 && startAt > reuseAt, 'start branch must come AFTER the reuse checks (reuse-first ordering broken)');
  ok(/startedProcId = started\.id/.test(fn), 'start branch: startedProcId not recorded (reap would be impossible)');
  ok(fn.includes("'started-process'"), 'start branch: started-process serverSource marker missing');
                                                                                  
  ok(fn.includes("'apps.json'"), 'start branch must resolve the command from the saved apps.json registry');
  ok(!/startBgProcess\(\s*String\(input/.test(fn), 'start branch must NOT pass a model-supplied input command to startBgProcess');

                                                                                                              
  const finallyAt = fn.lastIndexOf('} finally {');
  ok(finallyAt > 0, 'runAppVerify has no finally block (started server could leak on a throw)');
  if (finallyAt > 0) {
    const tail = fn.slice(finallyAt);
    ok(/if \(startedProcId\)/.test(tail), 'finally reap not guarded on startedProcId (would kill a REUSED server)');
    ok(tail.includes('treeKill('), 'finally reap: no treeKill');
    ok(tail.includes('bgProcesses.delete(startedProcId)'), 'finally reap: started process not removed from registry');
  }

                                                                                                                                         
  ok(fn.includes("secureAppendTextFile(ledger.file, JSON.stringify(receipt)"), 'receipt not appended to the JSONL ledger');
  ok(fn.includes('appVerifyLedgerTarget('), 'receipt does not use the ledger path helper');
  const persistAt = fn.indexOf('secureAppendTextFile(ledger.file');
  const lastReturn = fn.lastIndexOf('return JSON.stringify(receipt');
  ok(lastReturn > 0, 'runAppVerify must return the receipt JSON');
  ok(persistAt > 0 && lastReturn > persistAt, 'receipt must be PERSISTED before the final return');
  for (const f of ['screenshotPath', 'consoleErrors', 'networkSummary', 'ok:', 'elapsedMs']) {
    ok(fn.includes(f), `receipt missing deterministic field ${f.replace(':', '')}`);
  }
  ok(/receipt\.ok =/.test(fn), 'receipt.ok is never computed');
}
const ledgerAt = main.indexOf('function appVerifyLedgerTarget(');
ok(ledgerAt > 0, 'appVerifyLedgerTarget helper missing');
if (ledgerAt > 0) {
                                                                                         
                                                             
  const ledgerFn = main.slice(ledgerAt, ledgerAt + 500);
  ok(ledgerFn.includes("'app-verify-receipts.jsonl'"), 'ledger filename app-verify-receipts.jsonl missing');
  ok(ledgerFn.includes('.apex-artifacts'), 'ledger must live in the workspace .apex-artifacts (retention-swept) dir');
}

                                                                                                                     
const inner = extractFn(main, 'async function runToolInner(');
ok(!!inner, 'runToolInner not found');
if (inner) {
  const dispatchRe = /if \(name === 'app_verify'\)[\s\S]{0,120}?runAppVerify\(/;
  ok(dispatchRe.test(inner), 'app_verify dispatch missing from the shared runToolInner');
  const m = inner.match(/if \((.{0,120}?)\)\s*\{\s*\n\s*return await runAppVerify\(/);
  ok(!!m, 'app_verify dispatch does not return runAppVerify()');
  if (m) {
    ok(m[1].trim() === "name === 'app_verify'", `dispatch condition must key ONLY on the tool name, got: ${m[1]}`);
    ok(!/provider|codex|xai|anthropic/i.test(m[1]), 'dispatch condition must not be provider-gated');
  }
}
                                                                           
for (const f of ['electron/codexToolAlias.ts', 'electron/xaiAuth.ts', 'electron/streamWorker.ts', 'electron/streamWorkerClient.ts']) {
  if (existsSync(f)) ok(!read(f).includes('app_verify'), `${f} special-cases app_verify (breaks provider neutrality)`);
}

                                                                                                                                                                     
ok(/app_verify: 'low'/.test(main), "TOOL_RISK missing `app_verify: 'low'` classification");

                                                                                                                                                                                                                     
if (fails.length) {
  console.error('check-app-verify-receipt FAILED:');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-app-verify-receipt OK: app_verify tool registered, reuse-before-start + finally-reap intact, JSONL receipt persisted pre-return, dispatch provider-neutral in shared runToolInner.');
