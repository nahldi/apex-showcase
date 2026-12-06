import path from 'node:path';

export function ownedStagedRoot(updatesDir: string, candidate: unknown): string | null {
  const root = path.resolve(String(updatesDir || ''));
  const resolved = path.resolve(String(candidate || ''));
  const relative = path.relative(root, resolved);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
  const [owner] = relative.split(path.sep);
  if (!/^staged-[a-z0-9._-]+$/i.test(owner)) return null;
  return path.join(root, owner);
}

export function stagedRootsToPreserve(updatesDir: string, candidates: unknown[]): Set<string> {
  const roots = new Set<string>();
  for (const candidate of candidates) {
    const root = ownedStagedRoot(updatesDir, candidate);
    if (root) roots.add(process.platform === 'win32' ? root.toLowerCase() : root);
  }
  return roots;
}
