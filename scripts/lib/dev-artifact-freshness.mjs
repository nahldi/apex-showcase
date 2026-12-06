import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  digestPublishIndexPaths,
  digestPublishStagePaths,
  selectPublishStagePaths,
  viteEnvironmentPaths,
} from './publish-inputs.mjs';

function trackedSourcePaths(projectRoot, options = {}) {
  const exec = options.exec || ((args) => execFileSync('git', args, {
    cwd: projectRoot,
    encoding: 'utf8',
    windowsHide: true,
    timeout: options.timeoutMs || 20_000,
    maxBuffer: 16 * 1024 * 1024,
  }));
  return String(exec(['ls-files', '--cached', '--others', '--exclude-standard', '-z']) || '')
    .split('\0')
    .filter(Boolean)
    .filter((relativePath) => fs.existsSync(path.join(projectRoot, relativePath)));
}

export function captureDevArtifactSourceBinding(projectRoot, options = {}) {
  const root = path.resolve(projectRoot);
  const mode = String(options.mode || 'production');
  const environment = options.environment || process.env;
  const sourcePaths = selectPublishStagePaths({
    stage: 'build',
    mode,
    trackedPaths: [
      ...(options.trackedPaths || trackedSourcePaths(root, options)),
      ...viteEnvironmentPaths({ root, mode }),
    ],
  });
  const sourceTree = digestPublishStagePaths({ root, paths: sourcePaths });
  const reviewedIndexTree = digestPublishIndexPaths({ root, paths: sourcePaths });
  const outputEnvironment = Object.fromEntries(Object.entries(environment)
    .filter(([name]) => name === 'NODE_ENV' || name === 'NODE_OPTIONS' || name === 'NODE_PATH' || name.startsWith('VITE_'))
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, value]) => [name, String(value || '')]));
  const environmentDigest = crypto.createHash('sha256')
    .update(JSON.stringify(outputEnvironment))
    .digest('hex');
  const runtimeDirtyDigest = crypto.createHash('sha256')
    .update(`${sourceTree}:${reviewedIndexTree}:${environmentDigest}`)
    .digest('hex');
  return Object.freeze({
    schemaVersion: 1,
    sourceTree,
    reviewedIndexTree,
    environmentDigest,
    runtimeDirtyDigest,
    sourcePathCount: sourcePaths.length,
  });
}

export function devArtifactMatchesCandidate(pointer, candidate) {
  const stored = pointer?.sourceBinding;
  return Boolean(
    stored?.schemaVersion === 1
    && candidate?.schemaVersion === 1
    && /^[0-9a-f]{64}$/i.test(String(stored.sourceTree || ''))
    && stored.sourceTree === candidate.sourceTree
    && stored.reviewedIndexTree === candidate.reviewedIndexTree
    && stored.environmentDigest === candidate.environmentDigest
    && stored.runtimeDirtyDigest === candidate.runtimeDirtyDigest
    && stored.sourcePathCount === candidate.sourcePathCount,
  );
}
