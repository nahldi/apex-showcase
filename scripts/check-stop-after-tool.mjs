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
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const chat = read('src/components/ChatPane.tsx');
const roadmap = read('ROADMAP.md');
const done = read('ROADMAP-DONE.md');
const memory = read('CODEX.md');

assert(/claude:stopAfterTool/.test(main), 'main must expose claude:stopAfterTool IPC');
assert(/requestStopAfterCurrentTool/.test(main), 'main must share stop-after-tool flag handling');
assert(/softCancelFlags\.add\(requestId\)/.test(main), 'stop-after-tool must arm the existing request-scoped flag');
assert(/requestStopAfterCurrentTool[\s\S]{0,1500}retireSteerAcceptance\(requestId\)/.test(main), 'stop-after-tool must close steer acceptance and atomically return pending guidance');
assert(/softCancelFlags\.delete\(requestId\)[\s\S]{0,120}cancelLiveRequest\(requestId\)/.test(main) && /function cancelLiveRequest[\s\S]{0,800}controller\.abort\(\)/.test(main), 'hard cancel must clear any pending stop-after-tool flag before the shared abort');
assert(/requestStopAfterTool\(active\)/.test(main), 'Codex bridge must stop after completed tools');
assert(/turn\/interrupt/.test(main), 'Codex stop-after-tool must interrupt the active turn after the tool result is returned');
assert(/stopReason:\s*'soft_cancel_after_tool'/.test(main), 'providers must emit a specific stop-after-tool done reason');

assert(/stopAfterTool:\s*\(requestId:\s*string\)\s*=>\s*ipcRenderer\.invoke\('claude:stopAfterTool'/.test(preload), 'preload must expose stopAfterTool');
assert(/stopAfterTool:\s*\(requestId:\s*string\)\s*=>\s*Promise<\{ armed: boolean; unconsumed: string\[\] \}>/.test(types), 'types must include the stop-after-tool receipt');
assert(/streamManager\.activeReqId\(sid\)/.test(chat), 'ChatPane must arm stop-after-tool without unregistering the stream');
assert(/window\.api\.claude\.stopAfterTool\(reqId\)/.test(chat), 'ChatPane must call the new stopAfterTool bridge');
assert(/stopAfterTool\(reqId\)[\s\S]{0,260}queueDrain\.queueUnconsumedSteers\(sid, reqId, receipt\.unconsumed\)/.test(chat), 'ChatPane must persist the stop-after-tool receipt while listeners are still mounted');
assert(/Stop after current tool/.test(chat), 'ChatPane must expose an accessible stop-after-tool control');

assert(!/Per-message stop "stop after this tool"/.test(roadmap), 'ROADMAP must not keep completed per-message stop item live');
assert(/Stop-after-tool control/.test(done) && /soft_cancel_after_tool/.test(done), 'ROADMAP-DONE must record stop-after-tool completion evidence');
assert(/Stop-after-tool control/.test(memory), 'CODEX memory must retain stop-after-tool resume facts');

if (!process.exitCode) {
  console.log('Stop-after-tool contract OK');
}
