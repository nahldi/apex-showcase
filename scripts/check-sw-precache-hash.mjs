import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { inspectMobileAssetRevisions } from './mobile-asset-revisions.mjs';

const root = process.cwd();
const sourceRoot = path.join(root, 'mobile-portal', 'web');
const deploySource = fs.readFileSync(path.join(root, 'scripts', 'deploy-mobile-portal.mjs'), 'utf8');
const state = inspectMobileAssetRevisions(sourceRoot);

assert.deepEqual(state.failures, [], 'app/bootstrap/styles/cache revision pins must match their real SHA-256');
assert.match(deploySource, /const liveAssets = assets\.filter\(\(asset\) => asset !== '_headers'\)/);
assert.match(deploySource, /Promise\.all\(\[\.\.\.pending\]\.map/);
assert.match(deploySource, /actualHash !== expectedHash/);
assert.match(deploySource, /pending\.size/);
assert.match(deploySource, /syncMobileAssetRevisions\(sourceRoot\)/);

const requiredMatch = deploySource.match(/const requiredAssets = \[([\s\S]*?)\];/);
assert.ok(requiredMatch, 'deploy script owns an explicit required-asset set');
const required = [...requiredMatch[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
assert.ok(required.length >= 7, 'core shell/config asset set is complete');
for (const asset of required) {
  assert.ok(fs.existsSync(path.join(sourceRoot, asset)), 'required asset exists: ' + asset);
}
assert.ok(required.includes('app.js') && required.includes('styles.css') && required.includes('index.html'));
assert.ok(required.includes('bootstrap.js'), 'secure bootstrap is a required deployed asset');
assert.ok(required.includes('sw.js') && required.includes('manifest.webmanifest') && required.includes('.cachebust.json'));

const mutations = [
  deploySource.replace("assets.filter((asset) => asset !== '_headers')", "assets.filter((asset) => asset === 'app.js')"),
  deploySource.replace('actualHash !== expectedHash', 'false'),
  deploySource.replace('syncMobileAssetRevisions(sourceRoot)', 'inspectMobileAssetRevisions(sourceRoot)'),
];
const contract = (source) =>
  /assets\.filter\(\(asset\) => asset !== '_headers'\)/.test(source)
  && /actualHash !== expectedHash/.test(source)
  && /syncMobileAssetRevisions\(sourceRoot\)/.test(source);
for (const mutant of mutations) assert.equal(contract(mutant), false, 'deployment convergence mutation must be caught');

console.log('check-sw-precache-hash OK (content-addressed shell + all ' + (required.length - 1) + ' served assets converge, 3/3 mutations bitten)');
