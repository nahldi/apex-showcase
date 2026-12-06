                                                                                 
                                                                            
                                               
import assert from 'node:assert/strict';
import fs from 'node:fs';

const sessions = fs.readFileSync(new URL('../src/stores/sessions.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const fail = (msg) => { console.error(`check-effort-usage-governor: FAIL - ${msg}`); process.exit(1); };

if (!/effort: 'high' as Effort,/.test(sessions)) {
  fail("baseDefaults.effort must be 'high'");
}
if (/effort: 'ultracode' as Effort,/.test(sessions)) {
  fail('ultracode must never be a baseline default');
}
if (!/const capInheritedEffort = \(value: Effort \| undefined\): Effort \| undefined =>\s*\n\s*value && \['ultracode', 'max', 'ascend', 'ascended'\]\.includes\(value\) \? 'high' : value;/.test(sessions)) {
  fail('capInheritedEffort must cap every max tier to high');
}
if (!/capInheritedEffort\(normalizeEffortAlias\(cached\.defaultEffort\)\) \|\| \('high' as Effort\)/.test(sessions)) {
  fail('Customize fallback effort must be capped and default to high');
}
if (!/capInheritedEffort\(currentEffort\) \|\| customizeEffort \|\| capInheritedEffort\(lastEffort\) \|\| fallbackEffort/.test(sessions)) {
  fail('every inherited effort source in newSession must pass through the cap');
}
                                                                        
                                                                              
                                                                               
                                                 
const pickerSite = sessions.match(/setEffort\([\s\S]{0,400}/);
if (pickerSite && /capInheritedEffort/.test(pickerSite[0])) {
  fail('the explicit effort picker must not be capped');
}

                  
const mutants = [
  ['default reverted to ultracode', sessions.replace("effort: 'high' as Effort,", "effort: 'ultracode' as Effort,")],
  ['cap helper neutered', sessions.replace("? 'high' : value;", '? value : value;')],
  ['last-used cap dropped', sessions.replace('capInheritedEffort(lastEffort)', 'lastEffort')],
];
for (const [name, mutated] of mutants) {
  assert.notEqual(mutated, sessions, `${name}: mutation did not apply`);
  const stillPasses =
    /effort: 'high' as Effort,/.test(mutated)
    && !/effort: 'ultracode' as Effort,/.test(mutated)
    && /const capInheritedEffort = \(value: Effort \| undefined\): Effort \| undefined =>\s*\n\s*value && \['ultracode', 'max', 'ascend', 'ascended'\]\.includes\(value\) \? 'high' : value;/.test(mutated)
    && /capInheritedEffort\(currentEffort\) \|\| customizeEffort \|\| capInheritedEffort\(lastEffort\) \|\| fallbackEffort/.test(mutated);
  if (stillPasses) fail(`mutation tooth failed: ${name}`);
}

console.log('check-effort-usage-governor: OK (default high, inherited max tiers capped, picker uncapped, 3 mutants killed)');
