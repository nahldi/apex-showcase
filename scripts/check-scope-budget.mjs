import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const scope = read('electron/tools/scope.ts');
const main = read('electron/main.ts');
const recon = read('electron/tools/recon.ts');
const reconKit = read('electron/tools/reconKit.ts');
const done = read('ROADMAP-DONE.md');

assert(/request_count\?: number/.test(scope), 'scope store must track request_count');
assert(/export function consumeScopeRequests/.test(scope), 'scope.ts must export consumeScopeRequests');
assert(/requested > remaining/.test(scope), 'consumeScopeRequests must refuse over-budget requests');
assert(/request_count: 0/.test(scope), 'scope_guard_set must reset request_count');
assert(/Optional enforced request cap/.test(scope), 'scope_guard_set schema must describe max_requests as enforced');

assert(/consumeScopeRequests/.test(main), 'main process must import consumeScopeRequests');
assert(/function reserveRoeRequestBudget/.test(main), 'main process must centralize ROE budget reservations');
for (const label of ['http_request', 'request_replay', 'request_compare base', 'request_compare variant']) {
  assert(main.includes(label), `main process must reserve ROE budget for ${label}`);
}

assert(/consumeScopeRequests/.test(recon), 'reachability_probe module must import consumeScopeRequests');
assert(/reachability_probe/.test(recon.match(/consumeScopeRequests[\s\S]{0,200}/)?.[0] || ''), 'reachability_probe must consume request budget per hop');

assert(/consumeScopeRequests/.test(reconKit), 'reconKit must import consumeScopeRequests');
for (const label of ['recon ${scheme} HEAD', 'recon ${scheme} GET', 'recon nuclei', 'cloud_audit', 'race burst']) {
  assert(reconKit.includes(label), `reconKit must reserve ROE budget for ${label}`);
}

assert(/ROE request cap enforcement/.test(done), 'ROADMAP-DONE must record ROE request cap enforcement');

if (!process.exitCode) {
  console.log('scope request budget contract OK');
}
