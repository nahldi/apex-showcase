                                                                        
                                                                        
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const helperModule = path.join(root, 'scripts', 'lib', 'external-update-bootstrap.mjs');
const main = readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
const bootstrap = readFileSync(path.join(root, 'scripts', 'lib', 'external-update-bootstrap.mjs'), 'utf8');
const fail = (message) => { console.error(`check-update-apply-relaunch: FAIL: ${message}`); process.exit(1); };

const { createSingleFlightOperationGate } = await import(`${new URL(`file:///${helperModule.replaceAll('\\', '/')}`).href}?t=${Date.now()}`);
if (typeof createSingleFlightOperationGate !== 'function') fail('executable shared operation gate is missing');
const gate = createSingleFlightOperationGate();
let calls = 0;
let releaseFirst;
const firstWork = () => {
  calls += 1;
  return new Promise((resolve) => { releaseFirst = resolve; });
};
const first = gate.run(firstWork);
const concurrent = gate.run(() => { calls += 1; return Promise.resolve('wrong'); });
await Promise.resolve();
if (first !== concurrent || calls !== 1 || gate.inFlight() !== true) fail('concurrent apply and rollback must coalesce onto one operation');
releaseFirst('shared');
if (await first !== 'shared' || await concurrent !== 'shared' || gate.inFlight()) fail('coalesced callers must receive the same settled result');
const next = await gate.run(async () => { calls += 1; return 'next'; });
if (next !== 'next' || calls !== 2 || gate.inFlight()) fail('gate must admit exactly one later operation after settlement');

const start = main.indexOf('function spawnApplyHelper(');
const end = main.indexOf('async function appUpdateApplyInner', start);
if (start === -1 || end === -1) fail('active spawnApplyHelper body is missing');
const body = main.slice(start, end).replace(/^\s*\/\/.*$/gm, '');

if (!/writeExternalUpdateTransactionResponsive\(\{/.test(body)) fail('apply must durably arm the external transaction before relaunch');
const writeIndex = body.indexOf('writeExternalUpdateTransactionResponsive({');
const relaunchIndex = body.indexOf("app.relaunch({ execPath: 'wscript.exe'");
if (relaunchIndex === -1 || !(writeIndex < relaunchIndex)) fail('durable transaction must precede wscript relaunch');
if (!/args:\s*\[bootstrap\.vbsPath\]/.test(body)) fail('relaunch must target the content-addressed VBS bootstrap');
if (/spawn\(|detached:\s*true/.test(body)) fail('active helper must not spawn or detach a child directly');
if (/robocopy|CopyTree|applyInProgressFile/.test(body)) fail('active helper must not contain a live-tree copy or in-app recovery sentinel');

if (!/sh\.Run\s+"\$\{command\.replaceAll/.test(bootstrap) || !/, 0, False/.test(bootstrap)) {
  fail('VBS must launch PowerShell hidden and non-blocking');
}
if (!/Enter-InstallGate/.test(bootstrap) || !/\!\$MayForceReap/.test(bootstrap)
  || !/Stop-Process -Id \$proc\.Id -Force/.test(bootstrap)) {
  fail('ordinary launch must refuse force-reap while authorized apply keeps bounded orphan cleanup');
}
if (/AddMinutes\(5\)/.test(bootstrap) || !/AddSeconds\(12\)/.test(bootstrap)) {
  fail('bootstrap wait must be short and bounded');
}
if (!/& robocopy\.exe \$Source \$Destination \/MIR/.test(bootstrap)) {
  fail('candidate copy must mirror into the isolated sibling candidate');
}
if (/robocopy[^\n]*\$installDir/i.test(bootstrap) || /Copy-VerifiedCandidate \$sourceDir \$installDir/.test(bootstrap)) {
  fail('bootstrap must never copy or mirror into the live install directory');
}
if (!/Move-Item -LiteralPath \$installDir -Destination \$previous/.test(bootstrap)
  || !/Move-Item -LiteralPath \$candidate -Destination \$installDir/.test(bootstrap)) {
  fail('promotion must use the two same-parent directory renames');
}
const applyStart = main.indexOf('const applyOrRollbackGate');
const applyEnd = main.indexOf("ipcMain.handle('app:updateStatus'", applyStart);
const applyBody = main.slice(applyStart, applyEnd);
if (applyStart === -1 || applyEnd === -1 || !/applyOrRollbackGate\.run\(appUpdateApplyInner\)/.test(applyBody)
  || !/applyOrRollbackGate\.run\(appUpdateRollbackInner\)/.test(applyBody)) {
  fail('apply and rollback entry points must share one coalescing transaction gate');
}

console.log('check-update-apply-relaunch: OK (durable external transaction; hidden wscript; authorized bounded orphan reap; candidate-only copy; sibling rename promotion)');
