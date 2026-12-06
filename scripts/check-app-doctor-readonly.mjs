#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');
let main = read('electron/main.ts');
const approval = read('electron/actionApproval.ts');
const modulePath = resolve(root, 'electron/tools/appDoctor.ts');
let source = existsSync(modulePath) ? read('electron/tools/appDoctor.ts') : '';
const failures = [];
const assert = (condition, message) => { if (!condition) failures.push(message); };
const fixtureArg = process.argv.find((value) => value.startsWith('--fixture='));
const fixture = process.env.APEX_GUARD_FIXTURE_MUTATION || (fixtureArg ? fixtureArg.slice('--fixture='.length) : '');

if (fixture === 'repair-in-plansafe') {
  const mutated = main.replace("'app_doctor',", "'app_doctor', 'app_doctor_repair',");
  if (mutated === main) throw new Error('fixture setup failed: app_doctor planSafe marker not found');
  main = mutated;
} else if (fixture === 'doctor-writes') {
  source += "\nfunction fixtureDoctorWrite() { fs.writeFileSync('fixture', 'x'); }\n";
} else if (fixture === 'doctor-async-writes') {
  source += "\nimport { writeFile as fixtureWriteFile } from 'node:fs/promises';\nasync function fixtureDoctorAsyncWrite() { await fixtureWriteFile('fixture', 'x'); }\n";
} else if (fixture === 'doctor-aliased-writes') {
  source += "\nimport { writeFile as fixtureWriteFile } from 'node:fs';\nfunction fixtureDoctorAliasedWrite() { fixtureWriteFile('fixture', 'x', () => {}); }\n";
} else if (fixture) {
  throw new Error(`unknown APEX_GUARD_FIXTURE_MUTATION: ${fixture}`);
}

assert(!!source, 'electron/tools/appDoctor.ts is missing');
assert(/app_doctor:\s*'low'/.test(main), "TOOL_RISK does not classify app_doctor as low");
assert(/app_doctor_repair:\s*'high'/.test(main), "TOOL_RISK does not reserve app_doctor_repair as high");
const planStart = main.indexOf('const planSafe = new Set([');
const planEnd = planStart < 0 ? -1 : main.indexOf(']);', planStart);
const plan = planStart >= 0 && planEnd > planStart ? main.slice(planStart, planEnd) : '';
assert(plan.includes("'app_doctor'"), 'planSafe omits app_doctor');
assert(!plan.includes("'app_doctor_repair'"), 'planSafe includes app_doctor_repair');
assert(/app_doctor:\s*'readonly'/.test(approval), "TOOL_CAPABILITY does not classify app_doctor as readonly");
const mutationNames = [
  'appendFile', 'appendFileSync', 'chmod', 'chmodSync', 'chown', 'chownSync',
  'copyFile', 'copyFileSync', 'cp', 'cpSync', 'createWriteStream', 'fchmod',
  'fchmodSync', 'fchown', 'fchownSync', 'fdatasync', 'fdatasyncSync', 'ftruncate',
  'ftruncateSync', 'fsync', 'fsyncSync', 'futimes', 'futimesSync', 'lchmod',
  'lchmodSync', 'lchown', 'lchownSync', 'link', 'linkSync', 'lutimes',
  'lutimesSync', 'mkdir', 'mkdirSync', 'mkdtemp', 'mkdtempSync', 'rename',
  'renameSync', 'rm', 'rmSync', 'rmdir', 'rmdirSync', 'symlink', 'symlinkSync',
  'truncate', 'truncateSync', 'unlink', 'unlinkSync', 'utimes', 'utimesSync',
  'write', 'writeFile', 'writeFileSync', 'writeSync',
  'promises',
];
const mutationAlternation = mutationNames.join('|');
const fsNamespaceAliases = new Set(['fs']);
for (const match of source.matchAll(/import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+['"](?:node:)?fs['"]/g)) {
  fsNamespaceAliases.add(match[1]);
}
for (const match of source.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\(\s*['"](?:node:)?fs['"]\s*\)/g)) {
  fsNamespaceAliases.add(match[1]);
}
for (const match of source.matchAll(/import\s+([A-Za-z_$][\w$]*)\s+from\s+['"](?:node:)?fs['"]/g)) {
  fsNamespaceAliases.add(match[1]);
}
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const namespaceAlternation = [...fsNamespaceAliases].map(escapeRegExp).join('|');
const namespaceMutation = new RegExp(
  `\\b(?:${namespaceAlternation})\\s*\\.\\s*(?:${mutationAlternation})(?:\\s*\\(|\\b)`,
);
const namedFsImports = Array.from(
  source.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](?:node:)?fs(?:\/promises)?['"]/gs),
  (match) => match[1],
).join(',');
const namedImportMutation = new RegExp(`(?:^|,)\\s*(?:${mutationAlternation})(?:\\s+as\\s+\\w+)?\\s*(?:,|$)`);
assert(namedImportMutation.test('writeFile as fixtureWriteFile'),
  'appDoctor guard negative fixture must detect an aliased node:fs mutation import');
const destructuredMutation = new RegExp(
  `\{[^}]*\\b(?:${mutationAlternation})\\b[^}]*\}\\s*=\\s*(?:require\\(\\s*['"](?:node:)?fs['"]\\s*\\)|(?:${namespaceAlternation}))`,
  's',
);
assert(!namespaceMutation.test(source) && !namedImportMutation.test(namedFsImports) && !destructuredMutation.test(source),
  'read-only appDoctor module contains a filesystem mutation call or binding');
assert(!/['"]node:fs\/promises['"]|\bfs\.promises\b/.test(source),
  'read-only appDoctor module must not import the asynchronous filesystem namespace');
assert(!/\bimport\s*\(\s*['"](?:node:)?fs(?:\/promises)?['"]\s*\)/.test(source),
  'read-only appDoctor module must not dynamically import a filesystem namespace');
const openCalls = Array.from(source.matchAll(/\bfs\.openSync\s*\(([^\n;]+)\)/g), (match) => match[1]);
assert(openCalls.length > 0, 'read-only appDoctor module must retain its bounded file-read path');
assert(openCalls.every((args) => /,\s*['"]r['"]\s*$/.test(args)),
  'every appDoctor fs.openSync call must use the literal read-only r flag');

if (failures.length) {
  console.error(`check-app-doctor-readonly: ${failures.length} failure(s):`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log('check-app-doctor-readonly: pass');
