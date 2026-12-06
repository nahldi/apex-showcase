                                                                                 
                                                                                    
                                                                                     
                                                                                  
                                                                                     
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(path.join(root, 'electron', 'actionApproval.ts'), 'utf8');
const fail = (m) => { console.error(`check-error-log-capability: FAIL — ${m}`); process.exit(1); };

                                                   
const bi = src.indexOf("if (name === 'error_log')");
if (bi === -1) fail("no `if (name === 'error_log')` branch in classifyToolCall — error_log would fall to the opaque fail-closed default");
                                                                               
                                                                     
const open = src.indexOf('{', bi);
if (open === -1) fail("could not locate the opening brace of the error_log branch");
let depth = 0;
let close = -1;
for (let i = open; i < src.length; i += 1) {
  const ch = src[i];
  if (ch === '{') depth += 1;
  else if (ch === '}') {
    depth -= 1;
    if (depth === 0) { close = i; break; }
  }
}
if (close === -1) fail("could not brace-match the error_log branch body");
const branch = src.slice(bi, close + 1);

                                                                                      
if (!/\.action\b/.test(branch)) fail("the error_log branch must read the `action` param from input");
if (!/===\s*'clear'/.test(branch)) fail("the error_log branch must special-case the action === 'clear' (mutating) case");
if (!/===\s*'clear'[\s\S]{0,240}?return\s+mk\(\s*'B'/.test(branch)) {
  fail("action:'clear' must return Tier B (mk('B', ...)) — it wipes the app-wide error log");
}
if (!/return\s+mk\(\s*'A'/.test(branch)) fail("the error_log branch must return Tier A for the list/default (read) action (mk('A', ...))");

                                                                                    
                                                                                    
                                                                                
                                                                                       
                                                                              
const branchLines = branch.split('\n');
for (const line of branchLines) {
  if (!/return\s+mk\(\s*'A'/.test(line)) continue;
  if (!/===\s*(undefined|'list')/.test(line)) {
    fail(`unguarded Tier-A return in the error_log branch (must be gated by an exact === undefined / === 'list' match): ${line.trim()}`);
  }
}
const terminalReturn = [...branch.matchAll(/return\s+mk\(\s*'([AB])'/g)].pop();
if (!terminalReturn || terminalReturn[1] !== 'B') {
  fail("the error_log branch must FALL THROUGH to a Tier-B fail-closed return (unrecognised actions must never inherit the read tier)");
}

                                                                                                  
if (!/return\s+mk\(\s*'A'\s*,\s*'none'\s*,\s*true\s*,/.test(branch)) {
  fail("the list/default read must be mk('A', 'none', true, ...) — allow-shaped, reversible");
}

                                                                               
                                                                                 
                                                                               
const capStart = src.indexOf('TOOL_CAPABILITY');
const capEnd = src.indexOf('const PER_ACTION_READONLY', capStart);
if (capStart === -1 || capEnd === -1) fail("could not isolate TOOL_CAPABILITY");
const capBlock = src.slice(capStart, capEnd);
if (!/\berror_log\s*:\s*'external-mutation'/.test(capBlock)) {
  fail("error_log must keep an external-mutation TOOL_CAPABILITY backstop");
}
const capLookup = src.indexOf('const cap = isPerActionReadOnly');
if (capLookup === -1 || bi >= capLookup) {
  fail("the dedicated error_log action split must execute before the raw TOOL_CAPABILITY lookup");
}

                                                                                 
                                             
const hasSafeDedicatedSplit = (candidate) => {
  const start = candidate.indexOf("if (name === 'error_log')");
  if (start === -1) return false;
  const startBrace = candidate.indexOf('{', start);
  if (startBrace === -1) return false;
  let candidateDepth = 0;
  let end = -1;
  for (let i = startBrace; i < candidate.length; i += 1) {
    const ch = candidate[i];
    if (ch === '{') candidateDepth += 1;
    else if (ch === '}') {
      candidateDepth -= 1;
      if (candidateDepth === 0) { end = i; break; }
    }
  }
  if (end === -1) return false;
  const candidateBranch = candidate.slice(start, end + 1);
  const lookup = candidate.indexOf('const cap = isPerActionReadOnly');
  return lookup !== -1
    && start < lookup
    && /===\s*'clear'[\s\S]{0,240}?return\s+mk\(\s*'B'/.test(candidateBranch)
    && /return\s+mk\(\s*'A'\s*,\s*'none'\s*,\s*true\s*,/.test(candidateBranch);
};

const withoutDedicatedBranch = src.slice(0, bi) + src.slice(close + 1);
if (hasSafeDedicatedSplit(withoutDedicatedBranch)) {
  fail("mutation tooth failed: deleting the dedicated error_log branch must be rejected");
}

const downgradedBranch = branch.replace(
  /(===\s*'clear'[\s\S]{0,240}?return\s+mk\(\s*)'B'/,
  "$1'A'",
);
if (downgradedBranch === branch) fail("mutation fixture failed: could not downgrade error_log clear");
const downgradedClear = src.slice(0, bi) + downgradedBranch + src.slice(close + 1);
if (hasSafeDedicatedSplit(downgradedClear)) {
  fail("mutation tooth failed: downgrading error_log clear from Tier B must be rejected");
}

console.log("check-error-log-capability: OK (error_log raw backstop = external-mutation; dedicated list/default = Tier A; clear = Tier B; mutation teeth green)");
