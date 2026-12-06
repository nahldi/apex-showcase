import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const shortHash = (value) =>
  createHash('sha256').update(Buffer.isBuffer(value) ? value : Buffer.from(value)).digest('hex').slice(0, 12);

function readState(sourceRoot) {
  const app = readFileSync(join(sourceRoot, 'app.js'));
  const bootstrap = readFileSync(join(sourceRoot, 'bootstrap.js'));
  const styles = readFileSync(join(sourceRoot, 'styles.css'));
  const index = readFileSync(join(sourceRoot, 'index.html'), 'utf8');
  const sw = readFileSync(join(sourceRoot, 'sw.js'), 'utf8');
  const cachebust = JSON.parse(readFileSync(join(sourceRoot, '.cachebust.json'), 'utf8'));
  return { app, bootstrap, styles, index, sw, cachebust };
}

export function inspectMobileAssetRevisions(sourceRoot) {
  const state = readState(sourceRoot);
  const appRev = shortHash(state.app);
  const bootstrapRev = shortHash(state.bootstrap);
  const stylesHash = shortHash(state.styles);
  const stylesN = Number(state.cachebust.stylesN) || 1;
  const cacheV = Number(state.cachebust.cacheV) || 1;
  const stylesUrl = '/styles.css?b=pwa' + stylesN + '&h=' + stylesHash;
  const appUrl = '/app.js?b=' + appRev;
  const bootstrapUrl = '/bootstrap.js?b=' + bootstrapRev;
  const failures = [];
  if (state.cachebust.appRev !== appRev) failures.push('cachebust appRev');
  if (state.cachebust.bootstrapRev !== bootstrapRev) failures.push('cachebust bootstrapRev');
  if (state.cachebust.stylesHash !== stylesHash) failures.push('cachebust stylesHash');
  if (!state.index.includes(stylesUrl)) failures.push('index styles pin');
  if (!state.index.includes(appUrl)) failures.push('index app pin');
  if (!state.index.includes(bootstrapUrl)) failures.push('index bootstrap pin');
  if (!state.sw.includes(stylesUrl)) failures.push('service-worker styles pin');
  if (!state.sw.includes(appUrl)) failures.push('service-worker app pin');
  if (!state.sw.includes(bootstrapUrl)) failures.push('service-worker bootstrap pin');
  if (!state.sw.includes("const CACHE = 'apex-portal-v" + cacheV + "'")) failures.push('service-worker cache version');
  return { ...state, appRev, bootstrapRev, stylesHash, stylesN, cacheV, stylesUrl, appUrl, bootstrapUrl, failures };
}

export function syncMobileAssetRevisions(sourceRoot) {
  const before = readState(sourceRoot);
  const appRev = shortHash(before.app);
  const bootstrapRev = shortHash(before.bootstrap);
  const stylesHash = shortHash(before.styles);
  const appChanged = before.cachebust.appRev !== appRev;
  const bootstrapChanged = before.cachebust.bootstrapRev !== bootstrapRev;
  const stylesChanged = before.cachebust.stylesHash !== stylesHash;
  const changed = appChanged || bootstrapChanged || stylesChanged;
  const stylesN = Math.max(1, Number(before.cachebust.stylesN) || 1) + (stylesChanged ? 1 : 0);
  const cacheV = Math.max(1, Number(before.cachebust.cacheV) || 1) + (changed ? 1 : 0);
  const stylesUrl = '/styles.css?b=pwa' + stylesN + '&h=' + stylesHash;
  const appUrl = '/app.js?b=' + appRev;
  const bootstrapUrl = '/bootstrap.js?b=' + bootstrapRev;

  const nextIndex = before.index
    .replace(/\/styles\.css\?b=pwa\d+&h=[a-f0-9]{12}/g, stylesUrl)
    .replace(/\/bootstrap\.js\?b=[a-f0-9]{12}/g, bootstrapUrl)
    .replace(/\/app\.js\?b=[a-f0-9]{12}/g, appUrl);
  const nextSw = before.sw
    .replace(/const CACHE = 'apex-portal-v\d+'/, "const CACHE = 'apex-portal-v" + cacheV + "'")
    .replace(/\/styles\.css\?b=pwa\d+&h=[a-f0-9]{12}/g, stylesUrl)
    .replace(/\/bootstrap\.js\?b=[a-f0-9]{12}/g, bootstrapUrl)
    .replace(/\/app\.js\?b=[a-f0-9]{12}/g, appUrl);
  const nextCachebust = JSON.stringify({ stylesHash, stylesN, cacheV, appRev, bootstrapRev }, null, 2) + '\n';

  if (nextIndex !== before.index) writeFileSync(join(sourceRoot, 'index.html'), nextIndex);
  if (nextSw !== before.sw) writeFileSync(join(sourceRoot, 'sw.js'), nextSw);
  const priorCachebust = JSON.stringify(before.cachebust, null, 2) + '\n';
  if (nextCachebust !== priorCachebust) writeFileSync(join(sourceRoot, '.cachebust.json'), nextCachebust);

  const after = inspectMobileAssetRevisions(sourceRoot);
  if (after.failures.length) throw new Error('mobile asset pin sync failed: ' + after.failures.join(', '));
  return { changed: changed || nextIndex !== before.index || nextSw !== before.sw, ...after };
}
