import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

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
const smoke = read('scripts/smoke-packaged-runtime.mjs');
const smokeCheck = read('scripts/check-packaged-runtime-smoke.mjs');
const meta = read('src/components/chat/toolMeta.ts');
const roadmap = read('ROADMAP.md');
const done = read('ROADMAP-DONE.md');
const memory = read('CODEX.md');

assert(/name:\s*'computer_use'/.test(main), 'TOOL_DEFS must expose computer_use');
assert(/computer_use:\s*'high'/.test(main), 'computer_use must be high-risk');
assert(/computer:\s*'high'/.test(main), 'computer alias must also be high-risk');
assert(/runComputerUseTool\(input,\s*permissionMode\)/.test(main), 'runToolInner must dispatch computer_use through runComputerUseTool');
assert(/name === 'computer_use' \|\| name === 'computer'/.test(main), 'dispatcher must accept computer_use and native computer alias');
assert(/permissionMode === 'plan'[\s\S]*action === 'open'/.test(main), 'computer_use open must stay behind the plan-mode mutation guard');
assert(/desktopCapturer\.getSources/.test(main), 'computer_use must capture/list desktop sources');
assert(/ApexNativeInput/.test(main) && /SetCursorPos/.test(main) && /mouse_event/.test(main), 'computer_use must implement Windows mouse actions');
assert(/keybd_event/.test(main) && /virtualKeyCode/.test(main), 'computer_use must implement hold_key through virtual key events');
assert(/WScript\.Shell/.test(main), 'computer_use must implement keyboard/text actions');
assert(/openNativeTarget/.test(main) && /shell\.openPath\(target\)/.test(main), 'shared opener must open files/folders through shell.openPath');
assert(/launchable[\s\S]*spawn\(target,\s*args/.test(main), 'shared opener must launch executable file paths with args');
assert(!/name:\s*'mcp_computer/.test(main), 'computer tool must not use billing-dangerous mcp_* naming');
assert(/computer_use/.test(smoke), 'packaged smoke must require computer_use in the live tool catalog');
assert(/computer_use/.test(smokeCheck), 'packaged smoke contract must guard computer_use');
assert(/case 'computer_use'[\s\S]*case 'computer'/.test(meta), 'chat tool metadata must summarize computer_use and computer alias');
assert(!/`computer_use` tool/.test(roadmap), 'ROADMAP must not keep completed computer_use item live');
assert(/Computer-use desktop tool/.test(done), 'ROADMAP-DONE must record computer-use completion evidence');
assert(/Computer-use desktop tool/.test(memory), 'CODEX memory must retain computer-use resume facts');

const approvalRuntime = spawnSync(process.execPath, ['scripts/check-computer-use-approval-runtime.mjs'], {
  cwd: process.cwd(),
  encoding: 'utf8',
  timeout: 30_000,
  windowsHide: true,
});
assert(!approvalRuntime.error && approvalRuntime.status === 0,
  `real computer_use approval classifier guard must pass: ${(approvalRuntime.stderr || approvalRuntime.error?.message || '').trim()}`);

if (!process.exitCode) {
  console.log('computer_use contract OK');
}
