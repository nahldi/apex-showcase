                                                                           
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import ts from 'typescript';

const label = 'check:connector-import-race';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-connector-import-race-'));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function cookie(domain, name) {
  return { domain, name, value: `${name}-value`, path: '/' };
}

function siteNames(server) {
  return server.pendingSites().map((group) => group.site);
}

async function stageThroughSyncHandler(server, cookies) {
  await server.openWindow(() => 'native-window');
  server.stageJar(cookies);
}

async function loadConnectorServer() {
  const relative = 'electron/connectorServer.ts';
  const source = fs.readFileSync(path.join(root, relative), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      esModuleInterop: true,
    },
    fileName: relative,
    reportDiagnostics: true,
  });
  const errors = (output.diagnostics || []).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error);
  assert(errors.length === 0, `connectorServer.ts transpile diagnostics: ${errors.map((diagnostic) => diagnostic.code).join(', ')}`);
  const outFile = path.join(tempRoot, 'connectorServer.mjs');
  fs.writeFileSync(outFile, output.outputText, 'utf8');
  return import(`${pathToFileURL(outFile).href}?t=${Date.now()}`);
}

async function run() {
  const { ConnectorServer } = await loadConnectorServer();

                                                                                
                                                                  
  {
    const gate = deferred();
    const calls = [];
    const server = new ConnectorServer(async (jar) => {
      calls.push(jar);
      return gate.promise;
    });
    const importedEvents = [];
    server.setOnImported((imported, sites) => importedEvents.push({ imported, sites }));
    await stageThroughSyncHandler(server, [cookie('.alpha.test', 'a'), cookie('.beta.test', 'b')]);
    const first = server.importSites(['alpha.test']);
    assert(calls.length === 1 && calls[0].length === 1, 'accepted import did not capture only the selected cookies');
    assert(siteNames(server).length === 0, 'accepted import did not consume the whole staged generation before awaiting');
    const duplicate = await server.importSites(['alpha.test']);
    assert(duplicate.imported === 0 && duplicate.failed === 0 && duplicate.sites === 0, 'second same-generation import was not empty');
    assert(calls.length === 1, 'second same-generation import invoked the importer');
    gate.resolve({ imported: 1, failed: 0 });
    const result = await first;
    assert(result.imported === 1 && result.failed === 0 && result.sites === 1, 'successful import returned the wrong result');
    assert(JSON.stringify(importedEvents) === JSON.stringify([{ imported: 1, sites: 1 }]), 'same-generation success did not emit exactly one completion event');
    assert(siteNames(server).length === 0, 'successful import restored a consumed generation');
  }

                                                                                    
  {
    const server = new ConnectorServer(async () => ({ imported: 0, failed: 1 }));
    await stageThroughSyncHandler(server, [cookie('.partial.test', 'partial')]);
    const result = await server.importSites(['partial.test']);
    assert(result.imported === 0 && result.failed === 1, 'resolved per-cookie failure result was changed');
    assert(siteNames(server).length === 0, 'resolved per-cookie failure restored the consumed generation');
  }

                                                                                     
                                                                       
  {
    const gate = deferred();
    const server = new ConnectorServer(async () => gate.promise);
    await stageThroughSyncHandler(server, [cookie('.retry.test', 'selected'), cookie('.kept.test', 'unselected')]);
    const outcome = server.importSites(['retry.test']).then(
      () => ({ rejected: false }),
      (error) => ({ rejected: true, error }),
    );
    gate.reject(new Error('import transport failed'));
    const observed = await outcome;
    assert(observed.rejected && observed.error?.message === 'import transport failed', 'importer rejection was not propagated');
    assert(JSON.stringify(siteNames(server)) === JSON.stringify(['kept.test', 'retry.test']), 'rejected import did not restore the whole accepted jar');
  }

                                                                                
                                                         
  {
    const gate = deferred();
    const server = new ConnectorServer(async () => gate.promise);
    let modalState = { phase: 'idle', sites: [] };
    const importedEvents = [];
    server.setOnReceived((groups) => { modalState = { phase: 'pick', sites: groups.map((group) => group.site) }; });
    server.setOnImported((imported, sites) => {
      importedEvents.push({ imported, sites });
      modalState = { phase: 'done', sites: [] };
    });
    await stageThroughSyncHandler(server, [cookie('.old.test', 'old')]);
    const oldImport = server.importSites(['old.test']);
    await stageThroughSyncHandler(server, [cookie('.new.test', 'new')]);
    assert(JSON.stringify(siteNames(server)) === JSON.stringify(['new.test']), 'new jar was not staged during the old import');
    assert(modalState.phase === 'pick' && JSON.stringify(modalState.sites) === JSON.stringify(['new.test']), 'new staging did not own the picker modal state');
    gate.resolve({ imported: 1, failed: 0 });
    const oldResult = await oldImport;
    assert(oldResult.imported === 1 && oldResult.sites === 1, 'suppressed stale event changed the old caller result');
    assert(JSON.stringify(siteNames(server)) === JSON.stringify(['new.test']), 'old successful import erased the concurrent restage');
    assert(importedEvents.length === 0, 'old successful import emitted a stale completion event for a newer generation');
    assert(modalState.phase === 'pick' && JSON.stringify(modalState.sites) === JSON.stringify(['new.test']), 'old completion advanced the newer picker modal state');
  }

                                                                      
  {
    const gate = deferred();
    const server = new ConnectorServer(async () => gate.promise);
    await stageThroughSyncHandler(server, [cookie('.old-fail.test', 'old')]);
    const outcome = server.importSites(['old-fail.test']).then(
      () => ({ rejected: false }),
      () => ({ rejected: true }),
    );
    await stageThroughSyncHandler(server, [cookie('.new-after-fail.test', 'new')]);
    gate.reject(new Error('old import failed'));
    assert((await outcome).rejected, 'old importer rejection was not propagated');
    assert(JSON.stringify(siteNames(server)) === JSON.stringify(['new-after-fail.test']), 'old rejected import overwrote the concurrent restage');
  }

                                                                                    
  {
    const gate = deferred();
    const server = new ConnectorServer(async () => gate.promise);
    await stageThroughSyncHandler(server, [cookie('.cleared.test', 'clear')]);
    const outcome = server.importSites(['cleared.test']).then(
      () => ({ rejected: false }),
      () => ({ rejected: true }),
    );
    server.clearPending();
    gate.reject(new Error('failed after clear'));
    assert((await outcome).rejected, 'importer rejection after clear was not propagated');
    assert(siteNames(server).length === 0, 'rejected import restored a generation after explicit clear');
  }
}

let failure;
try {
  await run();
} catch (error) {
  failure = error;
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

if (failure) {
  console.error(`${label} FAIL: ${failure instanceof Error ? failure.stack || failure.message : String(failure)}`);
  process.exit(1);
}
console.log(`${label} OK`);
