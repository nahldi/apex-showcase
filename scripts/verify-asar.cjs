                                                                     
const fs = require('fs');
const p = process.argv[2];
const s = fs.readFileSync(p).toString('latin1');
const mutationFixture = process.argv.includes('--fixture=missing-probe');
const probes = [
  'elxr:panel', 'elxr:daemon', 'elxr:approve',
  'ElxrControlPanel', 'elxr_cost', 'elxr_payments', 'elxr_daemon',
  'elxr_inbox', 'elxr_verify', 'elxr_session_health', 'elxr_tos_gate', 'elxr_shadow', 'elxr_learn',
];
if (mutationFixture) probes.push('__apex_missing_mutation_probe__');
let ok = true;
for (const t of probes) {
  const hit = s.includes(t);
  if (!hit) ok = false;
  console.log((hit ? 'FOUND   ' : 'MISSING ') + t);
}
process.exit(ok ? 0 : 1);
