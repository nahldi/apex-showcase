#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const exists = (relative) => fs.existsSync(path.join(root, relative));
const mutationFixture = process.argv.find((arg) => arg.startsWith('--fixture='))?.slice('--fixture='.length) || '';
const failures = [];
const check = (id, condition, detail) => {
  if (!condition) failures.push(`${id}: ${detail}`);
};

const pkg = JSON.parse(read('package.json'));
if (mutationFixture === 'prod-default') {
  pkg.scripts.package = 'npm run internal:package-prod';
}
const packageScript = read('scripts/package.mjs');
const publisher = read('scripts/publish-update.mjs');
const releaseTransaction = read('scripts/lib/release-transaction.mjs');
const devScript = read('scripts/dev.mjs');
const linux = read('scripts/package-linux.mjs');
const guardRunner = read('scripts/_run-all-guards.mjs');
const deployMobile = read('scripts/deploy-mobile-portal.mjs');
const fableDiagnostic = read('scripts/diag-fable.mjs');
const docs = ['CLAUDE.md', 'AGENTS.md', 'CODEX.md'].map(read).join('\n');
const guardFiles = fs.readdirSync(path.join(root, 'scripts'))
  .filter((name) => /^check-.+\.mjs$/.test(name));
const artifactProducers = guardFiles.map((name) => ({ name, source: read(`scripts/${name}`) }))
  .filter(({ source }) => /import\s*\{[^}]*mkdtempSync[^}]*\}\s*from ['"]node:fs['"]/.test(source));
                                                                         
                                                                       
const artifactProducerCleanupFailures = artifactProducers
  .filter(({ source }) => !/(?:finally\s*\{|\.finally\s*\(\s*\(\)\s*=>\s*\{)[\s\S]{0,1600}?(?:rmSync|cleanup|dispose)\s*\(/.test(source)
    && !/process\.on\(['"]exit['"][\s\S]{0,300}?rmSync\s*\(/.test(source))
  .map(({ name }) => name);

check('B01', /internal:package-dev/.test(pkg.scripts.package || ''), 'npm run package must route to DEV packaging');
check('B01', /internal:package-dev/.test(pkg.scripts['package:prod'] || ''), 'package:prod must not target production output');
check('B01', !/internal:package-prod/.test(JSON.stringify(pkg.scripts)), 'no normal package command may expose production packaging');
check('B01', /fallback\s*=\s*['"]dev['"]/.test(read('scripts/channel-config.mjs')), 'channel normalization must default to dev');
check('B01', /publish transaction/i.test(packageScript) && /Refusing production packaging/.test(packageScript), 'package.mjs must fail closed on unauthorised prod packaging');

check('B03', /APEX_DIAG_TOKEN_FILE/.test(fableDiagnostic)
  && /path\.isAbsolute\(explicitTokenFile\)/.test(fableDiagnostic)
  && !/copyFileSync\([^\n]*(?:Local State|tokens\.bin|liveUserData)/.test(fableDiagnostic),
'Fable diagnostics must require an explicit isolated credential file and never copy live credentials');
check('B04', /APEX_DIAG_USER_DATA/.test(read('scripts/diag-cookies.mjs')), 'cookie diagnostics must require isolated userData');
check('B05', exists('scripts/lib/isolated-app-data.mjs'), 'embedding verifiers need a shared isolated userData helper');
check('B06', !exists('scripts/_commit.mjs') && !('_commit' in pkg.scripts), 'unsafe _commit helper must be removed');
check('B07', !exists('scripts/ship-staged.mjs') && !('ship-staged' in pkg.scripts), 'ship-staged gate bypass must be removed');
check('B08', /promoteReleaseTransaction/.test(publisher) && /atomicWriteJsonSync/.test(releaseTransaction) && /transaction/i.test(publisher), 'publisher needs atomic manifest and transaction directory publication');
check('B09', /smoke-packaged-runtime/.test(publisher) && /mandatory/i.test(publisher), 'publisher must run a mandatory packaged boot smoke');
check('B10', !/\.cab-package['"`),\\/]+channel\.json/.test(packageScript) && /channel-manifest/.test(packageScript), 'channel manifest must be per-build');
check('B11', /git[\s\S]{0,120}rev-parse[\s\S]{0,40}HEAD/.test(packageScript), 'provenance must use git rev-parse HEAD');
check('B12', /resolveDevArtifact/.test(read('scripts/smoke-packaged-runtime.mjs')), 'runtime smoke must resolve the immutable active DEV artifact');
check('B13', /sha256|digest/i.test(linux) && /APPIMAGETOOL_SHA256/.test(linux) && /@sha256:/.test(linux), 'Linux inputs must pin tool digest and container image digest');
check('B14', /MAX_OUTPUT_BYTES/.test(guardRunner) && /SETTLE_TIMEOUT_MS/.test(guardRunner), 'guard runner needs bounded output and a settle deadline');
check('B15', /mutation/i.test(read('scripts/check-guard-health.mjs')) && /check-release-audit/.test(read('scripts/check-guard-health.mjs')), 'guard health must mutation-prove release guards');
check('B16', exists('scripts/lib/owned-process.mjs'), 'test teardown must use a PID-owned process helper');
check('B17', !/process\.exit\(0\)[^]*catch/.test(read('scripts/doctor.mjs')), 'diagnostic failures must exit nonzero');
check('B18', /AbortSignal\.timeout|withDeadline/.test(read('scripts/_cdp-verify.mjs')), 'CDP verifier needs bounded network waits');
check('B19', artifactProducerCleanupFailures.length === 0,
  `artifact-producing checks need finally cleanup: ${artifactProducerCleanupFailures.join(', ')}`);
check('B20', /mutation/i.test(read('scripts/check-account-switcher-dualprov.mjs')) && /mutation/i.test(read('scripts/verify-asar.cjs')), 'stale/no-op assertions need behavior mutations');
check('B21', /ownerStart|startedAt|processStart/i.test(read('scripts/dev-package-artifact.mjs')), 'package lock recovery must validate PID start identity');
check('B22', /package-lock\.json/.test(packageScript) && /dependency closure/i.test(packageScript), 'package filtering must use exact lockfile dependency closure');
check('B23', /pipeline|createGzip|tar.*spawn/i.test(linux), 'Linux archives must stream instead of buffering whole artifacts');
check('B24', /deterministic/i.test(read('scripts/verify-video-frames-data.mjs')) && !/testclip\.b64/.test(read('scripts/verify-video-frames-data.mjs')), 'video verifier needs a deterministic generated fixture');
check('B25', /atomic|rollback/i.test(read('scripts/install-shortcut.mjs')) && /\.tmp/.test(read('scripts/install-shortcut.mjs')), 'shortcut replacement must be atomic with rollback');
check('B26', /for \(const asset of assets\)/.test(deployMobile.slice(deployMobile.indexOf('const expected'), deployMobile.length)), 'live deploy must verify every mobile asset');
check('B27', !/allow-prod-kill/.test(devScript) && !/channel\.channel\s*===\s*['"]prod['"]/.test(devScript), 'dev tooling must have no prod kill path');

check('D01', !/3384b0b/.test(docs), 'managed current headers must not claim the stale source commit');
check('D02', !/CURRENT STATE \(2026-07-16\)/.test(docs), 'injected docs must not present the closed v5.1.4 queue as current');
check('D03', !/worker partials.*unreadable/i.test(read('ROADMAP.md')), 'resolved worker-partial access item must be closed');
check('D04', !/npm run package\s+#/i.test(docs + read('RULES.md')), 'authority docs must prescribe package:dev for verification');
check('D05', !/No modal Settings/.test(read('RULES.md')), 'centered modal Settings is authoritative');
check('D07', /sole design authority/i.test(read('DESIGN.md')) && /reference only/i.test(read('brand/CLAUDE-DESIGN.md')), 'DESIGN.md must be the sole authority');
check('D08', /Status:\s*Accepted/i.test(read('docs/adr/0017-typed-memory-organization.md')) && /Status:\s*Accepted/i.test(read('docs/adr/0018-recall-after-compaction.md')), 'shipped ADRs must be accepted');
check('D09', /fail.*drift/i.test(read('scripts/check-map-fresh.mjs')), 'map guard must fail meaningful drift');
check('D10', !exists('.codex-brand.md') && !exists('.codex-browser.md'), 'dormant contradictory prompts must be removed');
check('D11', /multi-provider|provider-neutral/i.test(pkg.description), 'package description must be provider-neutral');
check('D12', /orange M/i.test(read('brand/BRAND.md')), 'brand docs must preserve the operator-held orange M');
check('ADR0026', exists('docs/adr/0026-production-release-isolation-and-atomic-publication.md'), 'release architecture decision must exist');

if (failures.length) {
  console.error(`release-audit oracle: RED (${failures.length} invariant${failures.length === 1 ? '' : 's'})`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('release-audit oracle: GREEN');
