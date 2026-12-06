#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const modulePath = resolve(root, 'electron/tools/appDoctor.ts');
let source = existsSync(modulePath) ? readFileSync(modulePath, 'utf8') : '';
const failures = [];
const assert = (condition, message) => { if (!condition) failures.push(message); };
const fixtureArg = process.argv.find((value) => value.startsWith('--fixture='));
const fixture = process.env.APEX_GUARD_FIXTURE_MUTATION || (fixtureArg ? fixtureArg.slice('--fixture='.length) : '');

if (fixture === 'unbounded-walk') {
  const mutated = source.replace(
    'fs.readdirSync(dir).slice(0, DIRECTORY_SCAN_MAX_ENTRIES)',
    "fs.readdirSync(dir, { recursive: true }).slice(0, DIRECTORY_SCAN_MAX_ENTRIES)",
  );
  if (mutated === source) throw new Error('fixture setup failed: bounded readdir marker not found');
  source = mutated;
} else if (fixture === 'missing-report-cap') {
  const mutated = source.replace('const SERIALIZED_REPORT_MAX_CHARS = 60_000;', 'const SERIALIZED_REPORT_MAX_CHARS = Number.MAX_SAFE_INTEGER;');
  if (mutated === source) throw new Error('fixture setup failed: report cap constant not found');
  source = mutated;
} else if (fixture === 'spawn-import') {
  source = "import { spawn } from 'node:child_process';\n" + source;
} else if (fixture) {
  throw new Error(`unknown APEX_GUARD_FIXTURE_MUTATION: ${fixture}`);
}

assert(!!source, 'electron/tools/appDoctor.ts is missing');
const constants = new Map([
  ['SERIALIZED_REPORT_MAX_CHARS', '60_000'],
  ['FINDINGS_PER_LANE_CAP', '25'],
  ['FINDINGS_TOTAL_CAP', '120'],
  ['DETAIL_MAX_CHARS', '600'],
  ['EVIDENCE_ENTRY_CAP', '5'],
  ['EVIDENCE_MAX_CHARS', '200'],
  ['FACTS_PER_LANE_CAP', '40'],
  ['LOG_TAIL_DEFAULT', '200'],
  ['LOG_TAIL_MAX', '1_000'],
  ['RAW_LOG_READ_MAX_BYTES', '128 * 1_024'],
  ['DIRECTORY_SCAN_MAX_ENTRIES', '500'],
  ['LANE_DEADLINE_MS', '1_500'],
  ['SWEEP_DEADLINE_MS', '8_000'],
  ['CHILD_PROCESS_SPAWN_CAP', '0'],
  ['PROVIDER_CALL_CAP', '0'],
  ['CAPABILITY_GAP_LIST_CAP', '20'],
]);
for (const [name, literal] of constants) {
  assert(source.includes(`const ${name} = ${literal};`), `missing exact cap ${name} = ${literal}`);
}
assert(!/readdirSync\([^)]*recursive\s*:\s*true/.test(source), 'recursive directory scan is forbidden');
assert(source.includes('fs.openSync(file, \'r\')') && source.includes('fs.readSync(fd, buffer, 0, bytes, start)'),
  'log tail is not a positioned bounded read');
assert(!/readFileSync\([^\n]*(?:lifecycle\.log|crash\.log)/.test(source), 'lifecycle/crash log is read whole');
assert(source.includes('runLaneWithDeadline') && source.includes('LANE_DEADLINE_MS'), 'per-lane deadline is not enforced');
assert(source.includes('sweepDeadline') && source.includes('SWEEP_DEADLINE_MS'), 'whole-sweep deadline is not enforced');
assert(!/from ['"](?:node:)?child_process['"]|require\(['"](?:node:)?child_process['"]\)/.test(source),
  'appDoctor.ts imports child_process');
assert(source.includes('enforceSerializedCap(report)'), 'serialized report clamp is not called');

if (failures.length) {
  console.error(`check-app-doctor-caps: ${failures.length} failure(s):`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log('check-app-doctor-caps: pass');
