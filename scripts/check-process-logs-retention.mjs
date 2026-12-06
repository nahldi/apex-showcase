                                                                                  
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8');
let failures = 0;
const fail = (message) => { console.error('check-process-logs-retention: FAIL - ' + message); failures++; };
const need = (re, message) => { if (!re.test(main)) fail(message); };

need(/const retiredBgLogs = new Map<string,\s*\{\s*name: string;\s*exitCode: number;\s*out: string;\s*endedAt: number\s*\}>\(\)/, 'bounded retiredBgLogs map must exist');
const cap = main.match(/const RETIRED_BG_LOG_CAP\s*=\s*(\d+)/);
if (!cap || Number(cap[1]) > 48) fail('retired log ring cap must exist and be at most 48');
need(/const RETIRED_BG_LOG_TTL_MS\s*=\s*30\s*\*\s*60_000/, 'retired logs must expire after 30 minutes');
need(/function retireBgProcessLog\([\s\S]{0,700}out:\s*bp\.out\.slice\(-20_000\)[\s\S]{0,500}retiredBgLogs\.size > RETIRED_BG_LOG_CAP/, 'retirement helper must keep final 20k output and evict over-cap entries');
need(/child\.on\('exit',[\s\S]{0,350}retireBgProcessLog\(id, bp/, 'exit handler must snapshot final logs');
need(/child\.on\('error',[\s\S]{0,350}retireBgProcessLog\(id, bp/, 'spawn-error handler must snapshot final logs');
need(/function reapWorkerProcessResources[\s\S]{0,900}retireBgProcessLog\(id, bp[\s\S]{0,180}bgProcesses\.delete\(id\)/, 'worker reap must retire logs before immediate deletion');

const logsStart = main.indexOf("if (name === 'process_logs')");
const stopStart = main.indexOf("if (name === 'process_stop')", logsStart);
const stopEnd = main.indexOf("if (name === 'bash')", stopStart);
if (logsStart < 0 || stopStart < 0 || stopEnd < 0) fail('could not isolate process logs and stop handlers');
const logs = main.slice(logsStart, stopStart);
const stop = main.slice(stopStart, stopEnd);
need(/function pruneRetiredBgLogs\(/, 'TTL prune helper must exist');
if (!/retiredBgLogs\.get\(id\)/.test(logs)) fail('process_logs must fall back to retiredBgLogs');
if (!/exited \$\{r\.exitCode\} \(reaped\)/.test(logs)) fail('process_logs must label retained output as reaped');
if (logs.indexOf('retiredBgLogs.get(id)') > logs.indexOf('error: no such process')) fail('process_logs fallback must run before no-such-process');
if (!/retiredBgLogs\.get\(id\)/.test(stop)) fail('process_stop must fall back to retiredBgLogs');
if (!/already exited \$\{r\.exitCode\} \(nothing to stop\)/.test(stop)) fail('process_stop must return success-ish already-exited text');
if (stop.indexOf('retiredBgLogs.get(id)') > stop.indexOf('error: no such process')) fail('process_stop fallback must run before no-such-process');

if (failures) process.exit(1);
console.log('check-process-logs-retention: OK');
