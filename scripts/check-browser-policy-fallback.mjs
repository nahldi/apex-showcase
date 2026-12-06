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
const pane = read('src/components/BrowserPane.tsx');
const roadmap = read('ROADMAP.md');
const done = read('ROADMAP-DONE.md');
const memory = read('CODEX.md');

assert(/browser:openExternal/.test(main), 'main must expose browser:openExternal');
assert(/safeOpenExternal/.test(main), 'external handoff must use safeOpenExternal');
assert(/openExternal: \(url: string\) => ipcRenderer\.invoke\('browser:openExternal'/.test(preload), 'preload must expose browser.openExternal');
assert(/openExternal: \(url: string\) => Promise<boolean>/.test(types), 'types must expose browser.openExternal');

assert(/BROWSER_POLICY_BLOCK_RE/.test(pane), 'BrowserPane must define policy-block detection patterns');
assert(/policyFallback/.test(pane), 'BrowserPane must keep policy fallback state');
assert(/executeJavaScript\([^)]*innerText/.test(pane), 'BrowserPane must inspect visible text after navigation');
assert(/Open in system browser/.test(pane), 'BrowserPane must offer system-browser handoff');
assert(/window\.api\.browser\.openExternal/.test(pane), 'BrowserPane handoff must call browser.openExternal');
assert(/browser-policy-fallback/.test(pane), 'BrowserPane overlay must carry a stable fallback marker');

assert(!/- \[ \] \*\*Browser policy fallback\*\*/.test(roadmap), 'completed browser policy fallback must move out of ROADMAP');
assert(/Browser policy fallback/i.test(done), 'ROADMAP-DONE must record browser policy fallback evidence');
assert(/Browser policy fallback/i.test(memory), 'CODEX memory must retain browser policy fallback facts');

if (!process.exitCode) {
  console.log('browser policy fallback contract OK');
}
