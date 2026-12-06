import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const fail = (msg) => { console.error(`check-inline-shell-bang: FAIL - ${msg}`); process.exit(1); };

const chat = read('src/components/ChatPane.tsx');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');

const bangIdx = chat.indexOf("text.startsWith('!')");
const chatInvokeIdx = chat.indexOf('await window.api.claude.chat', bangIdx);
if (bangIdx < 0) fail('ChatPane must recognize !cmd before sending to the model');
if (chatInvokeIdx < 0) fail('guard could not find normal LLM chat invocation after !cmd branch');
if (bangIdx > chatInvokeIdx) fail('!cmd branch must run before normal LLM chat invocation');
if (!/window\.api\.shell\.run\(s\.id, command\)/.test(chat)) {
  fail('!cmd branch must call shell.run with the session id and command');
}
if (!/ipcMain\.handle\('shell:run'/.test(main)) fail('main must expose shell:run IPC');
if (!/readSessionWorkspaceDir\(sessionId\) \|\| os\.homedir\(\)/.test(main)) {
  fail('shell:run must resolve cwd from the session workspace, not renderer input');
}
if (!/command\.length > 4000/.test(main) || !/execBash\(command, cwd, 30_000, undefined, undefined, boundCwd\)/.test(main)) {
  fail('shell:run must cap command length and timeout');
}
if (!/const cap = \(s: string, n = 24_000\)/.test(main)) {
  fail('shell:run must cap stdout/stderr before writing transcript context');
}
if (!/run: \(sessionId: string, command: string\)/.test(preload) || !/run: \(sessionId: string, command: string\)/.test(types)) {
  fail('preload and renderer types must expose shell.run(sessionId, command)');
}

console.log('check-inline-shell-bang: OK');
