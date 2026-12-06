import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function run(root, ...args) {
  return spawnSync(process.execPath, ['scripts/clean-deploy-wrangler.mjs', '--root', root, ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 15_000,
  });
}

function makeDeployRoot(parent, name) {
  const root = path.join(parent, name);
  fs.mkdirSync(root, { recursive: true });
  for (const marker of ['.cachebust.json', 'index.html', 'app.js', 'sw.js']) {
    fs.writeFileSync(path.join(root, marker), marker === '.cachebust.json' ? '{}' : marker);
  }
  return root;
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-clean-deploy-'));
try {
  const deploy = makeDeployRoot(temp, 'web');
  const target = path.join(deploy, '.wrangler');
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'cache'), 'keep until confirmed');

  const dry = run(deploy);
  assert(dry.status === 0 && /dry run/.test(dry.stdout), 'default invocation must be a dry run');
  assert(fs.existsSync(target), 'dry run must preserve the cache directory');

  const confirmed = run(deploy, '--yes');
  assert(confirmed.status === 0, `confirmed cleanup failed: ${confirmed.stderr}`);
  assert(!fs.existsSync(target), 'confirmed cleanup must remove only .wrangler');
  assert(fs.existsSync(path.join(deploy, 'app.js')), 'confirmed cleanup must preserve deploy files');

  const outside = path.join(temp, 'outside-cache');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'sentinel'), 'must survive');
  let linkedFixture = false;
  try {
    fs.symlinkSync(outside, target, process.platform === 'win32' ? 'junction' : 'dir');
    linkedFixture = true;
  } catch (error) {
    throw new Error(`required reparse fixture could not be created: ${error.code || error.message}`);
  }
  assert(linkedFixture, 'required reparse fixture must exist');
  if (linkedFixture) {
    const linked = run(deploy, '--yes');
    assert(linked.status === 2, 'a linked cleanup target must be refused');
    assert(fs.existsSync(path.join(outside, 'sentinel')), 'linked target contents must survive');
    fs.unlinkSync(target);
  }

  const invalid = path.join(temp, 'not-a-deploy');
  fs.mkdirSync(path.join(invalid, '.wrangler'), { recursive: true });
  const refused = run(invalid, '--yes');
  assert(refused.status === 2, 'a root without deploy markers must be refused');
  assert(fs.existsSync(path.join(invalid, '.wrangler')), 'refused cleanup must preserve its target');

  const source = fs.readFileSync('scripts/clean-deploy-wrangler.mjs', 'utf8');
  assert(!/C:[\\/]Users[\\/]/i.test(source), 'cleanup helper must not contain a user-specific absolute path');
  assert(source.includes("relative !== '.wrangler'"), 'cleanup helper must pin the exact child path');
  assert(source.includes("process.argv.includes('--yes')"), 'cleanup helper must require explicit confirmation');

  console.log('check-clean-deploy-wrangler: OK');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
