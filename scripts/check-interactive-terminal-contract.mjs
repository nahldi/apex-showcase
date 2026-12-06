#!/usr/bin/env node
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n');
const maybeRead = (path) => {
  try { return read(path); } catch { return ''; }
};

const CANONICAL_TOOLS = Object.freeze([
  'terminal_create',
  'terminal_list',
  'terminal_read',
  'terminal_input',
  'terminal_resize',
  'terminal_wait',
  'terminal_interrupt',
  'terminal_close',
  'terminal_show',
]);
const IPC_METHODS = Object.freeze([
  'list', 'create', 'attach', 'detach', 'input', 'resize',
  'interrupt', 'close', 'show', 'pin',
]);
const INPUT_KEYS = Object.freeze([
  'Enter', 'Tab', 'Backspace', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft',
  'ArrowRight', 'Home', 'End', 'Delete', 'PageUp', 'PageDown', 'CtrlC', 'CtrlD', 'CtrlZ',
]);

let failures = 0;
const fail = (message) => { console.error(`FAIL: ${message}`); failures += 1; };
const need = (condition, message) => condition || (fail(message), false);
const count = (source, re) => [...source.matchAll(re)].length;

const pkg = JSON.parse(read('package.json'));
const main = read('electron/main.ts');
const approval = read('electron/actionApproval.ts');
const terminalModule = maybeRead('electron/interactiveTerminal.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const modal = read('src/components/TerminalModal.tsx');
const runtimeGuard = read('scripts/check-interactive-terminal-runtime.mjs');
const packageScript = read('scripts/package.mjs');

need(pkg.dependencies?.['@xterm/headless'] === '6.0.0', '@xterm/headless must be exact runtime dependency 6.0.0');
need(pkg.dependencies?.['@xterm/addon-serialize'] === '0.14.0', '@xterm/addon-serialize must be exact runtime dependency 0.14.0');
need(pkg.scripts?.['check:interactive-terminal-contract'] === 'node scripts/check-interactive-terminal-contract.mjs', 'package must register contract guard');
need(pkg.scripts?.['check:interactive-terminal-package'] === 'node scripts/check-interactive-terminal-runtime.mjs --phase package-size', 'package must register the static package guard honestly');
need(pkg.scripts?.['smoke:interactive-terminal-runtime'] === 'node scripts/check-interactive-terminal-runtime.mjs', 'package must register the aggregate live runtime proof');
need(!pkg.scripts?.['check:interactive-terminal-runtime'], 'static aggregate must not masquerade as a live runtime proof');
need(/const phase = phaseArg >= 0 \? process\.argv\[phaseArg \+ 1\] : 'all'/.test(runtimeGuard), 'no-flag runtime proof must aggregate all live phases');
need(/live phases UNVERIFIED/.test(runtimeGuard), 'aggregate runtime proof must fail closed when live prerequisites are absent');

const defsStart = main.indexOf('const TOOL_DEFS = [');
const defsEnd = main.indexOf('assertCanonicalToolNamesNotReserved', defsStart);
const defs = defsStart >= 0 && defsEnd > defsStart ? main.slice(defsStart, defsEnd) : '';
need(!!defs, 'main common TOOL_DEFS slice must exist');
for (const name of CANONICAL_TOOLS) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  need(count(defs, new RegExp(`name:\\s*['"]${escaped}['"]`, 'g')) === 1, `${name} must appear exactly once in common TOOL_DEFS`);
}
need(/\(TOOL_DEFS as Array<\{ name\?: string \}>\)\.filter/.test(main), 'Codex dynamic surface must derive from common TOOL_DEFS');
need(/filterToolsForSessionScope\(\(TOOL_DEFS as Array<any>\)/.test(main), 'Claude surface must derive from common TOOL_DEFS');

for (const method of IPC_METHODS) {
  need(main.includes(`ipcMain.handle('terminal:${method}'`), `main must register terminal:${method} IPC`);
  need(preload.includes(`ipcRenderer.invoke('terminal:${method}'`), `preload must bridge terminal:${method}`);
}
need(/terminal:\s*\{/.test(types) && /AgentTerminal/.test(types), 'renderer terminal API and AgentTerminal types must be declared');
need(/const createTerminal = useCallback/.test(modal), 'renderer terminal creation must be an explicit callback');
need(count(modal, /window\.api\.terminal\.create\(/g) === 1, 'renderer must have one explicit terminal create call');
need(!/useEffect\(\(\) => \{[\s\S]{0,1200}window\.api\.terminal\.create\(/.test(modal), 'renderer effects must never auto-create a terminal');

need(!!terminalModule, 'electron/interactiveTerminal.ts main-owned registry module must exist');
if (terminalModule) {
  need(/export class InteractiveTerminalRegistry/.test(terminalModule), 'module must export InteractiveTerminalRegistry');
  need(/@xterm\/headless/.test(terminalModule) && /@xterm\/addon-serialize/.test(terminalModule), 'module must lazy-load both headless xterm packages');
  need(/import\(\/\* @vite-ignore \*\/ headlessPackage\)/.test(terminalModule), 'headless xterm import must bypass the package\'s broken Vite module entry');
  need(!/import\(['"]@xterm\/headless['"]\)/.test(terminalModule), 'literal headless import must not reintroduce the packaged-build resolver failure');
  need(/ownerSessionId/.test(terminalModule), 'registry records terminal ownerSessionId');
  need(/assertOwner|requireOwner|ownedTerminal/.test(terminalModule), 'registry rechecks ownership on operations');
  need(/idempotency/i.test(terminalModule), 'registry create path must implement owner-scoped idempotency');
  need(/interrupted/.test(terminalModule), 'restart restore must mark prior terminals interrupted');
  need(/redact/i.test(terminalModule) && /(authorization|password|token|secret)/i.test(terminalModule), 'telemetry must redact common secret fields');
  need(/treeKill|killTree|disposeAll|closeAll/.test(terminalModule), 'registry must expose complete process-tree cleanup');
  need(/max(?:imum)?Terminals|MAX_TERMINALS|maxGlobal|maxPerOwner/i.test(terminalModule), 'registry must enforce terminal count caps');
  need(/maxInput|INPUT_BYTES|input.*65_?536/i.test(terminalModule), 'registry must enforce bounded input');
  need(/maxScreen|maxOutput|scrollback|retained.*bytes/i.test(terminalModule), 'registry must bound retained screen/output');
  need(!/restore[\s\S]{0,1000}(?:pty\.)?spawn\(/i.test(terminalModule), 'restart restore must never respawn an interrupted terminal');
}

need(count(main, /new InteractiveTerminalRegistry\s*\(/g) === 1, 'main must create exactly one terminal registry singleton');
                                                                                 
                                                                              
                                                                             
                             
{
  const quitHandlerAt = main.lastIndexOf("app.on('before-quit'");
  const quitHandler = quitHandlerAt >= 0 ? main.slice(quitHandlerAt) : '';
  need(/(?:interactiveTerminal|terminalRegistry)\.(?:closeAll|disposeAll)\s*\(/.test(quitHandler),
    'before-quit must reap terminal registry process trees');
}
for (const name of CANONICAL_TOOLS) {
  need(main.includes(`'${name}'`) || main.includes(`"${name}"`), `main dispatch must reference ${name}`);
}
for (const name of ['terminal_create', 'terminal_input']) {
                                                                             
                                                                              
                                                 
  const start = Math.max(main.lastIndexOf(`name === '${name}'`), main.lastIndexOf(`case '${name}'`));
  const block = start >= 0 ? main.slice(start, start + 3500) : '';
  need(!!block, `${name} handler must exist`);
  need(/permissionMode === 'plan'/.test(block), `${name} must deny plan mode`);
  need(/refuseHostExecIfSandboxRequired\(\)/.test(block), `${name} must call strict host-sandbox refusal`);
}
const createDefAt = defs.indexOf("name: 'terminal_create'");
const createDef = createDefAt >= 0 ? defs.slice(createDefAt, createDefAt + 1800) : '';
need(/enum:\s*\[['"]cmd['"],\s*['"]powershell['"]\]/.test(createDef), 'terminal_create schema must allow only cmd and powershell');
need(!/(?:executable|command|argv)\s*:/.test(createDef), 'terminal_create must not accept arbitrary executable or command fields');
need(/terminal_show[\s\S]{0,2500}(?:cab:open-terminal|terminal:show)/.test(main), 'terminal_show must emit only an in-app terminal event');

need(/TERMINAL_INPUT_KEYS/.test(approval), 'approval must export terminal key whitelist');
need(/isAllowedTerminalInputKey/.test(approval), 'approval must export terminal key predicate');
for (const name of CANONICAL_TOOLS) need(approval.includes(`${name}:`), `TOOL_CAPABILITY must explicitly map ${name}`);
need(/terminal_input[\s\S]{0,1600}(?:input as \{ data|input\.data|\.data \|\|)/.test(approval), 'terminal_input approval must inspect actual data text');

for (const phase of ['package-size', 'same-pid', 'attach-roundtrip', 'cwd-guard', 'hidden-window', 'lifecycle', 'flood']) {
  need(runtimeGuard.includes(`'${phase}'`) || runtimeGuard.includes(`"${phase}"`), `runtime guard must implement ${phase} phase`);
}
need(/APEX_TERMINAL_RUNTIME/.test(runtimeGuard), 'runtime phases must require explicit opt-in');
need(/--cdp-port/.test(runtimeGuard), 'runtime phases must attach to an existing hidden dev CDP port');
need(!/(Start-Process|spawn\([^)]*Apex|execFile[^\n]*Apex)/.test(runtimeGuard), 'runtime guard must never launch Apex or a native terminal itself');
for (const dependency of ['@xterm/headless', '@xterm/addon-serialize']) {
  need(packageScript.includes(`'${dependency}'`), `packager RUNTIME_DEPS must retain ${dependency}`);
}
need(/--asar/.test(runtimeGuard) && /listPackage/.test(runtimeGuard), 'package-size guard must support inspecting the real packaged asar, not source node_modules alone');

const temp = mkdtempSync(join(tmpdir(), 'apex-terminal-approval-'));
try {
  const outfile = join(temp, 'actionApproval.mjs');
  await build({ entryPoints: [join(root, 'electron', 'actionApproval.ts')], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  const mod = await import(pathToFileURL(outfile).href);
  const ctx = { workspaceDir: root, allowDirs: [], homeDir: dirname(root) };
  const tier = (name, input) => mod.classifyActionRisk(name, input, ctx).tier;
  need(tier('terminal_create', { shell: 'powershell', cwd: root }) === 'B', 'terminal_create must classify Tier B');
  need(tier('terminal_input', { id: 't1', data: 'echo safe' }) === 'B', 'terminal_input text must classify at least Tier B');
  need(tier('terminal_input', { id: 't1', data: 'rm -rf /' }) === 'C', 'terminal_input catastrophic text must preserve shell Tier C');
  need(tier('terminal_input', { id: 't1', key: 'Enter' }) === 'B', 'terminal_input key must classify Tier B');
  need([...mod.TERMINAL_INPUT_KEYS].sort().join('|') === [...INPUT_KEYS].sort().join('|'), 'terminal key whitelist must match the frozen set exactly');
  for (const key of INPUT_KEYS) need(mod.isAllowedTerminalInputKey(key) === true, `key predicate must allow ${key}`);
  need(mod.isAllowedTerminalInputKey('CtrlAltDelete') === false, 'key predicate must reject unlisted keys');
  for (const name of ['terminal_list', 'terminal_read', 'terminal_wait']) need(tier(name, {}) === 'A', `${name} must remain read-only Tier A`);
  for (const name of ['terminal_resize', 'terminal_interrupt', 'terminal_close', 'terminal_show']) need(tier(name, {}) === 'B', `${name} must require Tier B verification`);
} catch (error) {
  fail(`action approval execution failed: ${error?.stack || error}`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check-interactive-terminal-contract: FAIL (${failures})`);
  process.exit(1);
}
console.log(`check-interactive-terminal-contract: PASS (${CANONICAL_TOOLS.length} tools, ${IPC_METHODS.length} IPC methods)`);
