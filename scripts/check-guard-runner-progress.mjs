import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'scripts', '_run-all-guards.mjs'), 'utf8');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function validate(value) {
  assert(value.includes('for (const [index, k] of orderedNames.entries())'), 'guard runner does not track exact progress position');
  const receipt = "console.log(`${r.code === 0 ? 'PASS' : 'FAIL'} ${k} (${index + 1}/${orderedNames.length})${r.timedOut ? ' (deadline exceeded)' : ''}`);";
  assert(value.includes(receipt), 'guard runner does not emit a bounded receipt after every settled guard');
  assert(value.indexOf(receipt) < value.indexOf('if (r.code !== 0)', value.indexOf(receipt)), 'guard receipt is not emitted before failure detail handling');
}

validate(source);
const mutant = source.replace("console.log(`${r.code === 0 ? 'PASS' : 'FAIL'} ${k} (${index + 1}/${orderedNames.length})${r.timedOut ? ' (deadline exceeded)' : ''}`);", 'void r;');
assert(mutant !== source, 'progress mutation anchor missing');
let rejected = false;
try { validate(mutant); } catch { rejected = true; }
assert(rejected, 'mutation tooth failed: silent all-guard runner escaped');

console.log('check-guard-runner-progress: PASS (per-guard receipt + exact position + 1 mutation tooth)');
