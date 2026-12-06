                                                                              
                                                                                 
                                                   
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const fail = (m) => { console.error(`check-subagent-sessions: FAIL - ${m}`); process.exit(1); };
const has = (re, m) => { if (!re.test(main)) fail(m); };

                                                                                
has(/max_chars[\s\S]{0,40}\|\|\s*4_000/, 'spawn max_chars default must be 4k for the compact S/D/V/B worker result contract');
has(/Math\.min\(2_000_000,\s*Math\.max\(500,\s*Number\(input\.max_chars\)/, 'spawn max_chars ceiling must be 2,000,000');
has(/function subagentResultBody\(/, 'large results must spill to a file via subagentResultBody');
has(/path\.join\(userDataDir, 'subagent-output'\)/, 'subagentResultBody must spill to a subagent-output dir');
has(/fs\.writeFileSync\(filePath, outcome/, 'subagentResultBody must write the FULL untruncated text to the file');
has(/result: subagentResultBody\(j, j\.result/, 'the job view must deliver via subagentResultBody (no hard slice)');

                                                                            
                                                                      
function roundBudgetContractFailures(source) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const run = functionSource(source, 'runSubagent');
  need(!!run, 'runSubagent source must be extractable');
  need(/const interactiveWorker = !!opts\.jobId;/.test(run), 'interactive-worker identity must come from a durable job id');
  need(/const subMaxRounds = interactiveWorker\s*\? Number\.POSITIVE_INFINITY\s*:\s*opts\.maxRounds && opts\.maxRounds > 0\s*\? Math\.min\(100_000, Math\.floor\(opts\.maxRounds\)\)\s*:\s*100_000;/.test(run),
    'job-backed interactive workers must use Infinity while direct/routine callers keep the 100k explicit/default ceiling');
  need(/while \(safety\+\+ < subMaxRounds\)/.test(run), 'the worker loop must consume the split round budget');
  return failures;
}

const roundBudgetFailures = roundBudgetContractFailures(main);
if (roundBudgetFailures.length) fail(roundBudgetFailures.join('; '));
const roundBudgetMutants = [
  ['finite interactive ceiling', main.replace('? Number.POSITIVE_INFINITY', '? 100_000')],
  ['direct/routine ceiling removed', main.replace('? Math.min(100_000, Math.floor(opts.maxRounds))', '? Math.floor(opts.maxRounds)')],
];
for (const [name, mutant] of roundBudgetMutants) {
  if (mutant === main) fail(`round-budget mutation anchor missing: ${name}`);
  if (roundBudgetContractFailures(mutant).length === 0) fail(`round-budget mutation escaped: ${name}`);
}

                                                               
                                                                     
                                                                                 
                                                                               
function functionSource(source, name) {
  const sourceFile = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found = null;
  const visit = (node) => {
    if (!found && ts.isFunctionDeclaration(node) && node.name?.text === name) found = node;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found ? source.slice(found.getStart(sourceFile), found.end) : '';
}

function numericConstant(source, name) {
  const match = new RegExp(`const ${name}\\s*=\\s*([^;]+);`).exec(source);
  if (!match) return undefined;
  try { return Function(`return (${match[1].replace(/_/g, '')})`)(); } catch { return undefined; }
}

function stallContractFailures(source) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const warnMs = numericConstant(source, 'SUBAGENT_STALL_WARN_MS');
  const hardMs = numericConstant(source, 'SUBAGENT_STALL_TERMINATE_MS');
  const run = functionSource(source, 'runSubagent');
  const warn = functionSource(source, 'warnForSubagentStall');
  const hard = functionSource(source, 'terminateForHardStall');
  const emptyStart = run.indexOf('// Empty-round watchdog');
  const emptyEnd = run.indexOf('if (!hasToolUse)', emptyStart);
  const emptyRounds = emptyStart >= 0 && emptyEnd > emptyStart ? run.slice(emptyStart, emptyEnd) : '';

  need(warnMs === 10 * 60_000, 'transient stall warning must be 10 minutes');
  need(hardMs === 30 * 60_000 && hardMs > warnMs, 'hard no-progress stop must be 30 minutes and follow the warning');
  need(!!warn && /onSuspectedStuck/.test(warn) && /STILL RUNNING/.test(warn), '10-minute warning must flag the worker and say it keeps running');
  need(!/(?:requestStop|lifecycleRequestStop|checkpointPartial|\.abort\()/.test(warn), '10-minute warning must remain non-terminal');
  need(!!emptyRounds && /\+\+emptyRoundStreak >= SUSPECTED_STUCK_EMPTY_ROUNDS/.test(emptyRounds), 'empty-round watchdog must remain present');
  need(/opts\.onSuspectedStuck\?\.\(emptyRoundStreak\)/.test(emptyRounds), 'empty rounds must notify the parent');
  need(!/(?:requestStop|lifecycleRequestStop|checkpointPartial|\.abort\(|\bbreak\b)/.test(emptyRounds), 'plain empty rounds must never stop or settle a worker');
  need(/lastLiveProgressAt = Date\.now\(\)/.test(run), 'real progress must reset the no-progress clock');
  need(/kind === 'chunk'[^}\n]{0,600}markLiveProgress\(\)/.test(run), 'streamed text must count as live progress');
  need(/kind === 'thinking'[^}\n]{0,600}markLiveProgress\(\)/.test(run), 'streamed thinking must count as live progress');
  need(/isSubagentPaused\(ctx\.agentId\)[\s\S]{0,100}lastLiveProgressAt = Date\.now\(\)/.test(run), 'intentional pause must not age into a hard stall');
  need(/idleMs >= SUBAGENT_STALL_TERMINATE_MS\) terminateForHardStall\(idleMs\)[\s\S]{0,120}else if \(idleMs >= SUBAGENT_STALL_WARN_MS\) warnForSubagentStall\(idleMs\)/.test(run),
    'watchdog must route only the hard threshold to termination and the lower threshold to warning');

  const checkpointAt = hard.indexOf('checkpointPartial(true, surfaced)');
  const typedAt = hard.indexOf("lifecycleRequestStop(localTermination, 'idle-stall'");
  const settleAt = hard.indexOf("opts.requestStop?.('idle-stall', detail, { settle: true })");
  need(checkpointAt >= 0 && typedAt > checkpointAt && settleAt > typedAt,
    'hard stall must checkpoint before recording and settling its typed stop');
  need(/if \(!ac\.signal\.aborted\) ac\.abort\(\)/.test(hard), 'hard stall must abort only after checkpoint and settlement');
  need(!/'operator'|'runtime-cap'/.test(hard), 'hard stall stop kind must stay distinct from operator and runtime-cap stops');
  const outsideHard = hard ? source.replace(hard, '') : source;
  need(!/requestStop\?\.\('idle-stall'|lifecycleRequestStop\([^\n]+?'idle-stall'/.test(outsideHard),
    'typed idle-stall termination must exist only inside the genuine hard-stall function');
  need(!/MAX_EMPTY_ROUND_STREAK/.test(source), 'terminal empty-round backstop must not return');
  return failures;
}

const stallFailures = stallContractFailures(main);
if (stallFailures.length) fail(stallFailures.join('; '));
const hardFn = functionSource(main, 'terminateForHardStall');
const runFn = functionSource(main, 'runSubagent');
const stallMutants = [
  ['warning made fatal', main.replace('stallWarningFired = true;', "stallWarningFired = true; opts.requestStop?.('idle-stall', 'mutant');")],
  ['empty rounds made fatal', main.replace('try { opts.onSuspectedStuck?.(emptyRoundStreak); } catch {}', "try { opts.onSuspectedStuck?.(emptyRoundStreak); } catch {} opts.requestStop?.('idle-stall', 'mutant');")],
  ['hard threshold collapsed into warning', main.replace('const SUBAGENT_STALL_TERMINATE_MS = 30 * 60_000;', 'const SUBAGENT_STALL_TERMINATE_MS = 10 * 60_000;')],
  ['checkpoint removed', hardFn ? main.replace(hardFn, hardFn.replace('checkpointPartial(true, surfaced);', '')) : main],
  ['hard stall conflated with operator stop', hardFn ? main.replace(hardFn, hardFn.replaceAll("'idle-stall'", "'operator'")) : main],
  ['streamed text no longer progress', runFn ? main.replace(runFn, runFn.replace('roundProduced = true; markLiveProgress(); if (wf)', 'roundProduced = true; if (wf)')) : main],
];
for (const [name, mutant] of stallMutants) {
  if (mutant === main) fail(`stall mutation anchor missing: ${name}`);
  if (stallContractFailures(mutant).length === 0) fail(`stall mutation escaped: ${name}`);
}
                                                                                   
has(/const SUBAGENT_BOUNDED_EXEMPT = new Set/, 'must define the wait-for-external tools that lose their timeout exemption for sub-agents');
has(/SUBAGENT_BOUNDED_EXEMPT\.has\(name\) && getActingAgent\(\)/, 'runTool must drop the timeout exemption for those tools when an agent is acting');

                                                                                
has(/const subagentConversations = new Map/, 'must keep a persistent worker-conversation store');
has(/SUBAGENT_CONV_IDLE_MS\s*=\s*30 \* 60_000/, 'idle worker sessions must be evicted after ~30m');
has(/priorMessages\?:\s*ChatPayload\['messages'\]/, 'runSubagent must accept priorMessages to resume a worker');
has(/subagentConversations\.set\(ctx\.agentId/, 'runSubagent must persist its conversation for resume');
                                                                                         
                                                                                        
                                                                                          
                                                                                         
                                                                                         
                                                                                           
has(/const full = !dangling && roundAssembled\.trim\(\)\s*\n?\s*\?\s*\[\.\.\.repaired,\s*\{ role: 'assistant' as const, content: roundAssembled \}\]\s*\n?\s*:\s*repaired;/,
  'the persisted final assistant turn must use the TERMINAL round prose (roundAssembled), be omitted when the final round produced none, and never double-append when the dangling tool_use tail was repaired');
                                                                               
                                                                 
has(/const dangling = hasDanglingToolUse\(messages\)/, 'persistWorkerConversation must detect a dangling tool_use tail');
has(/repairToolFlow\(messages, \(currentRoundToolResults \|\| \[\]\)/, 'persistWorkerConversation must repair the WHOLE tool flow (keep completed results, synthesize interrupted ones, mid-thread dangles included)');
has(/messages: boundSubagentConvMessages\(full\)/,
  'the persisted conversation must be capped via boundSubagentConvMessages (bound the replay so successive resumes can\'t exceed the API limit)');
                                                                              
                                                                            
                                             


has(/const persistWorkerConversation = \(\) => \{/, 'runSubagent must define the shared persistWorkerConversation finalizer');
if ((main.match(/persistWorkerConversation\(\);/g) || []).length < 2)
  fail('persistWorkerConversation must be called on BOTH the success path and the failure (catch) path');
const catchStart = runFn.lastIndexOf('} catch (err) {');
const catchEnd = runFn.indexOf('} finally {', catchStart);
const catchBody = catchStart >= 0 && catchEnd > catchStart ? runFn.slice(catchStart, catchEnd) : '';
const checkpointAt = catchBody.indexOf('await finalizeTurnCheckpoint(');
const terminalErrorAt = catchBody.indexOf('await contextFabricRuntime.appendTerminalError(');
const persistAt = catchBody.indexOf('persistWorkerConversation();');
const partialAt = catchBody.indexOf('checkpointPartial(true, surfaced);');
const throwAt = catchBody.lastIndexOf('throw err;');
if (!(checkpointAt >= 0 && terminalErrorAt > checkpointAt && persistAt > terminalErrorAt
  && partialAt > persistAt && throwAt > partialAt)) {
  fail('the runSubagent catch must settle Context Fabric, persist the resumable conversation, finalize the bounded partial, then rethrow');
}

                                                                                
has(/name: 'message_subagent'/, 'message_subagent tool must be defined');
has(/message_subagent:\s*'low'/, 'message_subagent must be in TOOL_RISK');
has(/if \(name === 'message_subagent'\)/, 'message_subagent must be dispatched');
                                                                            
                                                                                    
                                                                                   
                                                                                          
has(/runSubagent\(msg, conv\.model, permissionMode, conv\.opts, conv\.parentSessionId, resumeMessages\)/, 'message_subagent must resume the worker with its stored conversation (via resumeMessages, dangling tool_use repaired) under the live permissionMode');
                                                                                   
                                                                               
has(/job\.termination = undefined;[\s\S]{0,200}job\.terminalDelivered = false;/, 'message_subagent resume must clear the prior termination + finalizer latch (per-attempt)');
has(/const resumeMessages = repairToolFlow\(conv\.messages/, 'message_subagent resume must repair the whole tool flow in the replayed history');
has(/getSubagentWakeStore\(\)\.recordLaunch\(\{[\s\S]{0,260}attempt: getSubagentWakeStore\(\)\.nextAttemptForJob\(job\.id\)/, 'message_subagent resume must record a FRESH crash-recovery launch (a resumed turn must have a boot envelope)');
has(/call message_subagent\(job_id, message\)/, 'spawn_subagents description must point the agent at message_subagent');

console.log(`check-subagent-sessions: OK (${roundBudgetMutants.length} round-budget + ${stallMutants.length} stall mutation teeth)`);
