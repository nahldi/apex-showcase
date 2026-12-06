#!/usr/bin/env node
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const guards = readdirSync(scriptsDir)
  .filter((name) => /^check-.*\.mjs$/.test(name) && name !== basename(fileURLToPath(import.meta.url)))
  .map((name) => ({ name, text: readFileSync(join(scriptsDir, name), 'utf8').replace(/\r\n/g, '\n') }));

const moduleOwners = new Map([
  ['../electron/agentControl.ts', 'check-agent-control-boundary.mjs'],
  ['../electron/coldStore.ts', 'check-cold-store-boundary.mjs'],
  ['../electron/sync.ts', 'check-sync-transaction-boundary.mjs'],
  ['../electron/durableFs.ts', 'check-durable-fs-boundary.mjs'],
  ['../electron/sessionIndexMerge.ts', 'check-session-index-merge-boundary.mjs'],
]);

function ownershipViolations(entries) {
  const failures = [];
  for (const [modulePath, expectedGuard] of moduleOwners) {
    const marker = `const MODULE_UNDER_GUARD = '${modulePath}';`;
    const owners = entries.filter((entry) => entry.text.includes(marker)).map((entry) => entry.name);
    if (owners.length !== 1 || owners[0] !== expectedGuard) {
      failures.push(`${modulePath} behavioral owner is [${owners.join(', ')}], expected only ${expectedGuard}`);
    }
  }

                                                                                
                                      
  const kvOwners = entries
    .filter((entry) => entry.text.includes('memoryCenter:kvDelete') && entry.text.includes('kvDeletionBlocked\\(scope, key, address\\.force'))
    .map((entry) => entry.name);
  if (kvOwners.length !== 1 || kvOwners[0] !== 'check-memory-kv-identity.mjs') {
    failures.push(`memoryCenter:kvDelete behavioral owner is [${kvOwners.join(', ')}], expected only check-memory-kv-identity.mjs`);
  }
  return failures;
}

const failures = ownershipViolations(guards);

                                                                              
                                          
const kvOwner = guards.find((entry) => entry.name === 'check-memory-kv-identity.mjs');
if (!kvOwner) failures.push('mutation setup failed: KV owner missing');
else {
  const duplicate = [...guards, { name: 'mutant-duplicate.mjs', text: kvOwner.text }];
  if (ownershipViolations(duplicate).length === 0) failures.push('mutation survived: duplicate KV behavioral owner');
  const missing = guards.filter((entry) => entry.name !== kvOwner.name);
  if (ownershipViolations(missing).length === 0) failures.push('mutation survived: missing KV behavioral owner');
}
const agentOwner = guards.find((entry) => entry.name === 'check-agent-control-boundary.mjs');
if (!agentOwner) failures.push('mutation setup failed: agent-control owner missing');
else {
  const duplicate = [...guards, { name: 'mutant-agent-owner.mjs', text: agentOwner.text }];
  if (ownershipViolations(duplicate).length === 0) failures.push('mutation survived: duplicate module behavioral owner');
}

if (failures.length) {
  console.error('guard contract ownership FAILED');
  for (const failure of failures) console.error(' -', failure);
  process.exit(1);
}
console.log('guard contract ownership passed (5 module owners + sole KV behavior owner; 3/3 mutations killed)');
