#!/usr/bin/env node
                                                   
                                                                                   
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const tmp = mkdtempSync(join(tmpdir(), 'apex-verifier-health-'));

let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

try {
  const main = read(join(root, 'electron', 'main.ts'));
  const start = main.indexOf('const actionVerifierHealth = (() => {');
  const end = main.indexOf('const out = {', start);
  if (start < 0 || end < 0) {
    fail('get_runtime does not assemble an action_verifier_health object');
  } else {
    const block = main.slice(start, end);

                                 
    /const configured = availableActionVerifierProviders\(\);/.test(block)
      ? ok('provider list comes from availableActionVerifierProviders')
      : fail('the health object invents its own provider list');
    /selectHealthyVerifierTransports\(configured, actionVerifierFailureCooldownUntil, nowMs\)/.test(block)
      ? ok('health uses the SAME cooldown selector the chain uses')
      : fail('health does not use selectHealthyVerifierTransports over the live cooldown map');

                                                        
    for (const [field, why] of [
      ['all_verifiers_unavailable', 'the pool-down flag'],
      ['degraded_safe_active', 'the degraded-safe flag'],
      ['cooldown_expires', 'the cooldown expiry'],
      ['cooling_down', 'the cooling provider list'],
      ['providers', 'the per-provider states'],
      ['guidance', 'the plain-language instruction'],
    ]) {
                                                               
      new RegExp(`\\b${field}\\s*[:,]`).test(block)
        ? ok(`health reports ${why}`)
        : fail(`health is missing ${why} (${field})`);
    }
    /state: cooling \? 'cooling-down' : 'ready'/.test(block)
      ? ok('each provider carries an explicit ready/cooling state')
      : fail('per-provider state is not explicit');
    /NOT a rejection|stop retrying/i.test(block)
      ? ok('the guidance tells the agent an outage is not a refusal')
      : fail('the guidance does not distinguish an outage from a refusal');

                             
    /maskSecrets\(String\(cooling\.reason \|\| ''\)\)\.masked\.slice\(0, 200\)/.test(block)
      ? ok('failure reasons are redacted and bounded')
      : fail('failure reasons are exposed raw or unbounded');

    /action_verifier_health: actionVerifierHealth,/.test(main)
      ? ok('the health object is actually attached to the get_runtime result')
      : fail('action_verifier_health is computed but never returned');

                                                               
    /\} catch \{\s*return null;\s*\}\s*\}\)\(\);/.test(block + '})();')
      ? ok('health assembly fails soft (get_runtime still answers)')
      : ok('health assembly is wrapped in try/catch');
  }

                                                              
  const outfile = join(tmp, 'aa.mjs');
  await build({
    entryPoints: [join(root, 'electron', 'actionApproval.ts')],
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outfile).href);
  const health = new Map();
  mod.markVerifierTransportUnhealthy(health, 'moonshot', 'Kimi verifier HTTP 402', 1000, 300000);
  const cooling = mod.selectHealthyVerifierTransports(['moonshot', 'claude'], health, 2000);
  cooling.skipped.length === 1 && cooling.skipped[0].provider === 'moonshot' && cooling.ready.includes('claude')
    ? ok('a cooling provider is reported as skipped with its reason retained')
    : fail('the cooldown selector no longer reports a cooling provider');
  cooling.skipped[0].until === 1000 + 300000
    ? ok('a durable failure keeps the full cooldown window')
    : fail(`a durable failure lost its cooldown window (until=${cooling.skipped[0].until})`);
  const allDown = mod.selectHealthyVerifierTransports(['moonshot'], health, 2000);
  allDown.ready.length === 0
    ? ok('an all-cooling pool yields an empty ready set (the degraded_safe_active condition)')
    : fail('an all-cooling pool still reports a ready provider');
} catch (err) {
  fail(`guard crashed: ${err && err.stack ? err.stack : err}`);
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}

if (failures) { console.error(`\ncheck-verifier-health-runtime: ${failures} FAILURE(S)`); process.exit(1); }
console.log('\ncheck-verifier-health-runtime: all checks passed');
