                                                                                              
                                                                                  
                                                                                  
                                                                                 
                                                                           
                                                                            
                                                                                  
                                                                                 
                                                                         
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

function findRunRoutineDelegation(source) {
  const sf = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let branch = null;
  const visitBranch = (node) => {
    if (!branch && ts.isIfStatement(node) && /\bname\s*===\s*['"]run_routine['"]/.test(node.expression.getText(sf))) {
      branch = node.thenStatement;
      return;
    }
    ts.forEachChild(node, visitBranch);
  };
  visitBranch(sf);
  if (!branch) return { ok: false };

  let delegation = null;
  const visitCall = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'fireRoutineNow') {
      delegation = node;
    }
    ts.forEachChild(node, visitCall);
  };
  visitCall(branch);
  const branchText = branch.getText(sf);
  return {
    ok: !!delegation
      && delegation.arguments[0]?.getText(sf) === 'r'
      && !/routine:(?:fire|spawn-session|origin-send)/.test(branchText),
    expressionStart: delegation?.expression.getStart(sf),
    expressionEnd: delegation?.expression.end,
  };
}

                                                                                        
                                                                             
                                                                           
                                                                              
                                         
function claudeSwitchStaysHygienic(source) {
  const start = source.indexOf('async function doSwitchAccount(');
  const end = source.indexOf('\nfunction portalListAccounts', start);
  const body = start >= 0 && end > start ? source.slice(start, end) : '';
  return /missing subscription scope/.test(body)
    && /setActiveAccount\(id\)/.test(body)
    && !/clearTokens/.test(body)
    && /function persistRefreshedTokens|async function getValidAccessToken/.test(source);
}
need(claudeSwitchStaysHygienic(main),
  'Claude account switch must scope-check, activate via setActiveAccount, and never clear tokens');
const authStart = main.indexOf('async function doSwitchAccount(');
const authEnd = main.indexOf('\nfunction portalListAccounts', authStart);
const authBody = authStart >= 0 && authEnd > authStart ? main.slice(authStart, authEnd) : '';
const authMutantBody = authBody.replace(
  '  if (!setActiveAccount(id)) return { ok: false, error: \'account not found\' };',
  '  clearTokens();\n  if (!setActiveAccount(id)) return { ok: false, error: \'account not found\' };',
);
const authMutant = authStart >= 0 && authEnd > authStart
  ? main.slice(0, authStart) + authMutantBody + main.slice(authEnd)
  : main;
need(authMutant !== main && !claudeSwitchStaysHygienic(authMutant),
  'mutation tooth: a switch that clears tokens must break the guard');

                                                                                     
const runRoutineDelegation = findRunRoutineDelegation(main);
need(runRoutineDelegation.ok,
  'run_routine must delegate to fireRoutineNow (origin-session routing + daily-cap)');
need(!/r\.mode === 'spawn-session' \? 'routine:spawn-session' : 'routine:fire',\s*\n\s*\{ id: r\.id, name: r\.name, prompt: r\.prompt \}/.test(main),
  'the old bespoke run_routine routine:fire broadcast must be gone');
if (runRoutineDelegation.expressionStart != null) {
  const mutated = main.slice(0, runRoutineDelegation.expressionStart)
    + 'legacyRoutineFire'
    + main.slice(runRoutineDelegation.expressionEnd);
  need(!findRunRoutineDelegation(mutated).ok,
    'mutation tooth: replacing run_routine fireRoutineNow delegation must break the guard');
} else {
  need(false, 'mutation setup could not locate run_routine fireRoutineNow delegation');
}

                                                         
need(/function requeueDurableAgentResults\(sessionId: string, batch: DurableAgentResult\[\]\): void/.test(main),
  'requeueDurableAgentResults must exist to reverse a drained-but-unconsumed take()');
need(/function takeDurableAgentResults\(sessionId: string\): DurableAgentResult\[\]/.test(main),
  'takeDurableAgentResults must return the full batch objects (so a failed resume can re-queue them)');
need(/if \(!notesConsumed\) \{\s*\n\s*requeueDurableAgentResults\(sid, batch\);/.test(main),
  'the resume inner finally must re-queue the batch when the model never consumed it');
need(/const hardFail = threw && !deliveredThisRun;/.test(main),
  'a hard failure = threw without delivering, so a consumed-then-failed turn does not retry-loop');
need(/const exponentialDelay = Math\.min\(30_000, 500 \* 2 \*\* n\);/.test(main) && /const delay = Math\.max\(exponentialDelay,/.test(main),
  'the retry must use a capped exponential backoff (no tight loop on a sustained outage)');
need(/n <= AUTO_RESUME_MAX_FAIL_RETRIES && canRearm/.test(main),
  'the retry must stop re-arming after the cap (batch stays queued for a later trigger)');

if (fails.length) {
  console.error('check-sweep-p4-fixes: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-sweep-p4-fixes: OK');
