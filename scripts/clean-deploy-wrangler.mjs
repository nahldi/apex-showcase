                                                                             
                                                                     
import fs from 'node:fs';
import path from 'node:path';

function fail(message) {
  console.error(`clean-deploy-wrangler: ${message}`);
  process.exit(2);
}

function argValue(name) {
  const direct = process.argv.find((arg) => arg.startsWith(`${name}=`));
  if (direct) return direct.slice(name.length + 1);
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const suppliedRoot = argValue('--root') || process.env.APEX_MOBILE_DEPLOY_DIR;
const confirmed = process.argv.includes('--yes');
if (!suppliedRoot) {
  fail('pass --root <deploy-web-directory> or set APEX_MOBILE_DEPLOY_DIR');
}

let deployRoot;
try {
  deployRoot = fs.realpathSync.native(path.resolve(suppliedRoot));
} catch (error) {
  fail(`deploy root is not a real directory: ${error instanceof Error ? error.message : String(error)}`);
}

for (const marker of ['.cachebust.json', 'index.html', 'app.js', 'sw.js']) {
  const markerPath = path.join(deployRoot, marker);
  if (!fs.statSync(markerPath, { throwIfNoEntry: false })?.isFile()) {
    fail(`deploy root is missing required marker ${marker}`);
  }
}

const target = path.join(deployRoot, '.wrangler');
const stat = fs.lstatSync(target, { throwIfNoEntry: false });
if (!stat) {
  console.log(`already clean: ${target}`);
  process.exit(0);
}
if (stat.isSymbolicLink()) fail('refusing a symlinked .wrangler target');

let canonicalTarget;
try {
  canonicalTarget = fs.realpathSync.native(target);
} catch (error) {
  fail(`cleanup target cannot be canonicalized: ${error instanceof Error ? error.message : String(error)}`);
}
const relative = path.relative(deployRoot, canonicalTarget);
if (relative !== '.wrangler' || path.isAbsolute(relative) || relative.startsWith(`..${path.sep}`)) {
  fail(`cleanup target escaped the deploy root: ${canonicalTarget}`);
}
if (!stat.isDirectory()) fail('refusing to recursively remove a non-directory .wrangler target');

if (!confirmed) {
  console.log(`dry run: would remove ${canonicalTarget}`);
  console.log('re-run with --yes after reviewing the resolved path');
  process.exit(0);
}

fs.rmSync(canonicalTarget, { recursive: true, force: false });
console.log(`removed ${canonicalTarget}`);
