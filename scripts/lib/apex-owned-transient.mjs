import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = 'apex-owned-transient-root/v1';
const SIDECAR_SUFFIX = '.apex-owned-transient.json';

function normalized(value) {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function manifestPath(candidate) {
  const resolved = path.resolve(candidate);
  const basename = path.basename(resolved);
  if (!basename || basename === '.' || basename === '..') throw new Error('invalid Apex transient root');
  return path.join(path.dirname(resolved), `.${basename}${SIDECAR_SUFFIX}`);
}

export function writeApexTransientOwnershipManifest(candidate) {
  const resolved = path.resolve(candidate);
  const stat = fs.lstatSync(resolved);
  if ((!stat.isDirectory() && !stat.isFile()) || stat.isSymbolicLink()
      || normalized(fs.realpathSync.native(resolved)) !== normalized(resolved)) {
    throw new Error(`unsafe Apex transient root: ${resolved}`);
  }
  const manifest = manifestPath(resolved);
  const temp = `${manifest}.${process.pid}.${Date.now()}.tmp`;
  const value = {
    schema: SCHEMA,
    basename: path.basename(resolved),
    ownerPid: process.pid,
    createdAtMs: Date.now(),
    kind: stat.isFile() ? 'file' : 'directory',
  };
  fs.writeFileSync(temp, JSON.stringify(value), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  try {
    fs.renameSync(temp, manifest);
    return manifest;
  } catch (error) {
    try { fs.rmSync(temp, { force: true }); } catch {}
    throw error;
  }
}

export function removeApexTransientOwnershipManifest(candidate) {
  const resolved = path.resolve(candidate);
  if (fs.existsSync(resolved)) return false;
  const manifest = manifestPath(resolved);
  try {
    const stat = fs.lstatSync(manifest);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 4_096
        || normalized(fs.realpathSync.native(manifest)) !== normalized(manifest)) return false;
    const value = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    if (value?.schema !== SCHEMA || value?.basename !== path.basename(resolved)
        || value?.ownerPid !== process.pid) return false;
    fs.rmSync(manifest, { force: false });
    return true;
  } catch {
    return false;
  }
}
