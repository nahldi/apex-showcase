                                                                               
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = path.resolve('.');
const read = (p) => { try { return fs.readFileSync(path.join(root, p), 'utf8'); } catch { return ''; } };
const sources = {
  errorLog: read('electron/errorLog.ts'),
  power: read('electron/windowsPowerEvents.ts'),
  main: read('electron/main.ts'),
  portal: read('electron/mobilePortal.ts'),
  doctor: read('electron/tools/appDoctor.ts'),
  pkg: read('package.json'),
};
function audit(s) {
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };
  const recordAppError = s.errorLog.slice(s.errorLog.indexOf('export function recordAppError('), s.errorLog.indexOf('/**\n * Read the most-recent entries'));
  need(/severity\?: 'info' \| 'warn' \| 'error' \| 'critical'/.test(s.errorLog), 'issue entries carry severity');
  need(/APEX-ISSUES\.md/.test(s.errorLog) && /refreshAppIssuesMarkdown\(\{ dir \}\)/.test(recordAppError), 'every JSONL issue refreshes the bounded Markdown ledger');
  need(/count/.test(s.errorLog) && /newest/i.test(s.errorLog), 'Markdown groups recurring issues newest-first');
  need(/parseKernelPowerEventXml/.test(s.power) && /BugcheckCode/.test(s.power), 'Windows Kernel-Power XML has a pure parser');
  need(/wevtutil\.exe/.test(s.power) && /EventID=41/.test(s.power), 'Windows reset probe reads Event 41 directly');
  need(/windows-power-event-state\.json/.test(s.power), 'Windows reset probe deduplicates across boots');
  need(/fs\.rmSync\(file, \{ force: true \}\)/.test(s.power), 'Windows reset marker replaces an existing destination safely');
  need(/detectUnseenWindowsPowerEvent/.test(s.main) && /kind: 'os-hard-reset'/.test(s.main), 'main records a newly observed OS hard reset');
  need(/createCrashRecorder\(\{[\s\S]{0,1800}reportAppError:\s*\(kind,\s*detail\)\s*=>\s*\{[\s\S]{0,800}recordAppError\(/.test(s.main), 'crash recorder also feeds the unified issue ledger');
  need(/renderer-console-error/.test(s.main), 'main renderer console errors persist');
  need(/clientLog\?:/.test(s.portal) && /case 'client\.log':/.test(s.portal), 'phone/PWA client.log frames are consumed');
  need(/clientLog:/.test(s.main) && /mobile-client-error/.test(s.main), 'phone/PWA errors land in the unified issue ledger');
  need(/!line\.includes\('prior-native-crash'\)/.test(s.doctor), 'doctor never labels a current-boot note about an old dump as a new crash');
  need(/check:issue-capture/.test(s.pkg), 'package registers the issue-capture guard');
  return failures;
}

const failures = audit(sources);
if (failures.length) {
  console.error('check-issue-capture: FAIL');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}

async function waitForFileContent(file, predicate, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const content = fs.readFileSync(file, 'utf8');
      if (predicate(content)) return content;
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`timed out after ${timeoutMs}ms waiting for ${path.basename(file)}`);
}

function mutateRecordAppError(source, search, replacement) {
  const start = source.indexOf('export function recordAppError(');
  const end = source.indexOf('/**\n * Read the most-recent entries', start);
  if (start < 0 || end < 0) return source;
  const record = source.slice(start, end);
  return source.slice(0, start) + record.replace(search, replacement) + source.slice(end);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-issue-guard-'));
try {
  const compile = (source, file) => {
    const output = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
      fileName: file,
    }).outputText;
    const out = path.join(tmp, file.replace(/\.ts$/, '.mjs'));
    fs.writeFileSync(out, output, 'utf8');
    return out;
  };
  const errorMod = await import(pathToFileURL(compile(sources.errorLog, 'errorLog.ts')).href + '?t=' + Date.now());
  errorMod.recordAppError({ kind: 'guard-sample', severity: 'warn', tool: 'guard', message: 'sample issue' }, { dir: tmp });
  const jsonl = fs.readFileSync(path.join(tmp, 'error-log.jsonl'), 'utf8');
  if (!jsonl.includes('guard-sample') || !jsonl.includes('sample issue')) throw new Error('JSONL ledger missed a synchronous recorded issue');
  await waitForFileContent(
    path.join(tmp, 'APEX-ISSUES.md'),
    (md) => md.includes('guard-sample') && md.includes('sample issue'),
  );

  const powerMod = await import(pathToFileURL(compile(sources.power, 'windowsPowerEvents.ts')).href + '?t=' + Date.now());
  const event = powerMod.parseKernelPowerEventXml(`<Event><System><EventRecordID>41</EventRecordID><TimeCreated SystemTime="${new Date().toISOString()}"/></System><EventData><Data Name="BugcheckCode">0</Data><Data Name="PowerButtonTimestamp">0</Data><Data Name="LongPowerButtonPressDetected">false</Data><Data Name="WHEABootErrorCount">0</Data></EventData></Event>`);
  if (!event || event.classification !== 'hard-reset' || event.recordId !== '41') throw new Error('Kernel-Power XML parser missed the hard-reset signature');
  if (!powerMod.observeUnseenWindowsPowerEvent(tmp, event)) throw new Error('first unseen Kernel-Power event was not surfaced');
  if (powerMod.observeUnseenWindowsPowerEvent(tmp, event) !== null) throw new Error('Kernel-Power event was not deduplicated');
  const event2 = { ...event, recordId: '42', timeMs: event.timeMs + 1, timeISO: new Date(event.timeMs + 1).toISOString() };
  if (!powerMod.observeUnseenWindowsPowerEvent(tmp, event2)) throw new Error('a newer Kernel-Power event could not replace the existing marker');
  if (powerMod.observeUnseenWindowsPowerEvent(tmp, event2) !== null) throw new Error('the replacement Kernel-Power marker did not deduplicate');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

const mutations = [
  ['drop markdown refresh', { ...sources, errorLog: mutateRecordAppError(sources.errorLog, 'refreshAppIssuesMarkdown({ dir });', 'void dir;') }],
  ['drop Windows marker replacement', { ...sources, power: sources.power.replace('fs.rmSync(file, { force: true });', 'void file;') }],
  ['drop OS reset recording', { ...sources, main: sources.main.replace("kind: 'os-hard-reset'", "kind: 'ignored-reset'") }],
  ['drop crash issue projection', { ...sources, main: sources.main.replace('reportAppError: (kind, detail) => {', 'ignoredAppError: (kind, detail) => {') }],
  ['ignore phone errors', { ...sources, portal: sources.portal.replace("case 'client.log':", "case 'ignored.client.log':") }],
  ['restore false current-boot crash', { ...sources, doctor: sources.doctor.replace("!line.includes('prior-native-crash') && ", '') }],
];
for (const [name, mutant] of mutations) {
  if (audit(mutant).length === 0) {
    console.error('check-issue-capture: mutation escaped: ' + name);
    process.exit(1);
  }
  console.log('  ok - mutation rejected: ' + name);
}
console.log('check-issue-capture: PASS (OS/App/renderer/mobile failures -> JSONL + Markdown, deduped and doctor-honest).');
