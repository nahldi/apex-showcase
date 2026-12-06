                                                                 
                                                                         
                                                                               
                                                                            
                         







import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lowImpactCpuBudget } from './run-low-impact.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'scripts', 'run-low-impact.mjs'), 'utf8');

const failures = [];
const assert = (cond, msg) => { if (!cond) failures.push(msg); };

                                                                               
assert(lowImpactCpuBudget(16) === 8, `expected a 16-core box to budget half its cores, got ${lowImpactCpuBudget(16)}`);
assert(lowImpactCpuBudget(64) === 8, `the ceiling must still cap a very large box, got ${lowImpactCpuBudget(64)}`);
assert(lowImpactCpuBudget(4) === 2, `the halving formula must still halve when applied naively (got ${lowImpactCpuBudget(4)})`);
assert(lowImpactCpuBudget(2) === 1, `nested twice would reach 1 core (got ${lowImpactCpuBudget(2)})`);

                                                                               
assert(/APEX_LOW_IMPACT_CPUS/.test(src), 'run-low-impact must publish APEX_LOW_IMPACT_CPUS so nested wraps can detect re-entry');
assert(/const\s+inheritedCpus\s*=\s*Number\(process\.env\.APEX_LOW_IMPACT_CPUS\)/.test(src),
  'run-low-impact must READ APEX_LOW_IMPACT_CPUS to detect an already-low-impact context');
assert(/alreadyLowImpact\s*\n?\s*\?\s*Math\.max\(1,\s*Math\.floor\(inheritedCpus\)\)\s*\n?\s*:\s*lowImpactCpuBudget\(logical\)/.test(src.replace(/\r/g, '')),
  'the budget must REUSE the inherited cpu count when already low-impact, and only call lowImpactCpuBudget on a fresh (outermost) wrap');

                                                                                
{
                                                  
  const mutated = src.replace(/const\s+inheritedCpus\s*=\s*Number\(process\.env\.APEX_LOW_IMPACT_CPUS\)/, 'const inheritedCpus = NaN');
  assert(mutated !== src, 'mutation harness failed to locate the re-entry read');
  const stillDetects = /const\s+inheritedCpus\s*=\s*Number\(process\.env\.APEX_LOW_IMPACT_CPUS\)/.test(mutated);
  assert(!stillDetects, 'TOOTHLESS: the re-entry assertion would pass with the detection removed');
}
{
                                                 
  const mutated = src.replace(
    /alreadyLowImpact[\s\S]{0,80}?lowImpactCpuBudget\(logical\)/,
    'const budget = lowImpactCpuBudget(logical)',
  );
  assert(mutated !== src, 'mutation harness failed to locate the budget selection');
  const stillGuarded = /alreadyLowImpact\s*\n?\s*\?\s*Math\.max\(1,\s*Math\.floor\(inheritedCpus\)\)/.test(mutated.replace(/\r/g, ''));
  assert(!stillGuarded, 'TOOTHLESS: the budget assertion would pass with unconditional re-halving restored');
}

if (failures.length) {
  for (const f of failures) console.error('FAIL: ' + f);
  process.exit(1);
}
console.log('check:low-impact-idempotent OK -- nested wraps reuse the inherited CPU budget instead of re-halving (2 mutation self-tests passed)');
