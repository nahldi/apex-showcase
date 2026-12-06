import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n');
const snapshot = { main: read('electron/main.ts'), preload: read('electron/preload.ts'), types: read('src/types.ts') };

function inspect({ main, preload, types }) {
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };
  need(main.includes("path.join(userDataDir, 'subagent-jobs')"), 'per-job userData directory missing');
  need(/SUBAGENT_JOB_TEXT_CAP\s*=\s*32_?000/.test(main), '32k prompt/output cap missing');
  need(/SUBAGENT_JOB_HISTORY_CAP\s*=\s*200/.test(main), '200-file history cap missing');
  need(/truncated[\s\S]{0,180}?originalChars/.test(main), 'truncation disclosure missing');
  need(/toolCallSummary/.test(main) && /SUBAGENT_JOB_TOOL_SUMMARY_CAP/.test(main), 'bounded tool-call summary missing');
  need(/function persistSubagentJobRecord[\s\S]{0,2600}?try\s*\{[\s\S]{0,2200}?catch\s*\{\s*\}/.test(main), 'job writes are not explicitly never-throwing');
  need(/function pruneSubagentJobRecords/.test(main), 'job-record pruning missing');
  const setMatches = [...main.matchAll(/subagentJobs\.set\([^;]+;[\s\S]{0,260}?persistSubagentJobRecord\(/g)];
  need(setMatches.length >= 3, `all three subagentJobs.set sites must mirror (found ${setMatches.length})`);
  const settleStart = main.indexOf('function settleSubagentJobError');
  const settleEnd = main.indexOf('\n}', settleStart);
  need(settleStart >= 0 && main.slice(settleStart, settleEnd + 2).includes('persistSubagentJobRecord(job)'), 'error settlement is not persisted');
  need(/\.finally\(\(\)\s*=>\s*\{[\s\S]{0,700}?endedAt[\s\S]{0,350}?persistSubagentJobRecord\(job\)/.test(main), 'terminal live-job write missing');
  need(main.includes("ipcMain.handle('subagentJobs:history'") && main.includes("ipcMain.handle('subagentJobs:get'"), 'job history IPC missing');
  need(/subagentJobs:\s*\{[\s\S]{0,350}?history:[\s\S]{0,120}?subagentJobs:history[\s\S]{0,250}?get:[\s\S]{0,120}?subagentJobs:get/.test(preload), 'job preload bridge missing');
  need(/interface DurableSubagentJobRecord/.test(types) && /subagentJobs:[\s\S]{0,300}?history[\s\S]{0,250}?get/.test(types), 'job renderer types missing');
  return failures;
}

const failures = inspect(snapshot);
if (failures.length) throw new Error(`check-job-durability: ${failures.join('; ')}`);
const mutants = [
  ['mirror', 'main', 'persistSubagentJobRecord(job);', 'void job;'],
  ['cap', 'main', 'const SUBAGENT_JOB_TEXT_CAP = 32_000;', 'const SUBAGENT_JOB_TEXT_CAP = 320_000;'],
  ['ipc', 'preload', "ipcRenderer.invoke('subagentJobs:history'", "ipcRenderer.invoke('subagentJobs:missing'"],
];
for (const [label, file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error(`mutation anchor missing: ${label}`);
  const mutant = { ...snapshot, [file]: snapshot[file].replace(from, to) };
  if (inspect(mutant).length === 0) throw new Error(`mutation survived: ${label}`);
}
console.log(`check-job-durability: PASS (${mutants.length} mutation teeth rejected)`);
