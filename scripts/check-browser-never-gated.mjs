                                               
                                                                                   
import { readFileSync } from 'node:fs';

const src = readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
let bad = 0;
const fail = (msg) => { bad++; console.error('FAIL: ' + msg); };
const ok = (msg) => console.log('  ok: ' + msg);

                                                                                   
const riskDecl = src.indexOf('const TOOL_RISK: Record<string,');
if (riskDecl === -1) fail("TOOL_RISK map declaration not found in electron/main.ts");
else {
  const riskBody = src.slice(riskDecl, src.indexOf('};', riskDecl) + 2);
  if (/browser_navigate:\s*'low'/.test(riskBody)) ok("TOOL_RISK['browser_navigate'] === 'low'");
  else fail("browser_navigate is no longer risk 'low' in TOOL_RISK — the orientation's \"never gated\" promise would be a lie");
}

                                                                            
const gateStart = src.indexOf('async function gateCodexApproval(');
if (gateStart === -1) fail('gateCodexApproval not found');
else {
                                                                         
  const gateEnd = src.indexOf('\n}\n', gateStart);
  const gateBody = src.slice(gateStart, gateEnd === -1 ? gateStart + 4000 : gateEnd + 2);
  if (/browser/i.test(gateBody)) fail("gateCodexApproval body mentions 'browser' — a browser tool has been routed into the approval gate");
  else ok("gateCodexApproval body has no 'browser' substring");
  if (gateBody.includes("method === 'item/commandExecution/requestApproval'")) ok('gateCodexApproval branches on commandExecution (shell) only, else fileChange');
  else fail('gateCodexApproval no longer branches on item/commandExecution/requestApproval — gated-method set changed, re-verify browser is still ungated');
}
                                                                                
                                            
const routeRe = /if\s*\(method === 'item\/commandExecution\/requestApproval'\s*\|\|\s*method === 'item\/fileChange\/requestApproval'\)\s*\{[^]{0,600}?handleCodexApprovalRequest\(/;
if (routeRe.test(src)) ok('dispatch routes ONLY commandExecution + fileChange into handleCodexApprovalRequest');
else fail('the exec+fileChange-only dispatch into handleCodexApprovalRequest changed — a new method (browser?) may now be gated');
const routeCount = (src.match(/handleCodexApprovalRequest\(/g) || []).length;
if (routeCount === 2) ok('handleCodexApprovalRequest referenced exactly twice (declaration + the one dispatch)');
else fail(`handleCodexApprovalRequest referenced ${routeCount} times (expected 2) — a second call site may gate new methods`);

                                                                                           
const phnStart = src.indexOf('function providerHostNotice(');
const phnEnd = src.indexOf('\n}\n', phnStart);
const phn = phnStart === -1 ? '' : src.slice(phnStart, phnEnd === -1 ? phnStart + 12000 : phnEnd + 2);
if (!phn) fail('providerHostNotice not found');
const mustContain = [
  ['HARD RULE (no invented blocks)', 'the no-invented-blocks HARD RULE header'],
  ["no safety layer, permission gate, approval flow, sandbox, or access mode ever gates it", 'the "never gated" clause'],
  ['"too vague" or "ambiguous"', 'the anti-"too vague" clause'],
  ['NEVER ask the operator to switch to Full Access', 'the anti-"switch to Full Access" clause'],
  ['HARD RULE (never bounce a URL back)', 'the never-bounce-a-URL HARD RULE header'],
  ['never ask the operator to restate, paste, re-send, or confirm a URL', 'the anti-URL-re-ask clause'],
  ['call browser_navigate to that target IMMEDIATELY in this same turn', 'the resume/continue -> navigate-now clause'],
  ['If and ONLY if no target URL is inferable at all, call ask_user', 'the ask_user-only-as-last-resort clause'],
  ['Never end the turn by asking the operator to do something you can do yourself with a tool', 'the PERSISTENCE self-service clause'],
];
for (const [needle, label] of mustContain) {
  if (phn.includes(needle)) ok(label);
  else fail(`providerHostNotice lost ${label}: missing ${JSON.stringify(needle)}`);
}
                                                                                       
if (/const browserOwnership = payload\.enableTools\n?\s*\?[^]*?HARD RULE \(no invented blocks\)/.test(phn)) {
  ok('anti-confabulation rules live inside the enableTools browserOwnership branch');
} else {
  fail('the anti-confabulation HARD RULEs are no longer inside the browserOwnership enableTools branch');
}

if (bad) { console.error(`\ncheck-browser-never-gated: ${bad} assertion(s) FAILED`); process.exit(1); }
console.log('\ncheck-browser-never-gated: all assertions pass (browser ungated + orientation intact)');
