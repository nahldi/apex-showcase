#!/usr/bin/env node
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-guard-behavioral-honesty-'));
const failures = [];
let checks = 0;
let mutantsKilled = 0;

function read(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');
}

function check(condition, message) {
  checks += 1;
  if (!condition) failures.push(message);
}

async function bundleImport(relative, mutations = {}) {
  const mutationMap = new Map(Object.entries(mutations).map(([file, mutate]) => [path.join(root, file), mutate]));
  const hits = new Set();
  const result = await build({
    entryPoints: [path.join(root, relative)],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    write: false,
    logLevel: 'silent',
    external: ['electron'],
    plugins: mutationMap.size ? [{
      name: 'guard-behavioral-honesty-mutants',
      setup(api) {
        api.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, (args) => {
          const mutate = mutationMap.get(path.resolve(args.path));
          if (!mutate) return undefined;
          const source = fs.readFileSync(args.path, 'utf8');
          const changed = mutate(source);
          assert.notEqual(changed, source, `mutation did not alter ${path.relative(root, args.path)}`);
          hits.add(path.resolve(args.path));
          return { contents: changed, loader: args.path.endsWith('x') ? 'tsx' : 'ts' };
        });
      },
    }] : [],
  });
  assert.equal(hits.size, mutationMap.size, 'every requested mutation must run');
  const outfile = path.join(scratch, `module-${Date.now()}-${Math.random().toString(36).slice(2)}.mjs`);
  fs.writeFileSync(outfile, result.outputFiles[0].contents);
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}-${Math.random()}`);
}

function checkWranglerGuard() {
  const source = read('scripts/check-clean-deploy-wrangler.mjs');
  check(!/link fixture skipped/.test(source), 'Wrangler guard still skips the required reparse fixture');
  check(/linkedFixture[\s\S]{0,300}(?:assert|throw)/.test(source), 'Wrangler guard does not fail when the reparse fixture cannot be created');
  const runBody = source.slice(source.indexOf('function run('), source.indexOf('function makeDeployRoot'));
  check(/timeout:\s*\d/.test(runBody), 'Wrangler guard child invocation has no timeout');
  check(/finally\s*\{[\s\S]{0,300}?rmSync\(temp/.test(source), 'Wrangler guard does not clean its root in finally');
}

function appDoctorContext(userDataDir) {
  return {
    userDataDir,
    tail: 50,
    channel: 'dev',
    platform: 'win32',
    appStartedAt: Date.now() - 30_000,
    readChildRegistry: () => [],
    appMetrics: () => [],
    connectorList: () => [],
    readSubagentJobs: () => [],
    windowsLiveChildStartTimes: () => new Map(),
    processMemory: () => ({}),
    lanes: ['logs'],
    logTail: 50,
  };
}

async function appDoctorSeverity(module, directory) {
  fs.mkdirSync(directory, { recursive: true });
  const boot = Date.now() - 30_000;
  fs.writeFileSync(path.join(directory, 'lifecycle.log'), `[${new Date(boot).toISOString()}] === boot pid=1\n`);
  fs.writeFileSync(path.join(directory, 'crash.log'), `[${new Date(boot + 1_000).toISOString()}] crash after boot\n`);
  const parsed = JSON.parse(await module.runAppDoctorTool('app_doctor', { lanes: ['logs'], tail: 50 }, { ...appDoctorContext(directory), appStartedAt: boot }));
  return parsed.lanes?.find((lane) => lane.lane === 'logs')?.findings?.find((finding) => finding.id === 'logs.crash-since-boot')?.severity;
}

async function checkAppDoctorGuard() {
  const real = await bundleImport('electron/tools/appDoctor.ts');
  check(await appDoctorSeverity(real, path.join(scratch, 'doctor-real')) === 'error', 'real AppDoctor does not classify a post-boot crash as error');

  const mutant = await bundleImport('electron/tools/appDoctor.ts', {
    'electron/tools/appDoctor.ts': (source) => source.replace("'logs.crash-since-boot', 'error'", "'logs.crash-since-boot', 'info'"),
  });
  const caught = await appDoctorSeverity(mutant, path.join(scratch, 'doctor-mutant')) !== 'error';
  check(caught, 'AppDoctor severity production mutant escaped');
  if (caught) mutantsKilled += 1;

  const guard = read('scripts/check-app-doctor-honesty.mjs');
  check(!/\.apex-artifacts['"],\s*['"]doctor-tmp/.test(guard), 'AppDoctor guard still writes bundles under the repository');
  check(/mkdtempSync\(.*tmpdir\(\)/s.test(guard), 'AppDoctor guard lacks one OS-temporary fixture root');
  check(/finally\s*\{[\s\S]{0,500}?rmSync\([^\n]*recursive:\s*true/.test(guard), 'AppDoctor guard lacks top-level finally cleanup');
  check(!/mutations=0/.test(guard), 'AppDoctor guard still advertises zero mutation teeth');
  check(/mutations(?:Killed|Caught|Run|Count)[\s\S]{0,200}>(?:=)?\s*1|mutations=[1-9]/i.test(guard), 'AppDoctor guard does not require a nonzero killed-mutation count');
}

function checkRetentionDisposers() {
  const source = read('scripts/check-codex-home-retention.mjs');
  check(!/const client\s*=\s*\(await bundleImport\([^\n]+\)\)\.module/.test(source), 'Codex retention guard discards the client bundle disposer');
  check((source.match(/\.dispose\(\)/g) || []).length >= 2, 'Codex retention guard does not dispose both bundle handles');
  check(/finally\s*\{[\s\S]{0,700}?dispose\(\)[\s\S]{0,700}?dispose\(\)/.test(source), 'Codex retention bundle disposers are not owned by top-level finally');
}

async function checkPluginSandboxBehavior() {
  const client = await bundleImport('electron/pluginSandboxClient.ts');
  const workers = [];
  const fork = () => {
    const events = new EventEmitter();
    const state = { killed: 0, messages: [] };
    const worker = {
      postMessage(message) {
        state.messages.push(message);
        queueMicrotask(() => {
          events.emit('message', { t: 'plugin_result', id: 'wrong-id', ok: true });
          events.emit('message', { t: 'plugin_result', id: message.id, ok: true, result: { isolated: true } });
        });
      },
      on: (event, callback) => events.on(event, callback),
      once: (event, callback) => events.once(event, callback),
      kill() { state.killed += 1; return true; },
      state,
    };
    workers.push(worker);
    return worker;
  };
  client.configurePluginSandboxWorker(fork, 'worker.mjs');
  const result = await client.runPluginSandboxed({ name: 'hostile', entry: 'index.js', source: 'return 1', input: {}, manifest: {}, maxLogs: 5, maxResultBytes: 1024 }, 100);
  check(result.ok === true && result.result?.isolated === true, 'real plugin client did not correlate the valid result');
  check(workers[0]?.state.killed === 1, 'real plugin client did not reap the worker after settlement');

  const guard = read('scripts/check-plugin-sandbox.mjs');
  check(/runPluginSandboxed\s*\(/.test(guard), 'plugin sandbox guard never executes the real client');
  check(/(?:require\s*\(|process\.|child_process|node:fs)/.test(guard), 'plugin sandbox guard lacks a hostile Node-global fixture');
  check(/traversal|\.\.\//i.test(guard), 'plugin sandbox guard lacks a traversal fixture');
  check(/disabled/i.test(guard), 'plugin sandbox guard lacks a disabled-plugin fixture');
  check(/mutation|mutant/i.test(guard), 'plugin sandbox guard has no mutation tooth');
}

async function checkSafeHoverBehavior() {
  const real = await bundleImport('src/lib/useSafeHover.ts');
  const panel = { left: 200, top: 100, right: 320, bottom: 260 };
  check(real.isPointerHeadingToRect({ x: 150, y: 150 }, { x: 190, y: 170 }, panel) === true, 'real safe-hover rejects a path into the panel');
  check(real.isPointerHeadingToRect({ x: 150, y: 150 }, { x: 120, y: 90 }, panel) === false, 'real safe-hover accepts a path away from the panel');

  const mutant = await bundleImport('src/lib/useSafeHover.ts', {
    'src/lib/useSafeHover.ts': (source) => source.replace('return pointInTriangle(cur, prev, a, b);', 'return false;'),
  });
  const caught = mutant.isPointerHeadingToRect({ x: 150, y: 150 }, { x: 190, y: 170 }, panel) !== true;
  check(caught, 'safe-hover production mutant escaped');
  if (caught) mutantsKilled += 1;

  const guard = read('scripts/check-safe-hover.mjs');
  check(!/function pointInTriangle\(p, a, b, c\)/.test(guard), 'safe-hover guard still tests copied geometry');
  check(/(?:bundleImport|esbuild|useSafeHover\.ts)/.test(guard) && /mutant|mutation/.test(guard), 'safe-hover guard does not import and mutate the production seam');
}

function checkSpendAndPerActionGuards() {
  const spend = read('scripts/check-connector-spend-grant.mjs');
  const toothStart = spend.indexOf("tooth('operator prose leaks");
  const tooth = toothStart >= 0 ? spend.slice(toothStart, toothStart + 2_000) : '';
  check(toothStart >= 0, 'connector spend guard lacks the prose-leak tooth');
  check(!/\$\{built\.system\}\\n\$\{built\.user\}\\n\$\{req\.userIntentSummary\}/.test(tooth), 'connector spend tooth appends the secret after production returns');
  check(/buildVerifierPrompt\(req\)/.test(tooth) && /(?:payload|argsSummary|whatItDoes)[\s\S]{0,400}__leak/.test(tooth), 'connector spend tooth does not mutate the returned production prompt');

  const perAction = read('scripts/check-per-action-risk-class.mjs');
  check(/finally\s*\{[\s\S]{0,400}?rmSync\(entry/.test(perAction), 'per-action risk mutant entry is not cleaned in finally');
  check(!/join\(root, 'electron', `__actionApproval/.test(perAction) || /mkdtempSync\(join\(tmpdir\(\)/.test(perAction), 'per-action risk mutant still relies on a repository-local TypeScript entry');
}

async function checkCausalScorerMutation() {
  const receipts = [
    { id: 'parent', type: 'tool', producer: 'agent', createdAtCdt: '2026-08-13T09:00:00 CDT' },
    { id: 'child', type: 'effect', producer: 'gateway', declaredParentId: 'parent', createdAtCdt: '2026-08-13T09:00:01 CDT' },
  ];
  const real = await bundleImport('electron/assuranceProjections.ts');
  check(real.scoreEvidenceMap(receipts).passed === true, 'real causal scorer rejects a valid explicit edge');
  const mutant = await bundleImport('electron/assuranceProjections.ts', {
    'electron/assuranceProjections.ts': (source) => source.replace('parentId: resolvable ? declared : null,', "parentId: 'invented-parent',"),
  });
  const caught = mutant.scoreEvidenceMap(receipts).passed === false;
  check(caught, 'production causal-projection mutant escaped the production scorer');
  if (caught) mutantsKilled += 1;

  const guard = read('scripts/check-causal-evidence-map.mjs');
  const mutation = guard.slice(guard.indexOf('// --- mutation teeth'));
  check(/scoreEvidenceMap\s*\(/.test(mutation), 'causal-evidence mutation tooth never calls the production scorer');
  check(!/const detector = fake\.filter/.test(mutation), 'causal-evidence mutation tooth still uses a local copied detector');
}

function checkMobileAndArtifactInventory() {
  const mobile = read('scripts/check-mobile-deploy-helper.mjs');
  check(/mkdtempSync\(.*tmpdir\(\)/s.test(mobile), 'mobile deploy guard does not create a self-contained temporary deploy fixture');
  check(!/resolve\(root, '\.\.', '[a-z-]+'\)/.test(mobile), 'mobile deploy guard still requires a machine-specific sibling checkout');
  check(/finally\s*\{[\s\S]{0,500}?rmSync\([^\n]*recursive:\s*true/.test(mobile), 'mobile deploy fixture lacks finally cleanup');

  const audit = read('scripts/check-release-audit.mjs');
  check(/readdirSync\([^\n]*scripts/i.test(audit), 'release audit does not inventory guard files');
  check(/artifactProducer|artifact-producing|fixtureProducer/i.test(audit), 'release audit lacks an artifact-producer classifier');
  check(/finally[\s\S]{0,300}cleanup|cleanup[\s\S]{0,300}finally/i.test(audit), 'release audit does not require producer cleanup in finally');
  check(!/check-action-approval\.mjs[\s\S]{0,200}check-export-user-asks\.mjs[\s\S]{0,200}check-mobile-optic-runtime\.mjs/.test(audit), 'release audit still uses only three hard-coded cleanup guards');
}

try {
  checkWranglerGuard();
  await checkAppDoctorGuard();
  checkRetentionDisposers();
  await checkPluginSandboxBehavior();
  await checkSafeHoverBehavior();
  checkSpendAndPerActionGuards();
  await checkCausalScorerMutation();
  checkMobileAndArtifactInventory();
} catch (error) {
  failures.push(`oracle crashed: ${error?.stack || error}`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`check-guard-behavioral-honesty: RED ${failures.length}/${checks} checks failed; ${mutantsKilled} mutants killed`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`check-guard-behavioral-honesty: PASS ${checks}/${checks}; ${mutantsKilled} mutants killed`);
