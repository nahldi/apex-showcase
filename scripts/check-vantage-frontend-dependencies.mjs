import fs from 'node:fs';
import path from 'node:path';

function read(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const vantageRoot = path.resolve(process.env.VANTAGE_PROJECT_ROOT || path.join(process.cwd(), '..', 'tradingterm'));
if (!fs.existsSync(vantageRoot)) {
  console.log(`check-vantage-frontend-dependencies: skipped: VANTAGE project not present at ${vantageRoot}`);
  process.exit(0);
}

const checks = [
  {
    root: path.join(vantageRoot, 'frontend'),
    buildOnly: ['@tailwindcss/vite', 'tailwindcss'],
  },
  {
    root: path.join(vantageRoot, 'site'),
    buildOnly: ['@vitejs/plugin-react', 'vite'],
  },
];

for (const { root, buildOnly } of checks) {
  const manifest = read(`${root}/package.json`);
  const packages = read(`${root}/package-lock.json`).packages || {};
  const locked = packages[''] || {};
  for (const name of buildOnly) {
    assert(!manifest.dependencies?.[name], `${root}: ${name} must not be a production dependency`);
    assert(manifest.devDependencies?.[name], `${root}: ${name} must be a development dependency`);
    assert(!locked.dependencies?.[name], `${root}: lock root still marks ${name} as production`);
    assert(
      locked.devDependencies?.[name] === manifest.devDependencies[name],
      `${root}: lock root must match ${name}`,
    );
    assert(packages[`node_modules/${name}`]?.dev === true, `${root}: ${name} package must be dev-only in the lock`);
  }
}

console.log('check-vantage-frontend-dependencies: OK');
