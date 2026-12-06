#!/usr/bin/env node
                                                                                          
                                                                                             
                                                                                       
                                                                                         

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const artifactDir = join(root, '.apex-artifacts', 'verifier-evidence-completeness');
mkdirSync(artifactDir, { recursive: true });

const outfile = join(artifactDir, `action-approval-${process.pid}.mjs`);

let failures = 0;
const check = (condition, message) => {
  if (condition) console.log(`  ok: ${message}`);
  else { console.error(`FAIL: ${message}`); failures++; }
};

const longCommand = Array(12).fill('for f in scripts/check-model-picker-declutter.mjs scripts/check-moonshot-provider.mjs scripts/check-motion-language.mjs scripts/check-verifier-falsedeny-family.mjs scripts/check-verifier-unavailable-policy.mjs scripts/check-verifier-evidence-completeness.mjs; do node "$f" || true; done').join(' && ');

const load = async () => {
  await build({
    entryPoints: [join(root, 'electron', 'actionApproval.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
    external: ['electron'],
  });
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
};

const run = async () => {
  const mod = await load();
  const { buildVerifierPrompt } = mod;

                                                                                     
  const req = {
    tool: 'bash',
    argsSummary: longCommand,
    whatItDoes: longCommand,
    blastRadius: 'local',
    reversibility: 'reversible',
    tier: 'A',
    workspaceDir: root,
    userIntentSummary: '',
  };
  const { user } = buildVerifierPrompt(req);
  const parsed = JSON.parse(user);

  check(parsed.argsSummary === longCommand, 'argsSummary reaches verifier byte-identical (no truncation)');
  check(parsed.whatItDoes === longCommand, 'whatItDoes reaches verifier byte-identical (no truncation)');
  check(parsed.argsSummary.length > 2000, 'argsSummary length preserved (>2000 chars)');
  check(!parsed.argsSummary.includes('…'), 'no truncation ellipsis in verifier argsSummary');
  check(!parsed.whatItDoes.includes('…'), 'no truncation ellipsis in verifier whatItDoes');

                                                                                     
                                                                                             
                                                                                       

                                                                                         
                                                                                            
                                                                                                
  check(parsed.evidence_incomplete !== true, 'complete evidence does not carry incomplete flag');

  console.log(failures === 0 ? 'PASS' : `FAIL: ${failures} violations`);
  process.exit(failures === 0 ? 0 : 1);
};

run().catch((e) => {
  console.error('script error', e);
  process.exit(1);
});
