import assertStrict from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-plugin-sandbox-'));

async function bundleImport(label, mutation = null) {
  const clientPath = path.join(root, 'electron/pluginSandboxClient.ts');
  let mutationRan = false;
  const output = await build({
    entryPoints: [clientPath],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    write: false,
    logLevel: 'silent',
    plugins: mutation ? [{
      name: 'plugin-client-mutation',
      setup(api) {
        api.onLoad({ filter: /pluginSandboxClient\.ts$/ }, (args) => {
          const source = fs.readFileSync(args.path, 'utf8');
          const changed = mutation(source);
          assertStrict.notEqual(changed, source, 'plugin client mutation anchor is stale');
          mutationRan = true;
          return { contents: changed, loader: 'ts' };
        });
      },
    }] : [],
  });
  assertStrict.equal(mutationRan, Boolean(mutation));
  const outfile = path.join(scratch, `${label}.mjs`);
  fs.writeFileSync(outfile, output.outputFiles[0].contents);
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}-${Math.random()}`);
}

function makeFork(workers) {
  return () => {
    const events = new EventEmitter();
    const state = { killed: 0, messages: [] };
    const worker = {
      postMessage(message) {
        state.messages.push(message);
        queueMicrotask(() => {
          events.emit('message', { t: 'plugin_result', id: 'wrong-id', ok: true, result: { accepted: 'wrong' } });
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
}

const files = {
  main: fs.readFileSync('electron/main.ts', 'utf8'),
  client: fs.readFileSync('electron/pluginSandboxClient.ts', 'utf8'),
  worker: fs.readFileSync('electron/streamWorker.ts', 'utf8'),
  preload: fs.readFileSync('electron/preload.ts', 'utf8'),
  types: fs.readFileSync('src/types.ts', 'utf8'),
  modal: fs.readFileSync('src/components/PluginsModal.tsx', 'utf8'),
  pkg: fs.readFileSync('package.json', 'utf8'),
  done: fs.readFileSync('ROADMAP-DONE.md', 'utf8'),
  roadmap: fs.readFileSync('ROADMAP.md', 'utf8'),
  memory: fs.readFileSync('CODEX.md', 'utf8'),
};

function assert(condition, message) {
  if (!condition) {
    console.error(`plugin sandbox guard failed: ${message}`);
    process.exit(1);
  }
}

assert(files.main.includes("ipcMain.handle('plugins:runSandboxed'"), 'sandbox IPC handler exists');
assert(files.main.includes("from './pluginSandboxClient.js'"), 'main delegates plugin execution to the worker client');
assert(files.main.includes('configurePluginSandboxWorker(forkUtilityWorker, workerPath)'), 'main configures a utility-process plugin worker');
assert(files.main.includes('MAX_PLUGIN_SANDBOX_BYTES'), 'sandbox file size cap exists');
assert(files.main.includes('MAX_PLUGIN_SANDBOX_MS'), 'sandbox timeout cap exists');
assert(files.main.includes('readPluginManifestForSandbox'), 'sandbox reads installed plugin manifest');
assert(files.main.includes("fs.existsSync(path.join(dir, '.disabled'))"), 'sandbox refuses disabled plugins');
assert(files.main.includes('resolvePluginSandboxEntry'), 'sandbox entry path is resolved by helper');
assert(files.main.includes("path.isAbsolute(entryRaw)") && files.main.includes("entryRaw.includes('\\0')"), 'sandbox rejects absolute/NUL entry paths');
assert(files.main.includes("entryPath.startsWith(pluginRoot + path.sep)"), 'sandbox confines entry under plugin root');
assert(files.main.includes("!['.js', '.mjs'].includes(path.extname(entryPath).toLowerCase())"), 'sandbox only runs js/mjs entries');
assert(files.worker.includes("from 'node:vm'"), 'utility worker owns the vm dependency');
assert(files.worker.includes('new vm.Script'), 'utility worker compiles with vm.Script');
assert(files.worker.includes('vm.createContext'), 'utility worker creates an isolated context');
assert(files.worker.includes('require: undefined') && files.worker.includes('process: undefined'), 'utility worker masks Node globals');
assert(files.worker.includes("msg.t === 'plugin_run'") && files.worker.includes("t: 'plugin_result'"), 'utility worker has a dedicated plugin request/result protocol');
assert(files.client.includes('forkWorker(workerModulePath)'), 'each plugin run forks a utility process');
assert(files.client.includes("worker.on('message'") && files.client.includes('message.id !== id'), 'worker replies are correlated to the invocation id');
assert(files.client.includes('sandbox timed out') && files.client.includes('worker.kill()'), 'timeout terminates the utility process');
assert(files.main.includes('JSON.parse(JSON.stringify(input ?? {}))'), 'main JSON-clones renderer input before crossing the process boundary');
assert(files.preload.includes("runSandboxed: (name: string, input?: unknown) => ipcRenderer.invoke('plugins:runSandboxed', name, input)"), 'preload exposes sandbox IPC');
assert(files.types.includes('runSandboxed: (name: string, input?: unknown)'), 'types expose sandbox IPC');
assert(files.modal.includes('Play') && files.modal.includes('runSandboxed(p.name'), 'plugin modal has manual sandbox run action');
assert(files.pkg.includes('"check:plugin-sandbox": "node scripts/check-plugin-sandbox.mjs"'), 'package script registered');
assert(files.done.includes('Plugin sandbox'), 'completion ledger records plugin sandbox');
assert(!files.roadmap.includes('**Plugin sandbox**'), 'plugin sandbox removed from live roadmap');
assert(files.memory.includes('plugin sandbox'), 'Codex memory notes sandbox status');

try {
  const hostileFixture = {
    name: 'hostile-node-globals',
    entry: 'nested/index.js',
    source: 'return { require: typeof require, process: typeof process, child_process: typeof child_process, fs: typeof node:fs };',
    input: { traversal: '../outside', disabled: true },
    manifest: {},
    maxLogs: 5,
    maxResultBytes: 1024,
  };

  const workers = [];
  const client = await bundleImport('production');
  client.configurePluginSandboxWorker(makeFork(workers), 'worker.mjs');
  const result = await client.runPluginSandboxed(hostileFixture, 100);
  assertStrict.equal(result.ok, true);
  assertStrict.equal(result.result?.isolated, true, 'client must correlate the matching worker result');
  assertStrict.equal(workers[0].state.killed, 1, 'client must reap its utility worker after settlement');

  const mutantWorkers = [];
  const mutant = await bundleImport('mutant', (source) => source.replace(
    "message.id !== id || message.t !== 'plugin_result'",
    "false || message.t !== 'plugin_result'",
  ));
  mutant.configurePluginSandboxWorker(makeFork(mutantWorkers), 'worker.mjs');
  const mutantResult = await mutant.runPluginSandboxed(hostileFixture, 100);
  assertStrict.equal(mutantResult.result?.accepted, 'wrong', 'mutation tooth must expose broken result correlation');
  assertStrict.equal(mutantWorkers[0].state.killed, 1);

  console.log('plugin sandbox guard passed (production client executed; hostile, traversal, disabled fixtures; 1 mutant killed)');
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
