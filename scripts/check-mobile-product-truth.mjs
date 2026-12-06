import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const portal = path.join(root, 'mobile-portal');
const web = path.join(portal, 'web');
const checklist = fs.readFileSync(path.join(portal, 'IPHONE_TEST_CHECKLIST.md'), 'utf8').replace(/\r\n/g, '\n');
const app = fs.readFileSync(path.join(web, 'app.js'));
const bootstrap = fs.readFileSync(path.join(web, 'bootstrap.js'));
const styles = fs.readFileSync(path.join(web, 'styles.css'));
const sw = fs.readFileSync(path.join(web, 'sw.js'), 'utf8').replace(/\r\n/g, '\n');
const index = fs.readFileSync(path.join(web, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const cachebust = JSON.parse(fs.readFileSync(path.join(web, '.cachebust.json'), 'utf8'));

const shortHash = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 12);
const appHash = shortHash(app);
const bootstrapHash = shortHash(bootstrap);
const stylesHash = shortHash(styles);
const cacheMatch = sw.match(/const CACHE = '([^']+)'/);
const checklistCacheMatch = checklist.match(/\| SW cache name \|[^\n]*\| `([^`]+)` \|/);
const checklistAssetsRow = checklist.match(/^\| Asset bust \|[^\n]+$/m)?.[0] || '';
const checklistAppMatch = checklistAssetsRow.match(/`app\.js\?b=([a-f0-9]{12})`/);
const checklistStylesMatch = checklistAssetsRow.match(/`styles\.css\?b=pwa(\d+)&h=([a-f0-9]{12})`/);
const checklistBootstrapMatch = checklistAssetsRow.match(/`bootstrap\.js\?b=([a-f0-9]{12})`/);

function inspectTruth(actual, stated) {
  return {
    cache: stated.cache === actual.cache,
    app: stated.appHash === actual.appHash,
    styles: stated.stylesHash === actual.stylesHash,
    stylesN: stated.stylesN === actual.stylesN,
  };
}

const actual = {
  cache: cacheMatch?.[1] || '',
  appHash,
  stylesHash,
  stylesN: String(Number(cachebust.stylesN) || 0),
};
const stated = {
  cache: checklistCacheMatch?.[1] || '',
  appHash: checklistAppMatch?.[1] || '',
  stylesN: checklistStylesMatch?.[1] || '',
  stylesHash: checklistStylesMatch?.[2] || '',
};

let failures = 0;
function need(condition, message) {
  if (condition) return;
  failures += 1;
  console.error(`FAIL: ${message}`);
}

need(Boolean(cacheMatch), 'service worker cache marker must be readable');
need(Boolean(checklistCacheMatch), 'checklist cache marker must be readable');
need(Boolean(checklistAppMatch && checklistStylesMatch && checklistBootstrapMatch),
  'checklist app, styles, and bootstrap asset markers must be readable');

const truth = inspectTruth(actual, stated);
need(truth.cache,
  `IPHONE_TEST_CHECKLIST cache marker is ${stated.cache || '<missing>'}, actual is ${actual.cache || '<missing>'}`);
need(truth.app,
  `IPHONE_TEST_CHECKLIST app hash is ${stated.appHash || '<missing>'}, actual is ${actual.appHash}`);
need(truth.styles && truth.stylesN,
  `IPHONE_TEST_CHECKLIST styles marker is pwa${stated.stylesN || '?'} ${stated.stylesHash || '<missing>'}, actual is pwa${actual.stylesN} ${actual.stylesHash}`);
need(checklistBootstrapMatch?.[1] === bootstrapHash,
  `IPHONE_TEST_CHECKLIST bootstrap hash is ${checklistBootstrapMatch?.[1] || '<missing>'}, actual is ${bootstrapHash}`);

need(cachebust.appRev === actual.appHash, '.cachebust.json appRev must match app.js bytes');
need(cachebust.bootstrapRev === bootstrapHash, '.cachebust.json bootstrapRev must match bootstrap.js bytes');
need(cachebust.stylesHash === actual.stylesHash, '.cachebust.json stylesHash must match styles.css bytes');
need(index.includes(`/app.js?b=${actual.appHash}`), 'index.html must pin the current app.js hash');
need(index.includes(`/bootstrap.js?b=${bootstrapHash}`), 'index.html must pin the current bootstrap.js hash');
need(index.includes(`/styles.css?b=pwa${actual.stylesN}&h=${actual.stylesHash}`), 'index.html must pin the current styles.css revision');
need(sw.includes(`/app.js?b=${actual.appHash}`), 'sw.js must precache the current app.js hash');
need(sw.includes(`/bootstrap.js?b=${bootstrapHash}`), 'sw.js must precache the current bootstrap.js hash');
need(sw.includes(`/styles.css?b=pwa${actual.stylesN}&h=${actual.stylesHash}`), 'sw.js must precache the current styles.css revision');

                                                                              
for (const [name, mutation] of [
  ['cache', { ...actual, cache: actual.cache + '-stale' }],
  ['app', { ...actual, appHash: '0'.repeat(12) }],
  ['styles hash', { ...actual, stylesHash: 'f'.repeat(12) }],
  ['styles revision', { ...actual, stylesN: String(Number(actual.stylesN) + 1) }],
]) {
  const result = inspectTruth(actual, mutation);
  need(Object.values(result).some((value) => value === false), `${name} mutation must be rejected`);
}

if (failures) {
  console.error(`check-mobile-product-truth: FAIL (${failures})`);
  process.exit(1);
}
console.log(`check-mobile-product-truth: PASS (${actual.cache}, app ${actual.appHash}, styles pwa${actual.stylesN} ${actual.stylesHash})`);
