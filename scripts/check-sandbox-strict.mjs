import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const settings = read('src/components/SettingsPage.tsx');
const pkg = JSON.parse(read('package.json'));
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

need(main.includes("type SandboxMode = 'host' | 'sandbox-preferred' | 'sandbox-required'"), 'main defines the frozen sandboxMode enum');
need(/function readSandboxMode\(\): SandboxMode[\s\S]{0,300}return mode === 'host' \|\| mode === 'sandbox-required' \? mode : 'sandbox-preferred';/.test(main), 'missing and invalid modes normalize to sandbox-preferred');

const dispatchStart = main.indexOf("if (name === 'sandbox_exec')");
const dispatchEnd = main.indexOf("if (name === 'sandbox_status')", dispatchStart);
const dispatch = main.slice(dispatchStart, dispatchEnd);
const strictAt = dispatch.indexOf("if (sandboxMode === 'sandbox-required')");
const strictBranch = dispatch.match(/if \(sandboxMode === 'sandbox-required'\) \{([\s\S]*?)\n\s{10}\}/)?.[1] || '';
const hostExecAt = dispatch.indexOf('const hostR = await execBash(cmd, hostCwd');
const explicitHostAt = dispatch.indexOf("if (sandboxMode === 'host')");
const statusAt = dispatch.indexOf('const st = await sandboxBridge.status()', explicitHostAt);
need(dispatchStart >= 0 && dispatchEnd > dispatchStart, 'sandbox_exec dispatch section exists');
need(dispatch.includes("if (sandboxMode !== 'host')"), 'host mode skips Docker execution');
need(dispatch.includes('error: sandbox-required policy blocked host fallback:'), 'required mode returns an explicit policy error');
need(strictAt >= 0 && hostExecAt > strictAt, 'required-mode refusal occurs before host execution');
need(strictBranch.includes('return `error: sandbox-required policy blocked host fallback:') && !strictBranch.includes('execBash'), 'required-mode branch returns without host execution');
need(explicitHostAt >= 0 && statusAt > explicitHostAt && dispatch.slice(explicitHostAt, statusAt).includes('return out;'), 'host mode returns before Docker status probing');
need(dispatch.includes('[HOST POLICY - ran on your REAL machine]'), 'host mode labels the actual execution plane');
need(dispatch.includes('UNSANDBOXED') && dispatch.includes('ran on your REAL machine; Docker sandbox unavailable:'), 'preferred mode preserves the loud fallback output');
need(main.includes('Sandbox required fails closed instead; host skips Docker explicitly.'), 'tool description explains the configured policy');

                                                                              
                                                                              
                                                                           
                                                 
const refuseStart = main.indexOf('async function refuseHostExecIfSandboxRequired');
const refuseEnd = main.indexOf('\n}\n', refuseStart);
need(refuseStart >= 0 && refuseEnd > refuseStart, 'refuseHostExecIfSandboxRequired must exist in main');
if (refuseStart >= 0 && refuseEnd > refuseStart) {
  const srcJs = main.slice(refuseStart, refuseEnd + 2)
    .replace('(): Promise<string | null>', '()');
  let shipped = null;
  try {
    shipped = new Function('readSandboxMode', 'sandboxBridge', `${srcJs}; return refuseHostExecIfSandboxRequired;`);
  } catch (e) {
    need(false, `shipped strict gate failed to compile as JS: ${e.message}`);
  }
  if (shipped) {
    const run = (mode, status) => shipped(() => mode, { status: async () => status })();
                                                                        
    const probeBomb = { status: async () => { throw new Error('probed'); } };
    need((await shipped(() => 'host', probeBomb)()) === null, 'host mode must return null without probing Docker');
    need((await shipped(() => 'sandbox-preferred', probeBomb)()) === null, 'sandbox-preferred must return null without probing Docker');
                                                          
    const refusal = await run('sandbox-required', { available: false, reason: 'no docker' });
    need(typeof refusal === 'string' && refusal.includes('sandbox-required: refusing host execution; Docker sandbox unavailable'),
      'sandbox-required + Docker unavailable must return the policy refusal');
                                                                               
    need((await run('sandbox-required', { available: true, reason: null })) === null,
      'sandbox-required + Docker available must not refuse');
                                                                     
    const thrown = await shipped(() => 'sandbox-required', probeBomb)();
    need(typeof thrown === 'string' && thrown.includes('sandbox-required: refusing host execution; Docker sandbox unavailable'),
      'a failing Docker probe in sandbox-required must fail closed');
  }
}
                                                                            
function handlerSlice(startAnchor, endAnchor) {
  const s = main.indexOf(startAnchor);
  const e = s >= 0 ? main.indexOf(endAnchor, s) : -1;
  return s >= 0 && e > s ? main.slice(s, e) : '';
}
const bashHandler = handlerSlice("if (name === 'bash') {", 'await execBash(cmd, effectiveCwd');
need(bashHandler.includes('await refuseHostExecIfSandboxRequired()'),
  'bash handler must consult the strict gate BEFORE execBash');
const shellHandler = handlerSlice("if (name === 'shell_exec') {", 'await persistentShellExec(');
need(shellHandler.includes('await refuseHostExecIfSandboxRequired()'),
  'shell_exec handler must consult the strict gate BEFORE persistentShellExec');
const procHandler = handlerSlice("if (name === 'process_start') {", 'startBgProcess(');
need(procHandler.includes('await refuseHostExecIfSandboxRequired()'),
  'process_start handler must consult the strict gate BEFORE startBgProcess');
                                                                     
for (const [label, slice] of [['bash', bashHandler], ['shell_exec', shellHandler], ['process_start', procHandler]]) {
  need(/const strictRefusal\w* = await refuseHostExecIfSandboxRequired\(\);\n\s*if \(strictRefusal\w*\) return strictRefusal\w*;/.test(slice),
    `${label} handler must RETURN the strict refusal instead of continuing to host execution`);
}

need(settings.includes("useState<'host' | 'sandbox-preferred' | 'sandbox-required'>('sandbox-preferred')"), 'Settings defaults to sandbox-preferred');
need(settings.includes('Refuse to run sandboxed commands on the host if Docker is unavailable'), 'Settings carries the required explanation');
for (const mode of ['host', 'sandbox-preferred', 'sandbox-required']) {
  need(settings.includes(`<option value="${mode}">`), `Settings exposes ${mode}`);
}
need(settings.includes('window.api.settings.set({ sandboxMode: mode })'), 'Settings persists sandboxMode');
need(pkg.scripts?.['check:sandbox-strict'] === 'node scripts/check-sandbox-strict.mjs', 'guard is registered in the dynamic all-guards registry');

if (failures.length) {
  console.error('check-sandbox-strict: FAIL');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('check-sandbox-strict: OK');
