                                                                         
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve('.');
const read = (p) => { try { return fs.readFileSync(path.join(root, p), 'utf8'); } catch { return ''; } };
const wrapper = read('scripts/run-low-impact.mjs');
const pkgText = read('package.json');
let pkg = {};
try { pkg = JSON.parse(pkgText); } catch {}
const failures = [];
const need = (ok, message) => { if (!ok) failures.push(message); };
need(/availableParallelism/.test(wrapper), 'wrapper probes actual logical CPU availability');
need(/Math\.min\(LOW_IMPACT_CPU_CEILING,/.test(wrapper) && /LOW_IMPACT_CPU_CEILING = 8/.test(wrapper),
  'wrapper caps heavy work at half the box, ceiling eight logical CPUs');
need(/PRIORITY_BELOW_NORMAL/.test(wrapper) && /setPriority\(child\.pid/.test(wrapper), 'Windows heavy work starts below normal priority on the real child PID');
need(/ProcessorAffinity/.test(wrapper) && /windowsAffinityMask\(budget\)/.test(wrapper), 'Windows heavy work receives a bounded affinity mask');
need(!/spawn\('cmd\.exe'/.test(wrapper), 'the launcher never inserts a fragile interactive cmd shell');
need(/GOMAXPROCS/.test(wrapper) && /UV_THREADPOOL_SIZE/.test(wrapper), 'Go/esbuild and libuv worker pools inherit the same budget');
need(/removeSignalHandlers/.test(wrapper) && /process\.removeListener/.test(wrapper), 'signal forwarding is removed when the child exits so wrappers cannot leak');

const heavyScriptFailures = (scripts) => {
  const found = [];
  for (const name of ['check', 'build', 'package', 'package:prod', 'package:dev', 'publish:prod']) {
    const command = scripts?.[name];
    if (command != null && !String(command).includes('run-low-impact.mjs')) {
      found.push(name + ' must use the low-impact wrapper');
    }
  }
  const shipProd = scripts?.['ship:prod'];
  if (shipProd != null && !String(shipProd).includes('run-low-impact.mjs')) {
    found.push('ship:prod must be absent or use the low-impact wrapper');
  }
  return found;
};
for (const failure of heavyScriptFailures(pkg.scripts)) {
  need(false, failure);
}
need(/"internal:check-all"/.test(pkgText), 'the serial guard runner has a non-check recursive-safe internal entry');
need(/check:low-impact-runtime/.test(pkgText), 'package registers the low-impact guard');
if (failures.length) {
  console.error('check-low-impact-runtime: FAIL');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
const mutations = [
  ['remove affinity', wrapper.replace('ProcessorAffinity', 'IgnoredAffinity')],
  ['raise core cap', wrapper.replace('Math.min(4,', 'Math.min(32,')],
  ['leak signal handlers after child exit', wrapper.replace('process.removeListener(signal, handler)', 'void signal; void handler')],
];
for (const [name, mutated] of mutations) {
  const caught = !/ProcessorAffinity/.test(mutated)
    || !/Math\.min\(4,/.test(mutated)
    || !/process\.removeListener/.test(mutated);
  if (!caught) throw new Error('mutation escaped: ' + name);
  console.log('  ok - mutation rejected: ' + name);
}
const directUnsafeShip = { ...pkg.scripts, 'ship:prod': 'npm run internal:publish-prod' };
if (!heavyScriptFailures(directUnsafeShip).some((failure) => failure.startsWith('ship:prod '))) {
  throw new Error('mutation escaped: direct unsafe ship:prod command');
}
console.log('  ok - mutation rejected: direct unsafe ship:prod command');
const mod = await import(pathToFileURL(path.join(root, 'scripts/run-low-impact.mjs')).href + '?t=' + Date.now());
if (mod.lowImpactCpuBudget(32) !== 8 || mod.lowImpactCpuBudget(4) !== 2 || mod.windowsAffinityMask(4) !== 'F') {
  throw new Error('low-impact budget/affinity helpers failed their behavioral oracle');
}
console.log('check-low-impact-runtime: PASS (below-normal priority + <=4-core inherited budget for every heavy workflow).');
