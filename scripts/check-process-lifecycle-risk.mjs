#!/usr/bin/env node
   
                                                                    
                                                                         
                                                                                 
   
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const scratch = mkdtempSync(join(tmpdir(), 'apex-process-lifecycle-risk-'));
const sourcePath = join(root, 'electron', 'actionApproval.ts');
let seq = 0;

process.on('exit', () => { try { rmSync(scratch, { recursive: true, force: true }); } catch {                   } });

async function load(source) {
  const outfile = join(scratch, `actionApproval-${seq++}.mjs`);
  await build({
    stdin: { contents: source, resolveDir: join(root, 'electron'), sourcefile: 'actionApproval.ts', loader: 'ts' },
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

function runSuite(approval) {
  const failures = [];
  const expect = (condition, label, detail) => {
    if (!condition) failures.push(`${label} :: ${JSON.stringify(detail)}`);
  };
  const ctx = { workspaceDir: 'C:\\fixture\\workspace', allowDirs: [] };
  const list = approval.classifyActionRisk('process_list', {}, ctx);
  const logs = approval.classifyActionRisk('process_logs', { id: 'bg-owned' }, ctx);
  const stop = approval.classifyActionRisk('process_stop', { id: 'bg-owned' }, ctx);

  expect(approval.TOOL_CAPABILITY.process_list === 'owned-process-read',
    'process_list has owned-process-read capability metadata', approval.TOOL_CAPABILITY.process_list);
  expect(approval.TOOL_CAPABILITY.process_logs === 'owned-process-read',
    'process_logs has owned-process-read capability metadata', approval.TOOL_CAPABILITY.process_logs);
  expect(approval.TOOL_CAPABILITY.process_stop === 'owned-process-stop',
    'process_stop has owned-process-stop capability metadata', approval.TOOL_CAPABILITY.process_stop);
  for (const [name, risk] of [['process_list', list], ['process_logs', logs]]) {
    expect(risk.tier === 'A' && risk.blastRadius === 'local' && risk.reversible === true,
      `${name} is low-risk local reversible inspection`, risk);
  }
  expect(stop.tier === 'B', 'process_stop remains Tier B/audited', stop);
  expect(stop.blastRadius === 'local' && stop.reversible === true,
    'process_stop reports local reversible owned-process scope', stop);
  expect(!stop.reasons.some((reason) => /remote|repo-remote|irreversible/i.test(reason)),
    'process_stop metadata never claims remote or irreversible impact', stop);
  return failures;
}

const source = readFileSync(sourcePath, 'utf8');
const realFailures = runSuite(await load(source));
if (realFailures.length) {
  console.error('check-process-lifecycle-risk: FAIL');
  for (const failure of realFailures) console.error(`  - ${failure}`);
  process.exit(1);
}

const mutants = [
  ['process_stop is remote/irreversible again', (text) => text
    .replace("process_stop: 'owned-process-stop'", "process_stop: 'external-mutation'")],
  ['process reads lose local metadata', (text) => text
    .replace("process_list: 'owned-process-read', process_logs: 'owned-process-read'",
      "process_list: 'readonly', process_logs: 'readonly'")],
];
let bitten = 0;
for (const [label, mutate] of mutants) {
  const changed = mutate(source);
  if (changed === source) {
    console.error(`check-process-lifecycle-risk: FAIL - mutation tooth "${label}" changed nothing`);
    process.exit(1);
  }
  const failures = runSuite(await load(changed));
  if (!failures.length) {
    console.error(`check-process-lifecycle-risk: FAIL - mutation tooth "${label}" was not caught`);
    process.exit(1);
  }
  bitten++;
}

console.log(`check-process-lifecycle-risk: PASS (6 lifecycle assertions; ${bitten}/${mutants.length} mutation teeth bite)`);
