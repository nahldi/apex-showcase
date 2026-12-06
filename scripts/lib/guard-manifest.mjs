                                                                                  
  
                                                                                
                                                                                 
                                                                                
                                                                                  
                                                                          
                      
  
                                                                              
                                                                            
                                                                                 
                                                                             
                                                                          

import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MANIFEST_SCHEMA = 'guard_manifest_v1';
const here = dirname(fileURLToPath(import.meta.url));
export const repoRoot = join(here, '..', '..');
export const manifestPath = join(repoRoot, 'scripts', 'guard-manifest.json');

                                                                             
export const REQUIRED_BOOTSTRAP_IDS = Object.freeze([
  'check:guard-root',
  'check:guard-runner-integrity',
  'check:guard-health',
]);

export function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

                                                                       
export function targetDigest(relativeTarget) {
  const abs = join(repoRoot, relativeTarget);
  if (!existsSync(abs)) return '';
  return sha256(readFileSync(abs, 'utf8').replace(/\r\n/g, '\n'));
}

   
                                                                              
                                                                                 
                                                                         
   
export function parseGuardCommand(command) {
  const value = String(command || '').trim();
                                                                         
                                                                              
                                                                            
  if (/[|&;><`$(){}]/.test(value)) return { ok: false, reason: 'shell metacharacters in guard command' };
                                                                              
                                                                                 
                                                                   
  const m = /^node\s+(scripts\/[A-Za-z0-9._-]+\.mjs)((?:\s+[A-Za-z0-9-][A-Za-z0-9._=-]*)*)$/
    .exec(value.replace(/\\/g, '/'));
  if (!m) return { ok: false, reason: `guard command is not a bare node script invocation: ${value.slice(0, 80)}` };
  return { ok: true, target: m[1], args: m[2].trim() };
}

                                                                   
export function readRegistry(pkgJsonText) {
  const scripts = JSON.parse(pkgJsonText).scripts || {};
  const entries = [];
  const problems = [];
  for (const [id, command] of Object.entries(scripts)) {
    if (!id.startsWith('check:')) continue;
    const parsed = parseGuardCommand(command);
    if (!parsed.ok) { problems.push(`${id}: ${parsed.reason}`); continue; }
    entries.push({ id, target: parsed.target, args: parsed.args || '' });
  }
  entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { entries, problems };
}

                                                                                    
export function computeManifestDigest(manifest) {
  const canonical = JSON.stringify({
    schemaVersion: manifest.schemaVersion,
    manifestId: manifest.manifestId,
    minimumIndependentTargets: manifest.minimumIndependentTargets,
    requiredBootstrapIds: [...(manifest.requiredBootstrapIds || [])].sort(),
    guards: [...(manifest.guards || [])]
      .map((g) => ({ id: g.id, target: g.target, args: g.args || '', targetDigest: g.targetDigest, proofClass: g.proofClass }))
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
  });
  return sha256(canonical);
}

export function loadManifest(text = readFileSync(manifestPath, 'utf8')) {
  const manifest = JSON.parse(text);
  const errors = [];
  if (manifest.schemaVersion !== MANIFEST_SCHEMA) errors.push(`schemaVersion must be ${MANIFEST_SCHEMA}`);
  if (!Array.isArray(manifest.guards) || manifest.guards.length === 0) errors.push('guards must be a non-empty array');
  if (!Number.isInteger(manifest.minimumIndependentTargets) || manifest.minimumIndependentTargets <= 0) {
    errors.push('minimumIndependentTargets must be a positive integer');
  }
  if (!Array.isArray(manifest.requiredBootstrapIds) || manifest.requiredBootstrapIds.length === 0) {
    errors.push('requiredBootstrapIds must be a non-empty array');
  }
  const seenIds = new Set();
  const seenTargets = new Set();
  for (const g of manifest.guards || []) {
    if (!g || typeof g.id !== 'string' || !g.id.startsWith('check:')) { errors.push(`bad guard id: ${JSON.stringify(g?.id)}`); continue; }
    if (seenIds.has(g.id)) errors.push(`duplicate guard id: ${g.id}`);
    seenIds.add(g.id);
    if (typeof g.target !== 'string' || !g.target.startsWith('scripts/')) errors.push(`${g.id}: bad target`);
                                                                                 
                                                                                 
                                                                             
    const invocation = `${g.target} ${g.args || ''}`.trim();
    if (seenTargets.has(invocation)) errors.push(`duplicate invocation shared by two ids: ${invocation}`);
    seenTargets.add(invocation);
    if (typeof g.targetDigest !== 'string' || g.targetDigest.length !== 64) errors.push(`${g.id}: bad targetDigest`);
  }
  const declared = manifest.manifestDigest;
  const actual = computeManifestDigest(manifest);
  if (declared !== actual) errors.push(`manifestDigest mismatch (declared ${String(declared).slice(0, 12)}, actual ${actual.slice(0, 12)})`);
  return { manifest, errors, digest: actual };
}

   
                                                                               
                                                                          
   
export function validateRegistryAgainstManifest(manifest, registry) {
  const failures = [];
  const byId = new Map(registry.entries.map((e) => [e.id, e]));

  for (const id of manifest.requiredBootstrapIds || []) {
    if (!byId.has(id)) failures.push(`required bootstrap guard is not registered: ${id}`);
  }
  for (const g of manifest.guards || []) {
    const live = byId.get(g.id);
    if (!live) { failures.push(`manifest guard is missing from the registry: ${g.id}`); continue; }
    if (live.target !== g.target) failures.push(`${g.id} points at ${live.target}, manifest requires ${g.target}`);
    if ((live.args || '') !== (g.args || '')) {
      failures.push(`${g.id} invocation args changed: '${live.args || ''}' vs manifest '${g.args || ''}'`);
    }
    const digest = targetDigest(g.target);
    if (!digest) failures.push(`${g.id}: target file is missing: ${g.target}`);
    else if (digest !== g.targetDigest) {
      failures.push(`${g.id}: target content changed (run \`npm run guards:manifest\` in the same reviewed change): ${g.target}`);
    }
  }
  if (registry.entries.length < manifest.minimumIndependentTargets) {
    failures.push(`registry has ${registry.entries.length} guards, manifest floor is ${manifest.minimumIndependentTargets}`);
  }
  return failures;
}

export function relFromRoot(p) {
  return relative(repoRoot, p).replace(/\\/g, '/');
}
