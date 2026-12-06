import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const main = read('electron/main.ts');
const types = read('src/types.ts');
const routines = read('src/components/RoutinesModal.tsx');
const roadmap = read('ROADMAP.md');
const done = read('ROADMAP-DONE.md');
const memory = read('CODEX.md');

for (const field of ['maxRuntimeMs', 'maxToolCalls', 'tokenBudget', 'notifyOnCompletion', 'notifyOnFailure']) {
  assert(types.includes(`${field}?`), `Routine type must include ${field}`);
}
for (const field of ['runtimeCapMs', 'toolCalls', 'toolCallCap', 'tokenBudget', 'tokenTotal', 'lastSafetyStop']) {
  assert(types.includes(`${field}?`), `AutonomousRunStatus must expose ${field}`);
}

assert(/max_runtime_minutes/.test(main), 'schedule_task schema must include max_runtime_minutes');
assert(/max_tool_calls/.test(main), 'schedule_task schema must include max_tool_calls');
assert(/token_budget/.test(main), 'schedule_task schema must include token_budget');
assert(/notify_on_completion/.test(main), 'schedule_task schema must include notify_on_completion');
assert(/notify_on_failure/.test(main), 'schedule_task schema must include notify_on_failure');
assert(/function readAutonomousCaps/.test(main), 'main process must normalize autonomous caps in one helper');
assert(/function stopAutonomousForCap/.test(main), 'main process must terminate autonomous runs when caps are reached');
assert(/maxRuntimeMs/.test(main) && /maxToolCalls/.test(main) && /tokenBudget/.test(main), 'main loop must enforce runtime/tool/token caps');
assert((main.match(/readAutonomousCaps/g) || []).length >= 3, 'both scheduled and manual autonomous paths must use caps');

assert(/Safety caps/.test(routines), 'routine editor must show a Safety caps section');
assert(/Runtime cap/.test(routines), 'routine editor must expose runtime cap');
assert(/Tool-call cap/.test(routines), 'routine editor must expose tool-call cap');
assert(/Token budget/.test(routines), 'routine editor must expose token budget');
assert(/Notify when done/.test(routines) && /Notify on failure/.test(routines), 'routine editor must expose notification switches');
assert(/maxRuntimeMs/.test(routines) && /maxToolCalls/.test(routines) && /tokenBudget/.test(routines), 'routine UI must persist caps');
assert(/toolCallCap/.test(routines) && /tokenTotal/.test(routines), 'routine cards must surface live cap status');

assert(!/\[ \] \*\*Safer autonomy controls\*\*/.test(roadmap), 'safer autonomy controls must move out of live roadmap when shipped');
assert(/Safer autonomy controls/.test(done) && /maxRuntimeMs/.test(done), 'done ledger must record autonomy-control evidence');
assert(/Safer autonomy controls/.test(memory), 'Codex memory must retain autonomy-control resume fact');

if (!process.exitCode) {
  console.log('autonomy controls contract OK');
}
