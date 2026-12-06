#!/usr/bin/env node
                                                                                  
                                                                                 
  
                                                                          
                                                                             

                                                                                 
                                                                  
  
                                                                                
                                                                                
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', 'mobile-portal', 'web');
const CHECK = process.argv.includes('--check');
const sha12 = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 12);

const appBuf = readFileSync(join(web, 'app.js'));
const bootstrapBuf = readFileSync(join(web, 'bootstrap.js'));
const stylesBuf = readFileSync(join(web, 'styles.css'));
const appRev = sha12(appBuf);
const bootstrapRev = sha12(bootstrapBuf);
const stylesHash = sha12(stylesBuf);

const fpPath = join(web, '.cachebust.json');
let fp = { stylesHash: null, stylesN: 9, cacheV: 109, appRev: null, bootstrapRev: null };
if (existsSync(fpPath)) { try { fp = { ...fp, ...JSON.parse(readFileSync(fpPath, 'utf8')) }; } catch {} }

let idx = readFileSync(join(web, 'index.html'), 'utf8');
let sw = readFileSync(join(web, 'sw.js'), 'utf8');

const curStylesN = Number((idx.match(/styles\.css\?b=pwa(\d+)/) || [])[1] || fp.stylesN);
const curStylesHash = (idx.match(/styles\.css\?b=pwa\d+&h=([a-f0-9]{12})/) || [])[1] || null;
const curCacheV = Number((sw.match(/apex-portal-v(\d+)/) || [])[1] || fp.cacheV);
const curAppRev = (idx.match(/app\.js\?b=([a-z0-9]+)/) || [])[1] || null;
const curBootstrapRev = (idx.match(/bootstrap\.js\?b=([a-z0-9]+)/) || [])[1] || null;

                                                                              
const stylesChanged = fp.stylesHash !== stylesHash;
const stylesUrlChanged = curStylesHash !== stylesHash;
const appChanged = fp.appRev !== appRev || curAppRev !== appRev;
const bootstrapChanged = fp.bootstrapRev !== bootstrapRev || curBootstrapRev !== bootstrapRev;
const nextStylesN = stylesChanged ? Math.max(curStylesN, fp.stylesN) + 1 : curStylesN;
                                                                          
const nextCacheV = (stylesChanged || stylesUrlChanged || appChanged || bootstrapChanged)
  ? Math.max(curCacheV, fp.cacheV) + 1
  : curCacheV;

const inSync = curAppRev === appRev && curStylesN === nextStylesN && curCacheV === nextCacheV
  && curBootstrapRev === bootstrapRev && curStylesHash === stylesHash
  && fp.stylesHash === stylesHash && fp.appRev === appRev && fp.bootstrapRev === bootstrapRev;

if (CHECK) {
  if (inSync) { console.log('cachebust in sync (app=%s styles=pwa%d cache=v%d)', appRev, curStylesN, curCacheV); process.exit(0); }
  console.error('cachebust OUT OF SYNC — run: node scripts/sync-mobile-cachebust.mjs');
  console.error('  app.js token   %s -> %s', curAppRev, appRev);
  console.error('  bootstrap token %s -> %s', curBootstrapRev, bootstrapRev);
  console.error('  styles token   pwa%d -> pwa%d', curStylesN, nextStylesN);
  console.error('  styles hash    %s -> %s', curStylesHash, stylesHash);
  console.error('  cache version  v%d -> v%d', curCacheV, nextCacheV);
  process.exit(1);
}

                                                                                 
const apply = (s) => s
  .replace(/app\.js\?b=[a-z0-9]+/g, `app.js?b=${appRev}`)
  .replace(/bootstrap\.js\?b=[a-z0-9]+/g, `bootstrap.js?b=${bootstrapRev}`)
  .replace(/styles\.css\?b=pwa\d+(?:&h=[a-f0-9]+)?/g, `styles.css?b=pwa${nextStylesN}&h=${stylesHash}`)
  .replace(/apex-portal-v\d+/g, `apex-portal-v${nextCacheV}`);
idx = apply(idx);
sw = apply(sw);
writeFileSync(join(web, 'index.html'), idx);
writeFileSync(join(web, 'sw.js'), sw);
writeFileSync(fpPath, JSON.stringify({ stylesHash, stylesN: nextStylesN, cacheV: nextCacheV, appRev, bootstrapRev }, null, 2) + '\n');

console.log('cachebust synced:');
console.log('  app.js   ?b=%s', appRev);
console.log('  bootstrap.js ?b=%s', bootstrapRev);
console.log('  styles   ?b=pwa%d&h=%s%s', nextStylesN, stylesHash, stylesChanged ? ' (bumped)' : '');
console.log('  CACHE    apex-portal-v%d%s', nextCacheV,
  (stylesChanged || stylesUrlChanged || appChanged || bootstrapChanged) ? ' (bumped)' : '');
