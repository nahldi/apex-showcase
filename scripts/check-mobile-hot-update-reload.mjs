import fs from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

function read(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const sourceRoot = 'mobile-portal/web';
                                                                             
                                                                        
const deployRoot = String(process.env.APEX_PORTAL_DEPLOY_ROOT || '').trim();
const sourceApp = read(`${sourceRoot}/app.js`);
const sourceIndex = read(`${sourceRoot}/index.html`);
const sourceBootstrap = read(`${sourceRoot}/bootstrap.js`);
const sourceSw = read(`${sourceRoot}/sw.js`);
let evaluateBusy = null;

const busyMatch = sourceApp.match(/window\.__apexBusy\s*=\s*(function\s*\(\)\s*\{[\s\S]*?\n\};)/);
assert(Boolean(busyMatch), 'mobile app must expose the service-worker reload safety predicate');

if (busyMatch) {
  const busySource = busyMatch[1].replace(/;\s*$/, '');
  evaluateBusy = (statePatch = {}, composer = '') => {
    const state = {
      streaming: false,
      pendingAtts: [],
      queue: [],
      ask: null,
      grokBusy: false,
      _grokReq: new Set(),
      browserFullLoading: false,
      _browserFullReq: null,
      update: null,
      _sessionCreate: null,
      ...statePatch,
    };
    const context = {
      state,
      document: { querySelector: () => ({ value: composer }) },
    };
    return vm.runInNewContext(`(${busySource})()`, context);
  };

  assert(evaluateBusy({ streaming: true }) === false, 'remote desktop streaming alone must not block a PWA hot reload');
  assert(evaluateBusy({ pendingAtts: [{}] }) === true, 'pending phone attachments must block reload');
  assert(evaluateBusy({ queue: [{}] }) === true, 'unsent phone queue must block reload');
  assert(evaluateBusy({ ask: { id: 'ask-1' } }) === true, 'open phone ask must block reload');
  assert(evaluateBusy({ grokBusy: true }) === true, 'active local Grok operation must block reload');
  assert(evaluateBusy({ browserFullLoading: true }) === true, 'active local browser operation must block reload');
  assert(evaluateBusy({ update: { applying: true } }) === true, 'active app update operation must block reload');
  assert(evaluateBusy({ _sessionCreate: { createId: 'create-pending' } }) === true, 'pending remote session create must block reload and preserve its stable key');
  assert(evaluateBusy({}, 'unsent composer text') === true, 'unsent composer text must block reload');
}

assert(/navigator\.serviceWorker\.addEventListener\('controllerchange', reloadWhenSafe\);/.test(sourceBootstrap),
  'controller changes must flow through the reload safety predicate');
const bootstrapRevision = createHash('sha256').update(Buffer.from(sourceBootstrap)).digest('hex').slice(0, 12);
assert(sourceIndex.includes(`/bootstrap.js?b=${bootstrapRevision}`),
  'index must load the external reload coordinator by its SHA-256 revision');

                                                                              
                                                                                  
                                                                        
const reloadStart = sourceBootstrap.indexOf('(function registerServiceWorker()');
assert(reloadStart >= 0 && /function reloadWhenSafe\(\)/.test(sourceBootstrap),
  'bootstrap must expose a bounded hot-reload coordinator block');
if (reloadStart >= 0 && evaluateBusy) {
  const exerciseCoordinator = (reloadSource, initialBusy) => {
    let busy = initialBusy;
    let reloads = 0;
    let nextTimerId = 1;
    const timers = new Map();
    const serviceWorkerHandlers = new Map();
    const registration = {
      waiting: null,
      installing: null,
      update() {},
      addEventListener() {},
    };
    const sandbox = {
      window: { addEventListener() {} },
      location: { search: '', reload: () => { reloads++; } },
      navigator: {
        serviceWorker: {
          register: () => Promise.resolve(registration),
          addEventListener: (name, handler) => serviceWorkerHandlers.set(name, handler),
          getRegistration: () => Promise.resolve(registration),
        },
      },
      document: { visibilityState: 'visible', addEventListener() {} },
      Promise,
      setInterval: () => 1,
      setTimeout: (fn, ms) => {
        const id = nextTimerId++;
        timers.set(id, { fn, ms });
        return id;
      },
      clearTimeout: (id) => timers.delete(id),
    };
    vm.createContext(sandbox);
    vm.runInContext(reloadSource, sandbox);
    sandbox.window.__apexBusy = () => busy;
    const controllerChange = serviceWorkerHandlers.get('controllerchange');
    if (typeof controllerChange !== 'function') return { installed: false, deferred: false, flushed: false };
    controllerChange();
    const deferred = sandbox.window.__apexReloadPending === true && reloads === 0 && timers.size === 1;
    busy = false;
    for (let i = 0; i < 4 && timers.size; i++) {
      const [id, timer] = timers.entries().next().value;
      timers.delete(id);
      timer.fn();
    }
    sandbox.window.__apexTryReload();
    return {
      installed: true,
      deferred,
      flushed: reloads === 1 && sandbox.window.__apexReloadPending === false,
    };
  };
  const blockers = [
    ['draft', () => evaluateBusy({}, 'unsent draft')],
    ['attachment', () => evaluateBusy({ pendingAtts: [{}] })],
    ['ask', () => evaluateBusy({ ask: { id: 'ask-1' } })],
    ['local operation', () => evaluateBusy({ grokBusy: true })],
    ['pending session create', () => evaluateBusy({ _sessionCreate: { createId: 'create-pending' } })],
  ];
  for (const [name, initialBusy] of blockers) {
    const result = exerciseCoordinator(sourceBootstrap, initialBusy());
    assert(result.installed, `${name} must install the controller-change coordinator`);
    assert(result.deferred,
      `${name} must defer controller-change reload without losing local work`);
    assert(result.flushed,
      `${name} clear must flush the pending update exactly once`);
  }
  const handlerMutant = sourceBootstrap.replace(
    "navigator.serviceWorker.addEventListener('controllerchange', reloadWhenSafe);",
    "navigator.serviceWorker.addEventListener('controllerchange', function () { location.reload(); });",
  );
  assert(handlerMutant !== sourceBootstrap, 'mutation setup must locate the controller-change handler');
  const mutantResult = exerciseCoordinator(handlerMutant, true);
  assert(!mutantResult.deferred, 'mutation tooth: a direct controller-change reload must fail the guard');
}

const styleBusts = [...sourceIndex.matchAll(/styles\.css\?b=pwa(\d+)/g)].map((match) => Number(match[1]));
assert(styleBusts.length === 1 && styleBusts[0] >= 6, 'mobile stylesheet must use cache bust pwa6 or newer');
const appRevision = createHash('sha256').update(Buffer.from(sourceApp)).digest('hex').slice(0, 12);
assert(sourceIndex.includes(`/app.js?b=${appRevision}`), 'app.js query revision must equal its SHA-256 prefix');
assert(sourceSw.includes(`/app.js?b=${appRevision}`), 'service-worker app.js revision must equal its SHA-256 prefix');
const cacheVersion = Number(sourceSw.match(/const CACHE = 'apex-portal-v(\d+)'/)?.[1] || 0);
assert(cacheVersion >= 105, 'service-worker cache must be v105 or newer');

                                                                            
                                                                            
                                                                               
                                                                              
                                                     
assert(sourceSw.includes(`/bootstrap.js?b=${bootstrapRevision}`),
  'service-worker install shell must precache the exact bootstrap revision');
const shellAssetUrls = [...sourceIndex.matchAll(/(?:href|src)="(\/(?:styles\.css|bootstrap\.js|app\.js)\?b=(?:pwa\d+|[a-f0-9]{12})(?:&h=[a-f0-9]{12})?)"/g)].map((match) => match[1]);
assert(shellAssetUrls.length === 3, 'index must expose all three cache-busted critical shell assets');
if (shellAssetUrls.length === 3) {
  const origin = 'https://portal.example.com';
  const handlers = new Map();
  const entries = new Map();
  const keyFor = (value) => {
    const raw = typeof value === 'string' ? value : value?.url;
    return new URL(raw, origin).href;
  };
  const cache = {
    addAll: async (urls) => { for (const url of urls) entries.set(keyFor(url), new Response(`cached:${url}`, { status: 200 })); },
    add: async (url) => { entries.set(keyFor(url), new Response(`cached:${url}`, { status: 200 })); },
    put: async (request, response) => { entries.set(keyFor(request), response); },
  };
  const sandbox = {
    URL,
    Request,
    Response,
    Promise,
    console,
    self: {
      location: { origin },
      clients: { claim: async () => {} },
      skipWaiting: async () => {},
      addEventListener: (name, handler) => handlers.set(name, handler),
    },
    caches: {
      open: async () => cache,
      keys: async () => [],
      delete: async () => true,
      match: async (request) => entries.get(keyFor(request)),
    },
    fetch: async () => { throw new Error('offline immediately after service-worker install'); },
  };
  vm.createContext(sandbox);
  vm.runInContext(sourceSw, sandbox);
  let installWork;
  handlers.get('install')?.({ waitUntil: (work) => { installWork = work; } });
  await installWork;
  for (const assetUrl of shellAssetUrls) {
    let responseWork;
    const waitUntilWork = [];
    handlers.get('fetch')?.({
      request: new Request(origin + assetUrl, { method: 'GET' }),
      respondWith: (work) => { responseWork = Promise.resolve(work); },
      waitUntil: (work) => { waitUntilWork.push(Promise.resolve(work)); },
    });
    const response = await responseWork;
    await Promise.all(waitUntilWork);
    assert(response?.status === 200 && (await response.text()) === `cached:${assetUrl}`,
      `freshly installed service worker must boot ${assetUrl} while immediately offline`);
  }
}

const relativeFiles = (root) => {
  const found = [];
  const visit = (relative = '') => {
    const absolute = relative ? `${root}/${relative}` : root;
    for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) visit(child);
      else if (entry.isFile()) found.push(child);
    }
  };
  visit();
  return found.sort();
};
const sourceFiles = relativeFiles(sourceRoot);
if (deployRoot) {
  const deployFiles = relativeFiles(deployRoot);
  assert(!deployFiles.some((name) => name === '.wrangler' || name.startsWith('.wrangler/')),
    'deploy root must never contain generated .wrangler cache/account artifacts');
  assert(JSON.stringify(deployFiles) === JSON.stringify(sourceFiles),
    'deploy root must contain exactly the source portal files (no missing files or source-absent extras)');
  for (const name of sourceFiles) {
    const deployPath = `${deployRoot}/${name}`;
    assert(fs.existsSync(deployPath), `deploy copy must contain ${name}`);
    if (fs.existsSync(deployPath)) {
      assert(fs.readFileSync(`${sourceRoot}/${name}`).equals(fs.readFileSync(deployPath)),
        `source and deploy ${name} must be byte-identical`);
    }
  }
}

if (!process.exitCode) console.log('mobile hot-update reload contract OK');
