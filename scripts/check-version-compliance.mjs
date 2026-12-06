                                                                                    
                                                                                 
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:version-compliance FAIL: ' + m); process.exit(1); };

function assertCompliant(v, where) {
  const segs = String(v).split('.');
  if (segs.length !== 3) fail(`${where} version "${v}" is not X.Y.Z`);
  for (const s of segs) {
    if (!/^\d+$/.test(s)) fail(`${where} version segment "${s}" is not numeric ("${v}")`);
    if (parseInt(s, 10) > 9) {
      fail(`${where} version segment "${s}" exceeds 9 ("${v}") — odometer rule: 3.0.9 -> 3.1.0, never 3.0.10. Bump with carry (minor/major).`);
    }
  }
  return segs.map((s) => parseInt(s, 10));
}

                                                      
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const pkgVer = pkg.version || '';
assertCompliant(pkgVer, 'package.json');

                                                                            
                                                                                   
                                                                                   
                                                                                        
const manifests = [
  ['release/prod/latest-prod.json', ['version']],
  ['release/dev/latest-dev.json', ['version']],
  ['release/channel.json', ['version']],
  ['build/channel.json', ['version']],
  ['electron/channel.json', ['version']],
];
for (const [rel, keys] of manifests) {
  const p = path.join(root, rel);
  if (!fs.existsSync(p)) continue;
  let j;
  try { j = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { continue; }
  for (const k of keys) {
    if (j && typeof j[k] === 'string' && /\d+\.\d+\.\d+/.test(j[k])) {
      const m = j[k].match(/\d+\.\d+\.\d+/)[0];
      if (m === pkgVer) assertCompliant(m, rel);
    }
  }
}

                                                                                 
                                                                                   
                                                                                  
                                                                                   
                                                                                
                                                                                
                                                 
const prodManifestRel = 'release/prod/latest-prod.json';
const prodManifestPath = path.join(root, prodManifestRel);
if (fs.existsSync(prodManifestPath)) {
  let prodJson;
  try { prodJson = JSON.parse(fs.readFileSync(prodManifestPath, 'utf8')); }
  catch (e) { fail(`${prodManifestRel} is present but unparseable: ${e instanceof Error ? e.message : String(e)}`); }
  const prodVer = prodJson && typeof prodJson.version === 'string' ? prodJson.version : '';
  if (!prodVer) fail(`${prodManifestRel} has no string .version — cannot verify it matches package.json (${pkgVer}).`);
  if (prodVer !== pkgVer) {
    fail(`${prodManifestRel} .version "${prodVer}" != package.json "${pkgVer}" — a partial/aborted publish left the PROD apply manifest STALE at the old version. Re-run publish or reconcile the manifest before shipping.`);
  }
  assertCompliant(prodVer, prodManifestRel);
}

                                                                                  
const pub = fs.readFileSync(path.join(root, 'scripts', 'publish-update.mjs'), 'utf8');
if (!/function bumpVersion/.test(pub)) fail('publish-update.mjs lost bumpVersion() — the odometer rule must live there.');
if (!/>\s*9/.test(pub)) fail('publish-update.mjs bumpVersion() has no ">9" carry — naive increment would let a segment reach 10.');
if (/p\[2\]\s*\+=\s*1/.test(pub) && !/bumpVersion/.test(pub)) fail('publish-update.mjs still uses the naive non-carrying p[2]+=1 bump.');

console.log(`check:version-compliance OK — ${pkgVer} (every segment <= 9; carry rule present in publish-update.mjs)`);
