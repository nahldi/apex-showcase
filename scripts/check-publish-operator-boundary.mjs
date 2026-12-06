import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

const installSource = read('scripts/install-shortcut.mjs');
assert.match(
  installSource,
  /Missing \$\{p\.cfg\.channel\} executable:[\s\S]{0,500}npm run publish:prod/,
  'missing prod shortcut recovery must name the transactional publisher',
);
assert.doesNotMatch(
  installSource,
  /Run npm run package:\$\{p\.cfg\.channel === 'prod'/,
  'shortcut recovery must not route prod through package:prod',
);

const lowImpactUrl = new URL('./run-low-impact.mjs', import.meta.url);
const { resolveLowImpactCommand } = await import(`${lowImpactUrl.href}?guard=${Date.now()}`);
for (const level of ['minor', 'major']) {
  const resolved = resolveLowImpactCommand(
    ['npm', 'run', 'internal:publish-prod', `--${level}`],
    { lifecycleEvent: 'publish:prod', execPath: process.execPath, scriptsDir: path.join(root, 'scripts') },
  );
  assert.equal(resolved.executable, process.execPath, `${level} publish must bypass nested npm`);
  assert.equal(path.basename(resolved.args[0]), 'publish-update.mjs', `${level} publish must call publisher directly`);
  assert.deepEqual(resolved.args.slice(1), [`--${level}`], `${level} flag must reach publisher argv`);
}
assert.throws(
  () => resolveLowImpactCommand(
    ['npm', 'run', 'internal:package-dev'],
    { lifecycleEvent: 'package:prod', execPath: process.execPath, scriptsDir: path.join(root, 'scripts') },
  ),
  /package:prod.*disabled[\s\S]*publish:prod/i,
  'the misleading package:prod alias must fail with the safe command',
);

const roadmap = read('ROADMAP.md');
assert.doesNotMatch(roadmap, /Published baseline:/, 'live roadmap must not hand-maintain a published baseline');
assert.doesNotMatch(roadmap, /Current release candidate is v\d+\.\d+\.\d+/, 'live roadmap must not hand-maintain a release candidate');

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-publish-ledger-'));
try {
  fs.writeFileSync(path.join(fixtureRoot, 'ROADMAP-DONE.md'), [
    '# ROADMAP-DONE',
    '',
    '## v9.9.9 (2026-08-13) - fixture release',
    '- Status: verified, pending publish. This entry does not claim publication.',
    '- Fixture change note.',
    '',
  ].join('\n'));
  const receiptsPath = path.join(fixtureRoot, 'receipts.json');
  const digest = (char) => char.repeat(64);
  const completeReceipts = {
    transactionId: 'prod-9.9.9-fixture-transaction',
    sourceCommit: 'a'.repeat(40),
    pointerDigest: digest('b'),
    guardReceipt: 'ship-score:1.00:4a6f2c19d8e3b507',
    verificationReceipt: {
      receiptId: 'ship-score-fixture',
      receiptDigest: digest('c'),
      inputDigest: digest('d'),
      cacheHit: false,
    },
    buildReceipt: {
      receiptId: 'build-fixture',
      receiptDigest: digest('e'),
      inputDigest: digest('f'),
      outputDigest: digest('1'),
      cacheHit: true,
      packageExecutionCount: 1,
      artifactDigest: digest('2'),
    },
    smokeReceipt: 'packaged-boot-smoke:passed',
    smokeArtifactReceipt: {
      status: 'passed',
      artifactDigest: digest('2'),
      detail: 'packaged-boot-smoke:passed',
    },
    crashContinuityReceipt: {
      receiptDigest: digest('3'),
    },
  };
  fs.writeFileSync(receiptsPath, JSON.stringify(completeReceipts, null, 2));

  execFileSync(process.execPath, [
    path.join(root, 'scripts', 'publish-update.mjs'),
    '--ledger-test-root', fixtureRoot,
    '--ledger-test-version', '9.9.9',
    '--ledger-test-notes', 'Fixture release notes with meaningful details',
    '--ledger-test-receipts', receiptsPath,
  ], { cwd: root, stdio: 'pipe', windowsHide: true });

  const ledgerPath = path.join(fixtureRoot, 'ROADMAP-DONE.md');
  const ledger = fs.readFileSync(ledgerPath, 'utf8');
  assert.match(ledger, /Status: PUBLISHED\. Publication receipts are recorded below\./);
  assert.match(ledger, /Release transaction: id `prod-9\.9\.9-fixture-transaction`; source commit `a{40}`; pointer digest `b{64}`\./);
  assert.match(ledger, /Verification receipt: guard `ship-score:1\.00:4a6f2c19d8e3b507`; id `ship-score-fixture`; digest `c{64}`; input `d{64}`; cache hit `no`\./);
  assert.match(ledger, /Build receipt: id `build-fixture`; digest `e{64}`; input `f{64}`; output `1{64}`; cache hit `yes`; package executions `1`\./);
  assert.match(ledger, /Smoke receipt: `packaged-boot-smoke:passed`; status `passed`; artifact digest `2{64}`; continuity digest `3{64}`\./);
  assert.doesNotMatch(ledger, /Verified before publication; see the release evidence below/);

  execFileSync(process.execPath, [
    path.join(root, 'scripts', 'publish-update.mjs'),
    '--ledger-test-root', fixtureRoot,
    '--ledger-test-version', '9.9.9',
    '--ledger-test-notes', 'Fixture release notes with meaningful details',
    '--ledger-test-receipts', receiptsPath,
  ], { cwd: root, stdio: 'pipe', windowsHide: true });
  assert.equal(fs.readFileSync(ledgerPath, 'utf8'), ledger, 'receipt projection must be byte-idempotent');

  const incompleteRoot = path.join(fixtureRoot, 'incomplete');
  fs.mkdirSync(incompleteRoot);
  fs.writeFileSync(path.join(incompleteRoot, 'ROADMAP-DONE.md'), [
    '# ROADMAP-DONE',
    '',
    '## v9.9.8 (2026-08-13) - incomplete fixture release',
    '- Status: verified, pending publish. This entry does not claim publication.',
    '- Fixture change note.',
    '',
  ].join('\n'));
  const incompleteReceiptsPath = path.join(incompleteRoot, 'receipts.json');
  fs.writeFileSync(incompleteReceiptsPath, JSON.stringify({ ...completeReceipts, guardReceipt: null }, null, 2));
  execFileSync(process.execPath, [
    path.join(root, 'scripts', 'publish-update.mjs'),
    '--ledger-test-root', incompleteRoot,
    '--ledger-test-version', '9.9.8',
    '--ledger-test-notes', 'Incomplete fixture release with meaningful details',
    '--ledger-test-receipts', incompleteReceiptsPath,
  ], { cwd: root, stdio: 'pipe', windowsHide: true });
  const incompleteLedger = fs.readFileSync(path.join(incompleteRoot, 'ROADMAP-DONE.md'), 'utf8');
  assert.match(incompleteLedger, /Detailed publication receipts were incomplete at ledger closeout/);
  assert.doesNotMatch(incompleteLedger, /Status: PUBLISHED\. Publication receipts are recorded below\./);
  assert.match(incompleteLedger, /Verification receipt: guard `unavailable`/);
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}

const doneLedger = read('ROADMAP-DONE.md');
assert.doesNotMatch(
  doneLedger,
  /Status: PUBLISHED\. Verified before publication; see the release evidence below/,
  'historical ledger must not claim unrecorded verifier evidence',
);

console.log('publish operator boundary PASS');
