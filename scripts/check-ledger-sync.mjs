                                                                              
                                                                                
                                                                                 
                                                                              
                                                                      
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FLOOR = [4, 8, 8];                                                                       
const FLOOR_TEXT = FLOOR.join('.');
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const fail = (message) => {
  console.error('check:ledger-sync FAIL: ' + message);
  process.exit(1);
};

const parts = (version) => String(version).split('.').map((part) => Number.parseInt(part, 10));
const cmp = (left, right) => {
  const a = Array.isArray(left) ? left : parts(left);
  const b = Array.isArray(right) ? right : parts(right);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
};

const shipped = new Set();
const pkgPath = path.join(root, 'package.json');
let pkg;
try {
  pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
} catch (error) {
  fail(`cannot read package.json (${error?.message || error})`);
}
if (!VERSION_RE.test(String(pkg.version || ''))) {
  fail(`package.json version "${pkg.version || ''}" is not X.Y.Z`);
}
shipped.add(pkg.version);

let subjects;
try {
  subjects = execSync('git log --pretty=%s', { cwd: root, encoding: 'utf8' });
} catch (error) {
  fail(`cannot read git release history (${error?.message || error})`);
}
for (const match of subjects.matchAll(/^release: v(\d+\.\d+\.\d+)\b/gm)) shipped.add(match[1]);

const prodManifestPath = path.join(root, 'release', 'prod', 'latest-prod.json');
if (fs.existsSync(prodManifestPath)) {
  try {
    const manifest = JSON.parse(fs.readFileSync(prodManifestPath, 'utf8'));
    if (VERSION_RE.test(String(manifest.version || ''))) shipped.add(manifest.version);
  } catch (error) {
    fail(`cannot parse existing release/prod/latest-prod.json (${error?.message || error})`);
  }
}

const ledgerPath = path.join(root, 'ROADMAP-DONE.md');
if (!fs.existsSync(ledgerPath)) fail('ROADMAP-DONE.md is missing');
const ledger = fs.readFileSync(ledgerPath, 'utf8').replace(/\r\n/g, '\n');
const recorded = new Set();
for (const heading of ledger.match(/^## .*$/gm) || []) {
  for (const match of heading.matchAll(/\bv(\d+\.\d+\.\d+)\b/g)) recorded.add(match[1]);
}

const inScope = [...shipped]
  .filter((version) => cmp(version, FLOOR) >= 0)
  .sort(cmp);
const missing = inScope.filter((version) => !recorded.has(version));
if (missing.length) {
  fail(`released version(s) missing a '## vX.Y.Z' heading in ROADMAP-DONE.md: ${missing.join(', ')} — run the publish ledger hook or backfill.`);
}

const publishSource = fs.readFileSync(path.join(root, 'scripts', 'publish-update.mjs'), 'utf8');
const packageCall = publishSource.indexOf("execSync('npm run internal:publish-package'");
const pointerPromotion = /\bpromoteReleaseTransaction\s*\(\s*releaseRoot\s*,/.exec(publishSource);
const declaration = /function\s+recordInLedger\s*\(/.exec(publishSource);
const invocation = /ledgerWrote\s*=\s*recordInLedger\s*\(\s*version\s*,\s*notes\s*,\s*root\s*,\s*publicationReceipts\s*\)/.exec(publishSource);
if (!declaration) {
  fail('publish-update.mjs lost the recordInLedger() declaration');
}
if (packageCall < 0) {
  fail('publish-update.mjs lost the mandatory production package command');
}
if (!pointerPromotion) {
  fail('publish-update.mjs lost atomic release pointer promotion');
}
if (!invocation) {
  fail('publish-update.mjs lost the receipt-aware recordInLedger() invocation');
}
if (!(packageCall < pointerPromotion.index && pointerPromotion.index < invocation.index)) {
  fail('publish-update.mjs must record the ledger after package and pointer publication success');
}

console.log(`check:ledger-sync OK — ${inScope.length} shipped versions ≥ v${FLOOR_TEXT} all recorded in ROADMAP-DONE.md`);
