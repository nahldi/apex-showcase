import fs from 'node:fs';
import path from 'node:path';

function lines(file) {
  return fs.readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const vantageRoot = path.resolve(process.env.VANTAGE_PROJECT_ROOT || path.join(process.cwd(), '..', 'tradingterm'));
if (!fs.existsSync(vantageRoot)) {
  if (process.env.APEX_RELEASE_VERIFY === '1') {
    throw new Error(`check-python-dependencies: VANTAGE project is required during release verification: ${vantageRoot}`);
  }
  console.log(`check-python-dependencies: skipped: VANTAGE project not present at ${vantageRoot}`);
  process.exit(0);
}
const backendRoot = path.join(vantageRoot, 'backend');
const runtime = lines(path.join(backendRoot, 'requirements.txt'));
const dev = lines(path.join(backendRoot, 'requirements-dev.txt'));
const lock = new Map(
  lines(path.join(backendRoot, 'requirements-lock.txt')).map((line) => {
    const split = line.indexOf('==');
    assert(split > 0, `lock entry must use an exact version: ${line}`);
    return [line.slice(0, split).toLowerCase(), line.slice(split + 2)];
  }),
);

assert(runtime[0] === '-c requirements-lock.txt', 'runtime requirements must load the lock constraints');
assert(!runtime.some((line) => /^pytest(?:=|>|<|~|$)/i.test(line)), 'pytest must not be a production requirement');
assert(dev.includes('-r requirements.txt'), 'dev requirements must include the runtime set');
assert(dev.some((line) => /^pytest==/i.test(line)), 'dev requirements must pin pytest');

for (const line of [...runtime.slice(1), ...dev.filter((item) => !item.startsWith('-r '))]) {
  const split = line.indexOf('==');
  assert(split > 0, `top-level requirement must use an exact version: ${line}`);
  const rawName = line.slice(0, split).replace(/\[.*\]$/, '').toLowerCase();
  const version = line.slice(split + 2);
  assert(lock.get(rawName) === version, `lock mismatch for ${rawName}`);
}

console.log('check-python-dependencies: OK');
