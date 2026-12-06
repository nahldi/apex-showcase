import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1))), '..');
const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.ts'), 'utf8');

function parse(src) { return ts.createSourceFile('main.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS); }
function findFunction(src, name) {
  const sf = parse(src); let found;
  const visit = (n) => { if (!found && ts.isFunctionDeclaration(n) && n.name?.text === name) found = n; if (!found) ts.forEachChild(n, visit); };
  visit(sf);
  if (!found) throw new Error('missing function ' + name);
  return src.slice(found.getStart(sf), found.end);
}
function findToolBranch(src, tool) {
  const sf = parse(src); let found;
  const visit = (n) => { if (!found && ts.isIfStatement(n) && n.expression.getText(sf).replace(/\s+/g, '') === "name==='" + tool + "'") found = n; if (!found) ts.forEachChild(n, visit); };
  visit(sf);
  if (!found) throw new Error('missing branch ' + tool);
  return src.slice(found.getStart(sf), found.end);
}
function check(src) {
  const fire = findFunction(src, 'fireRoutineNow');
  const schedule = findFunction(src, 'scheduleRoutine');
  const once = findFunction(src, 'runAutonomousRoutineOnce');
  const runTool = findToolBranch(src, 'run_routine');
  if (!/fireRoutineNow\(r, ROUTINE_AGENT_TRIGGER\.source/.test(runTool) || /runSubagent|consumeRoutineDailyRun/.test(runTool)) throw new Error('run_routine must use only the shared fire path');
  if (!/await fireRoutineNow\(latest, 'schedule'\)/.test(schedule) || /callClaudeStream|consumeRoutineDailyRun/.test(schedule)) throw new Error('scheduler must use only the shared fire path');
  const contracts = [
    [/if \(!r\.enabled\) return/, 'enabled'],
    [/if \(r\.terminalAt\) return/, 'terminal'],
    [/if \(r\.maxIterations && \(r\.iterationsDone \|\| 0\) >= r\.maxIterations\) \{\s*r\.enabled = false/, 'iteration cap'],
    [/consumeRoutineDailyRun\(r\)/, 'daily quota'],
    [/if \(!terminal && r\.stopCondition && isSafeSkillTriggerPattern\(r\.stopCondition\)\)/, 'bounded stop condition'],
    [/\bnotifyRoutineResult\(r\.id,/, 'completion notification'],
    [/persistRoutineUpdate\(r\)/, 'persistence'],
  ];
  for (const [pattern, label] of contracts) {
    if (!pattern.test(fire)) throw new Error('shared fire contract missing ' + label);
  }
  if (fire.indexOf('autonomousStreams.has') < 0 || fire.indexOf('autonomousStreams.has') > fire.indexOf('consumeRoutineDailyRun')) throw new Error('in-flight refusal must precede quota consumption');
  if (!/runAutonomousRoutineOnce\(/.test(fire)) throw new Error('shared fire path must run the cancellable autonomous engine');
  if (!/autonomousStreams\.set/.test(once) || !/autonomousStreams\.delete/.test(once) || !/ac\.signal/.test(once)) throw new Error('autonomous engine must register and clean cancellation');
}

check(source);
const mutations = [
  ["if (!r.enabled) return { ok: false, error: 'routine disabled' };", "if (false) return { ok: false, error: 'routine disabled' };"],
  ["if (r.terminalAt) return { ok: false, error: `routine is terminal (${r.terminalReason || 'finished'})` };", "if (false) return { ok: false, error: 'terminal' };"],
  ["if (r.maxIterations && (r.iterationsDone || 0) >= r.maxIterations) {", "if (false) {", true],
  ["if (!terminal && r.stopCondition && isSafeSkillTriggerPattern(r.stopCondition)) {", "if (false) {"],
  ['notifyRoutineResult(r.id, {', 'routineNotify_REMOVED(r.id, {', true],
  ["await fireRoutineNow(latest, 'schedule')", "await Promise.resolve({ ok: true })"],
  ['autonomousStreams.set(r.id, ac);', 'void ac;'],
];
let caught = 0;
const survivors = [];
for (const [from, to, replaceAll] of mutations) {
  const changed = replaceAll ? source.split(from).join(to) : source.replace(from, to);
  if (changed === source) throw new Error('useless mutation anchor: ' + from);
  try { check(changed); survivors.push(from); } catch { caught++; }
}
if (caught !== mutations.length) throw new Error('mutation teeth failed: ' + caught + '/' + mutations.length + '; survived: ' + survivors.join(', '));
console.log('check-routine-contract-unification: PASS (' + caught + ' mutations caught)');
