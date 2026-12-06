import fs from 'node:fs';

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const manifest = readJson('package.json');
const lock = readJson('package-lock.json');
const lockedRoot = lock.packages?.[''] || {};

assert(manifest.dependencies?.['@monaco-editor/react'], '@monaco-editor/react must be a runtime dependency');
assert(manifest.dependencies?.['monaco-editor'], 'monaco-editor peer must be a runtime dependency');
assert(!manifest.optionalDependencies?.['monaco-editor'], 'monaco-editor must not be optional');
assert(
  lockedRoot.dependencies?.['monaco-editor'] === manifest.dependencies['monaco-editor'],
  'package-lock root must match the required monaco-editor version',
);
assert(!lockedRoot.optionalDependencies?.['monaco-editor'], 'package-lock must not mark monaco-editor optional');
assert(lock.packages?.['node_modules/monaco-editor'], 'package-lock must contain monaco-editor');

console.log('check-runtime-dependencies: OK');
