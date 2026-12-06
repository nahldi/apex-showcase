import fs from 'node:fs';
import path from 'node:path';
import { NtExecutable, NtExecutableResource, Resource } from 'resedit';

const SMOKE_EXECUTABLE = 'CabRuntimeProbe.exe';
const SMOKE_VERSION_IDENTITY = Object.freeze({
  CompanyName: 'CAB Runtime Probe',
  FileDescription: 'CAB Runtime Probe',
  InternalName: 'CabRuntimeProbe',
  OriginalFilename: SMOKE_EXECUTABLE,
  ProductName: 'CAB Runtime Probe',
});
const OWNER_FILE = '.apex-packaged-smoke-owned.json';
const MAX_TREE_ENTRIES = 10_000;
const MAX_TREE_BYTES = 4 * 1024 * 1024 * 1024;
const MAX_TREE_DEPTH = 64;

function isInside(parent, candidate) {
  const relative = path.relative(path.resolve(parent), path.resolve(candidate));
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function sameCanonicalPath(left, right) {
  const normalize = (value) => process.platform === 'win32'
    ? path.resolve(value).toLowerCase()
    : path.resolve(value);
  return normalize(left) === normalize(right);
}

function requirePlainDirectory(value, label) {
  const resolved = path.resolve(value);
  const info = fs.lstatSync(resolved);
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`${label} must be a plain directory: ${resolved}`);
  }
  const canonical = fs.realpathSync.native(resolved);
  if (!sameCanonicalPath(canonical, resolved)) {
    throw new Error(`${label} must have a canonical path without a reparse ancestor: ${resolved}`);
  }
  return resolved;
}

function requireSafeCreateParent(value, label) {
  let current = path.dirname(path.resolve(value));
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) throw new Error(`${label} has no existing parent`);
    current = parent;
  }
  requirePlainDirectory(current, `${label} existing parent`);
}

function copyOrLinkFile(source, destination) {
  try {
    fs.linkSync(source, destination);
  } catch (error) {
    if (!['EXDEV', 'EPERM', 'EACCES', 'EMLINK', 'ENOTSUP'].includes(String(error?.code || ''))) throw error;
    fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
  }
}

function readExecutableVersionInfo(executablePath) {
  const executable = NtExecutable.from(fs.readFileSync(executablePath));
  const resources = NtExecutableResource.from(executable);
  const versions = Resource.VersionInfo.fromEntries(resources.entries);
  if (versions.length !== 1) throw new Error('packaged smoke executable must carry one Windows version resource');
  const languages = versions[0].getAllLanguagesForStringValues();
  if (languages.length !== 1) throw new Error('packaged smoke executable must carry one Windows version language');
  return { executable, resources, version: versions[0], language: languages[0] };
}

export function readPackagedSmokeExecutableIdentity(executablePath) {
  const parsed = readExecutableVersionInfo(executablePath);
  const values = parsed.version.getStringValues(parsed.language);
  return Object.freeze(Object.fromEntries(Object.keys(SMOKE_VERSION_IDENTITY).map((key) => [key, values[key] || ''])));
}

function neutralizePackagedSmokeExecutableIdentity(executablePath) {
  const parsed = readExecutableVersionInfo(executablePath);
  parsed.version.setStringValues(parsed.language, SMOKE_VERSION_IDENTITY);
  parsed.version.outputToResourceEntries(parsed.resources.entries);
  parsed.resources.outputResource(parsed.executable);
  fs.writeFileSync(executablePath, Buffer.from(parsed.executable.generate()));
  const actual = readPackagedSmokeExecutableIdentity(executablePath);
  for (const [key, expected] of Object.entries(SMOKE_VERSION_IDENTITY)) {
    if (actual[key] !== expected) throw new Error(`packaged smoke executable identity rewrite failed: ${key}`);
  }
  return actual;
}

function removeTreeWithoutFollowingLinks(root) {
  let examined = 0;
  const visit = (current, depth) => {
    if (depth > MAX_TREE_DEPTH) throw new Error('packaged smoke cleanup exceeded its depth bound');
    const info = fs.lstatSync(current);
    examined += 1;
    if (examined > MAX_TREE_ENTRIES + 2) throw new Error('packaged smoke cleanup exceeded its entry bound');
    if (info.isSymbolicLink() || info.isFile()) {
      fs.unlinkSync(current);
      return;
    }
    if (!info.isDirectory()) throw new Error(`packaged smoke cleanup found an unsupported entry: ${current}`);
    for (const name of fs.readdirSync(current).sort()) visit(path.join(current, name), depth + 1);
    fs.rmdirSync(current);
  };
  visit(root, 0);
}

export function createPackagedSmokeLaunchTree({ artifactPath, launchRoot, sourceExecutableName = 'Apex.exe' }) {
  const artifactRoot = requirePlainDirectory(artifactPath, 'packaged artifact');
  const sourceExecutable = path.basename(String(sourceExecutableName || ''));
  if (!['Apex.exe', 'Apex Dev.exe'].includes(sourceExecutable)) {
    throw new Error(`packaged smoke source executable name is not approved: ${sourceExecutable}`);
  }
  const targetRoot = path.resolve(launchRoot);
  if (isInside(artifactRoot, targetRoot) || isInside(targetRoot, artifactRoot)) {
    throw new Error('packaged smoke launch root must be disjoint from the artifact');
  }
  if (fs.existsSync(targetRoot)) throw new Error(`packaged smoke launch root already exists: ${targetRoot}`);

  requireSafeCreateParent(targetRoot, 'packaged smoke launch root');
  fs.mkdirSync(path.dirname(targetRoot), { recursive: true });
  requirePlainDirectory(path.dirname(targetRoot), 'packaged smoke launch parent');
  fs.mkdirSync(targetRoot);
  requirePlainDirectory(targetRoot, 'packaged smoke launch root');
  const markerPath = path.join(targetRoot, OWNER_FILE);
  const receipt = Object.freeze({
    schemaVersion: 'packaged_smoke_launch_v1',
    artifactPath: artifactRoot,
    sourceExecutableName: sourceExecutable,
    launchRoot: targetRoot,
    executablePath: path.join(targetRoot, SMOKE_EXECUTABLE),
    markerPath,
  });
  fs.writeFileSync(markerPath, `${JSON.stringify(receipt)}\n`, { encoding: 'utf8', flag: 'wx' });

  let entries = 0;
  let bytes = 0;
  let foundExecutable = false;
  try {
    const pending = [{ source: artifactRoot, destination: targetRoot, relative: '', depth: 0 }];
    while (pending.length > 0) {
      const current = pending.pop();
      if (current.depth > MAX_TREE_DEPTH) throw new Error('packaged smoke source exceeded its depth bound');
      for (const name of fs.readdirSync(current.source).sort().reverse()) {
        const source = path.join(current.source, name);
        const relative = current.relative ? path.join(current.relative, name) : name;
        if (current.depth + 1 > MAX_TREE_DEPTH) {
          throw new Error('packaged smoke source exceeded its depth bound');
        }
        const info = fs.lstatSync(source);
        entries += 1;
        if (entries > MAX_TREE_ENTRIES) throw new Error('packaged smoke source exceeded its entry bound');
        if (info.isSymbolicLink()) throw new Error(`packaged smoke source contains a reparse entry: ${relative}`);
        if (info.isDirectory()) {
          const destination = path.join(targetRoot, relative);
          fs.mkdirSync(destination);
          pending.push({ source, destination, relative, depth: current.depth + 1 });
          continue;
        }
        if (!info.isFile()) throw new Error(`packaged smoke source contains an unsupported entry: ${relative}`);
        bytes += info.size;
        if (bytes > MAX_TREE_BYTES) throw new Error('packaged smoke source exceeded its byte bound');
        if (relative.toLowerCase() === sourceExecutable.toLowerCase()) {
          fs.copyFileSync(source, receipt.executablePath, fs.constants.COPYFILE_EXCL);
          foundExecutable = true;
        } else {
          copyOrLinkFile(source, path.join(targetRoot, relative));
        }
      }
    }
    if (!foundExecutable) throw new Error(`packaged smoke source is missing ${sourceExecutable}`);
    if (fs.existsSync(path.join(targetRoot, sourceExecutable))) {
      throw new Error('packaged smoke launch tree retained the production executable name');
    }
    const executableIdentity = neutralizePackagedSmokeExecutableIdentity(receipt.executablePath);
    return Object.freeze({ ...receipt, entries, bytes, executableIdentity });
  } catch (error) {
    try { removePackagedSmokeLaunchTree(receipt); } catch {}
    throw error;
  }
}

export function removePackagedSmokeLaunchTree(receipt) {
  if (!receipt || receipt.schemaVersion !== 'packaged_smoke_launch_v1') {
    throw new Error('packaged smoke cleanup receipt is invalid');
  }
  const launchRoot = requirePlainDirectory(receipt.launchRoot, 'packaged smoke launch root');
  const markerPath = path.resolve(receipt.markerPath);
  if (markerPath !== path.join(launchRoot, OWNER_FILE)) throw new Error('packaged smoke cleanup marker path is invalid');
  const markerInfo = fs.lstatSync(markerPath);
  if (!markerInfo.isFile() || markerInfo.isSymbolicLink()) throw new Error('packaged smoke cleanup marker is not plain');
  const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
  const markerSourceExecutable = String(marker.sourceExecutableName || 'Apex.exe');
  if (marker?.schemaVersion !== 'packaged_smoke_launch_v1'
    || path.resolve(marker.launchRoot) !== launchRoot
    || path.resolve(marker.artifactPath) !== path.resolve(receipt.artifactPath)
    || !['Apex.exe', 'Apex Dev.exe'].includes(markerSourceExecutable)
    || isInside(marker.artifactPath, launchRoot)
    || isInside(launchRoot, marker.artifactPath)) {
    throw new Error('packaged smoke cleanup ownership proof failed');
  }
  removeTreeWithoutFollowingLinks(launchRoot);
}

export function prunePackagedSmokeLaunchTrees(parentRoot) {
  const resolvedParent = path.resolve(parentRoot);
  if (!fs.existsSync(resolvedParent)) return Object.freeze({ removed: 0, skipped: 0 });
  requirePlainDirectory(resolvedParent, 'packaged smoke launch parent');
  const names = fs.readdirSync(resolvedParent).sort();
  if (names.length > 64) throw new Error('packaged smoke launch parent exceeds its child bound');
  let removed = 0;
  let skipped = 0;
  for (const name of names) {
    const candidate = path.join(resolvedParent, name);
    const info = fs.lstatSync(candidate);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      skipped += 1;
      continue;
    }
    const markerPath = path.join(candidate, OWNER_FILE);
    try {
      const markerInfo = fs.lstatSync(markerPath);
      if (!markerInfo.isFile() || markerInfo.isSymbolicLink()) throw new Error('marker is not plain');
      const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
      removePackagedSmokeLaunchTree({ ...marker, markerPath });
      removed += 1;
    } catch {
      skipped += 1;
    }
  }
  try { if (fs.readdirSync(resolvedParent).length === 0) fs.rmdirSync(resolvedParent); } catch {}
  return Object.freeze({ removed, skipped });
}
