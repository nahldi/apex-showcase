#!/usr/bin/env node

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { bundleImport } from './check-context-conservation.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1))), '..');
const normalized = (rel) => readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const results = [];
const mustMatch = (source, pattern, message) => {
  if (!pattern.test(source)) throw new Error(message);
};
const mustNotMatch = (source, pattern, message) => {
  if (pattern.test(source)) throw new Error(message);
};

async function check(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({ name, ok: false, message });
    console.error(`FAIL ${name}: ${message}`);
  }
}

const moduleRel = 'electron/browserExtensionRuntime.ts';
let runtime = null;
let dispose = null;

await check('E1 extension runtime contract loads', async () => {
  assert.equal(existsSync(path.join(root, moduleRel)), true, `missing ${moduleRel}`);
  const loaded = await bundleImport(moduleRel);
  runtime = loaded.module;
  dispose = loaded.dispose;
  assert.equal(runtime.EXTENSION_RUNTIME_SCHEMA_VERSION, 'extension_runtime_v1');
  assert.deepEqual(runtime.EXTENSION_RUNTIME_STATES, [
    'downloaded', 'verified', 'staged', 'starting', 'ready', 'partial', 'unsupported', 'failed',
  ]);
  assert.equal(typeof runtime.assessExtensionManifestCapabilities, 'function');
  assert.equal(typeof runtime.canonicalExtensionInstallKey, 'function');
  assert.equal(typeof runtime.loadExtensionWithReadiness, 'function');
  assert.equal(typeof runtime.extensionRuntimeState, 'function');
});

if (runtime) {
  await check('E2 manifest capabilities make unsupported APIs explicit', () => {
    const supported = runtime.assessExtensionManifestCapabilities({
      manifest_version: 3,
      name: 'Supported fixture',
      version: '1.2.3',
      permissions: ['storage', 'tabs', 'scripting'],
      host_permissions: ['https://example.test/*'],
      background: { service_worker: 'background.js' },
    });
    assert.equal(supported.compatibility, 'supported');
    assert.deepEqual(supported.unsupportedApis, []);
    assert.deepEqual(supported.requestedApis, ['chrome.scripting', 'chrome.storage', 'chrome.tabs']);

    for (const [permission, expected] of [
      ['proxy', 'chrome.proxy'],
      ['vpnProvider', 'chrome.vpnProvider'],
      ['nativeMessaging', 'chrome.nativeMessaging'],
    ]) {
      const assessed = runtime.assessExtensionManifestCapabilities({
        manifest_version: 3,
        name: permission,
        version: '1',
        permissions: [permission],
      });
      assert.equal(assessed.compatibility, 'unsupported');
      assert.ok(assessed.unsupportedApis.includes(expected));
    }

    const identity = runtime.assessExtensionManifestCapabilities({
      manifest_version: 3,
      name: 'Identity fixture',
      version: '1',
      permissions: ['identity'],
    });
    assert.equal(identity.compatibility, 'partial');
    assert.ok(identity.reasons.some((reason) => /identity/i.test(reason)));

    const optionalProxy = runtime.assessExtensionManifestCapabilities({
      manifest_version: 3,
      name: 'Optional proxy fixture',
      version: '1',
      optional_permissions: ['proxy'],
    });
    assert.equal(optionalProxy.compatibility, 'unsupported');
    assert.ok(optionalProxy.requestedApis.includes('chrome.proxy'));
    assert.ok(optionalProxy.unsupportedApis.includes('chrome.proxy'));

    const unknown = runtime.assessExtensionManifestCapabilities({
      manifest_version: 3,
      name: 'Future fixture',
      version: '1',
      permissions: ['futureMagicApi'],
    });
    assert.equal(unknown.compatibility, 'partial');
    assert.ok(unknown.unknownApis.includes('chrome.futureMagicApi'));
  });

  await check('E3 canonical package identity is stable and collision-resistant', () => {
    const input = {
      extensionId: 'abcdefghijklmnopabcdefghijklmnop',
      version: '1.2.3',
      payloadDigest: 'a'.repeat(64),
    };
    const first = runtime.canonicalExtensionInstallKey(input);
    const second = runtime.canonicalExtensionInstallKey({ ...input });
    const changed = runtime.canonicalExtensionInstallKey({ ...input, payloadDigest: 'b'.repeat(64) });
    assert.equal(first, second);
    assert.notEqual(first, changed);
    assert.match(first, /^[a-p]{32}--1\.2\.3--[a-f0-9]{16,64}$/);
    assert.doesNotMatch(first, /[\\/:*?"<>|]/);
    assert.throws(() => runtime.canonicalExtensionInstallKey({ ...input, version: '../escape' }));
    assert.throws(() => runtime.canonicalExtensionInstallKey({ ...input, payloadDigest: 'short' }));
  });

  await check('E4 readiness listener is armed before load and exact by extension id', async () => {
    class FakeSession extends EventEmitter {
      constructor() { super(); this.listenerWasArmed = false; }
      async loadExtension(dir, options) {
        this.listenerWasArmed = this.listenerCount('extension-ready') > 0;
        assert.equal(dir, 'C:/fixture/ext');
        assert.deepEqual(options, { allowFileAccess: false });
        const extension = { id: 'abcdefghijklmnopabcdefghijklmnop', name: 'Fixture', version: '1.0.0' };
        queueMicrotask(() => {
          this.emit('extension-ready', {}, { id: 'pppppppppppppppppppppppppppppppp', name: 'Other' });
          this.emit('extension-ready', {}, extension);
        });
        return extension;
      }
    }
    const session = new FakeSession();
    const loaded = await runtime.loadExtensionWithReadiness(session, 'C:/fixture/ext', { timeoutMs: 250 });
    assert.equal(session.listenerWasArmed, true);
    assert.equal(loaded.ready, true);
    assert.equal(loaded.extension.id, 'abcdefghijklmnopabcdefghijklmnop');
    assert.equal(session.listenerCount('extension-ready'), 0);
  });

  await check('E5 readiness timeout is bounded and never becomes ready', async () => {
    class SilentSession extends EventEmitter {
      async loadExtension() {
        return { id: 'abcdefghijklmnopabcdefghijklmnop', name: 'Silent', version: '1.0.0' };
      }
    }
    const session = new SilentSession();
    const started = Date.now();
    const loaded = await runtime.loadExtensionWithReadiness(session, 'C:/fixture/ext', { timeoutMs: 25 });
    assert.equal(loaded.ready, false);
    assert.equal(loaded.reason, 'extension_ready_timeout');
    assert.ok(Date.now() - started < 500);
    assert.equal(session.listenerCount('extension-ready'), 0);
  });

  await check('E6 public state is the intersection of capability and runtime proof', () => {
    const supported = { compatibility: 'supported', requestedApis: [], unsupportedApis: [], unknownApis: [], reasons: [] };
    const partial = { ...supported, compatibility: 'partial', reasons: ['identity is stubbed'] };
    const unsupported = { ...supported, compatibility: 'unsupported', unsupportedApis: ['chrome.proxy'], reasons: ['unsupported'] };
    assert.equal(runtime.extensionRuntimeState(supported, { ready: true }).state, 'ready');
    assert.equal(runtime.extensionRuntimeState(supported, { ready: false, reason: 'extension_ready_timeout' }).state, 'partial');
    assert.equal(runtime.extensionRuntimeState(partial, { ready: true }).state, 'partial');
    assert.equal(runtime.extensionRuntimeState(unsupported, { ready: true }).state, 'unsupported');
  });

  await check('E7 runtime mutations violate the guarded contract', async () => {
    const mutants = [
      {
        name: 'optional permissions ignored',
        mutate: (source) => source.replace(
          '...(Array.isArray(manifest.optional_permissions) ? manifest.optional_permissions : []),',
          '...[],',
        ),
        prove: async (module) => {
          const result = module.assessExtensionManifestCapabilities({ optional_permissions: ['proxy'] });
          assert.equal(result.compatibility, 'supported');
        },
      },
      {
        name: 'readiness listener removed',
        mutate: (source) => source.replace("  surface.on('extension-ready', onReady);", '  void onReady;'),
        prove: async (module) => {
          class ImmediateSession extends EventEmitter {
            async loadExtension() {
              const extension = { id: 'abcdefghijklmnopabcdefghijklmnop', name: 'Fixture', version: '1' };
              this.emit('extension-ready', {}, extension);
              return extension;
            }
          }
          const result = await module.loadExtensionWithReadiness(new ImmediateSession(), 'C:/fixture/ext', { timeoutMs: 10 });
          assert.equal(result.ready, false);
        },
      },
      {
        name: 'unsupported capability promoted',
        mutate: (source) => source.replace(
          "  if (assessment.compatibility === 'unsupported') {",
          '  if (false) {',
        ),
        prove: async (module) => {
          const assessment = module.assessExtensionManifestCapabilities({ permissions: ['proxy'] });
          assert.equal(module.extensionRuntimeState(assessment, { ready: true }).state, 'ready');
        },
      },
    ];
    for (const mutant of mutants) {
      const loaded = await bundleImport(moduleRel, { mutations: { [moduleRel]: mutant.mutate } });
      try {
        await mutant.prove(loaded.module);
      } finally {
        await loaded.dispose();
      }
    }
  });
}

const lifecycleRel = 'electron/browserExtensionLifecycle.ts';
let lifecycle = null;
let disposeLifecycle = null;

await check('E8 timed-out update restores the prior ready runtime', async () => {
  assert.equal(existsSync(path.join(root, lifecycleRel)), true, `missing ${lifecycleRel}`);
  const loaded = await bundleImport(lifecycleRel);
  lifecycle = loaded.module;
  disposeLifecycle = loaded.dispose;
  assert.equal(typeof lifecycle.activateExtensionCandidateWithRollback, 'function');

  const calls = [];
  let active = 'prior';
  const result = await lifecycle.activateExtensionCandidateWithRollback({
    candidateDir: 'C:/fixture/candidate',
    prior: { id: 'abcdefghijklmnopabcdefghijklmnop', dir: 'C:/fixture/prior' },
    remove: (id) => {
      calls.push(`remove:${id}`);
      if (active === id) active = null;
    },
    load: async (dir) => {
      calls.push(`load:${dir}`);
      if (dir.endsWith('/candidate')) {
        active = 'abcdefghijklmnopabcdefghijklmnop';
        return {
          extension: { id: 'abcdefghijklmnopabcdefghijklmnop', name: 'Candidate', version: '2' },
          ready: false,
          reason: 'extension_ready_timeout',
        };
      }
      active = 'abcdefghijklmnopabcdefghijklmnop';
      return {
        extension: { id: 'abcdefghijklmnopabcdefghijklmnop', name: 'Prior', version: '1' },
        ready: true,
      };
    },
    rejectCandidate: (candidate) => candidate.ready ? null : candidate.reason,
  });

  assert.equal(result.ok, false);
  assert.equal(result.restored?.ready, true);
  assert.equal(result.restored?.extension.version, '1');
  assert.equal(active, 'abcdefghijklmnopabcdefghijklmnop');
  assert.deepEqual(calls, [
    'remove:abcdefghijklmnopabcdefghijklmnop',
    'load:C:/fixture/candidate',
    'remove:abcdefghijklmnopabcdefghijklmnop',
    'load:C:/fixture/prior',
  ]);
});

await check('E9 boot cleanup is bounded and skips installs plus reparse points', async () => {
  if (!lifecycle) throw new Error('lifecycle module did not load');
  assert.equal(typeof lifecycle.cleanupCrashLeftExtensionStages, 'function');
  const scratch = mkdtempSync(path.join(os.tmpdir(), 'apex-ext-stage-'));
  const managed = path.join(scratch, 'managed');
  const outside = path.join(scratch, 'outside');
  const valid = path.join(managed, 'abcdefghijklmnopabcdefghijklmnop--1.0.0--0123456789abcdef');
  const stageA = path.join(managed, '.stage-000000000000000000000001');
  const stageB = path.join(managed, '.stage-000000000000000000000002');
  const reparse = path.join(managed, '.stage-000000000000000000000003');
  mkdirSync(valid, { recursive: true });
  mkdirSync(stageA, { recursive: true });
  mkdirSync(stageB, { recursive: true });
  mkdirSync(outside, { recursive: true });
  writeFileSync(path.join(valid, 'manifest.json'), '{}');
  writeFileSync(path.join(stageA, 'partial.bin'), 'a');
  writeFileSync(path.join(stageB, 'partial.bin'), 'b');
  writeFileSync(path.join(outside, 'sentinel.txt'), 'keep');
  symlinkSync(outside, reparse, process.platform === 'win32' ? 'junction' : 'dir');
  try {
    const first = lifecycle.cleanupCrashLeftExtensionStages(managed, { maxCandidates: 1 });
    assert.equal(first.removed, 1);
    assert.equal(existsSync(valid), true);
    assert.equal(existsSync(reparse), true);
    assert.equal(existsSync(path.join(outside, 'sentinel.txt')), true);
    assert.equal(Number(existsSync(stageA)) + Number(existsSync(stageB)), 1);

    const second = lifecycle.cleanupCrashLeftExtensionStages(managed, { maxCandidates: 8 });
    assert.equal(second.removed, 1);
    assert.ok(second.skippedUnsafe >= 1);
    assert.equal(existsSync(valid), true);
    assert.equal(existsSync(reparse), true);
    assert.equal(existsSync(path.join(outside, 'sentinel.txt')), true);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

await check('E10 installer wiring is transactional, bounded, immutable, and truthful', () => {
  const main = normalized('electron/main.ts');
  const preload = normalized('electron/preload.ts');
  const types = normalized('src/types.ts');
  const modal = normalized('src/components/BrowserExtensionsModal.tsx');

  mustMatch(main, /from ['"]\.\/browserExtensionRuntime(?:\.js)?['"]/, 'main must import the extension runtime contract');
  mustMatch(main, /await\s+loadExtensionWithReadiness\s*\(/, 'installer must await measured runtime readiness');
  mustMatch(main, /await\s+loadAllBrowserExtensions\s*\(/, 'boot must await extension readiness before continuing');
  mustNotMatch(main, /patchExtensionForElectron\(dest\)/, 'signed extension payload must stay immutable');
  mustNotMatch(main, /await\s+res\.arrayBuffer\s*\(/, 'Store package download must stream with a byte cap');
  mustNotMatch(main, /loadExtension\([^\n]+allowFileAccess:\s*true/, 'boot must not widen allowFileAccess');
  mustMatch(main, /MAX_EXTENSION_DOWNLOAD_BYTES/, 'Store download must have a byte cap');
  mustMatch(main, /EXTENSION_DOWNLOAD_TIMEOUT_MS/, 'Store download must have a timeout');
  mustMatch(main, /function extensionTreeDigest[\s\S]{0,2200}entriesSeen\s*>\s*5000[\s\S]{0,2200}bytesSeen\s*>\s*256\s*\*\s*1024\s*\*\s*1024/, 'developer tree digest must enforce entry and byte caps while hashing');
  mustMatch(main, /async function streamExtensionPackage[\s\S]{0,2600}redirect:\s*'manual'[\s\S]{0,500}credentials:\s*'omit'[\s\S]{0,2200}fs\.openSync\(dest,\s*'wx'/, 'Store download must constrain redirects, credentials, and destination creation');
  mustMatch(main, /async function streamExtensionPackage[\s\S]{0,400}session\.fromPartition\(BROWSER_PARTITION\)/, 'Store control traffic must use the routed browser Session');
  mustMatch(main, /canonicalExtensionInstallKey\s*\(/, 'install directory must use canonical package identity');
  mustMatch(main, /safeCopyExtensionTree\(unpackedDir, stageDir\)[\s\S]{0,300}fs\.renameSync\(stageDir, dest\)/, 'install must stage a bounded copy before atomic placement');
  mustMatch(main, /activateExtensionCandidateWithRollback\s*\(/, 'candidate activation must use the executable rollback transaction');
  mustMatch(main, /cleanupCrashLeftExtensionStages\s*\(browserExtensionsDir/, 'boot must clean bounded crash-left stage directories');
  mustMatch(main, /ipcMain\.handle\('browser:installUnpackedExtension'/, 'developer folder picker must be separate');
  mustMatch(main, /ipcMain\.handle\('browser:installExtensionPackage'/, 'signed package picker must be separate');
  mustMatch(main, /title:\s*'Install signed Chrome extension package'[\s\S]{0,300}extensions:\s*\['crx'\]/, 'normal package picker must accept signed CRX only');
  mustMatch(preload, /installUnpackedExtension/, 'preload must expose developer folder install');
  mustMatch(preload, /installExtensionPackage/, 'preload must expose signed package install');
  mustMatch(types, /ExtensionRuntimeState/, 'renderer types must carry runtime state');
  mustMatch(types, /requestedApis/, 'renderer types must carry requested APIs');
  mustMatch(types, /unsupportedApis/, 'renderer types must carry unsupported APIs');
  for (const label of ['Ready', 'Partial', 'Unsupported', 'Starting', 'Failed']) {
    mustMatch(modal, new RegExp(`\\b${label}\\b`), `modal must render the measured ${label} state`);
  }
  mustNotMatch(modal, /Load any Chrome extension/, 'modal must not claim arbitrary Chrome compatibility');
  mustNotMatch(modal, />Loaded</, 'modal must not equate load success with readiness');
  mustNotMatch(modal, /\.zip packages/, 'normal install copy must not claim unsigned ZIP support');
});

if (dispose) await dispose();
if (disposeLifecycle) await disposeLifecycle();

const failed = results.filter((result) => !result.ok);
const digest = results.map((result) => `${result.ok ? '1' : '0'}:${result.name}`).join('|');
if (failed.length) {
  console.error(`check:extension-runtime-readiness FAILED (${failed.length} of ${results.length} cases; digest ${Buffer.from(digest).toString('base64url').slice(0, 16)})`);
  process.exit(1);
}
console.log(`check:extension-runtime-readiness passed (${results.length} cases)`);
