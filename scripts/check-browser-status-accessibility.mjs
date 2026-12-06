#!/usr/bin/env node
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:([A-Za-z]:))/, '$1')), '..');
const tmp = path.join(tmpdir(), `apex-browser-status-a11y-${process.pid}-${Date.now()}`);
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

async function loadPresentation() {
  const source = path.join(root, 'src', 'lib', 'browserStatusPresentation.ts');
  if (!existsSync(source)) throw new Error('src/lib/browserStatusPresentation.ts is missing');
  mkdirSync(tmp, { recursive: true });
  const outfile = path.join(tmp, 'presentation.mjs');
  await build({ entryPoints: [source], outfile, bundle: true, platform: 'node', format: 'esm', target: 'node22', logLevel: 'silent' });
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
}

function expectMutation(name, mutate, api) {
  let caught = false;
  try { mutate(api); } catch { caught = true; }
  if (!caught) failures.push(`${name} mutant escaped`);
}

try {
  const api = await loadPresentation();
  const summary = api.summarizeBrowserRouteProfiles([
    { profileId: 'default-shared', status: 'direct', countryCode: null, city: null },
    { profileId: 'agent-one', status: 'active', countryCode: 'US', city: 'Chicago' },
    { profileId: 'agent-two', status: 'blocked', countryCode: 'DE', city: 'Frankfurt' },
  ]);
  assert.deepEqual(summary, {
    label: '1 routed, 1 blocked',
    activeCount: 1,
    blockedCount: 1,
    exceptionCount: 2,
    defaultStatus: 'direct',
    tone: 'blocked',
  });
  const actions = ['back', 'forward', 'reload', 'stop', 'bookmark', 'downloads', 'extensions', 'route', 'close-tab'];
  for (const action of actions) {
    const label = api.browserActionAccessibleName(action);
    check(typeof label === 'string' && label.trim().length >= 3, `missing accessible name for ${action}`);
  }
  const sessionsBar = readFileSync(path.join(root, 'src', 'components', 'SessionsBar.tsx'), 'utf8');
  const browserPane = readFileSync(path.join(root, 'src', 'components', 'BrowserPane.tsx'), 'utf8');
  check(sessionsBar.includes('summarizeBrowserRouteProfiles'), 'SessionsBar does not use the all-profile route summary');
  check(browserPane.includes('browserActionAccessibleName'), 'BrowserPane does not use the shared accessible-name map');
  check(!/<button[^>]*title=\{?['"][^>]+>[\s\S]{0,80}<\/?(?:ArrowLeft|ArrowRight|RotateCw)\b/.test(browserPane), 'navigation action relies on title without aria-label');
  expectMutation('default-only-summary', (loaded) => {
    const bad = loaded.summarizeBrowserRouteProfiles([{ profileId: 'default-shared', status: 'direct' }]);
    assert.equal(bad.exceptionCount, 2);
  }, api);
  expectMutation('empty-label', (loaded) => assert.ok(loaded.browserActionAccessibleName('back') === ''), api);
} catch (error) {
  failures.push(error instanceof Error ? error.message : String(error));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`check-browser-status-accessibility: FAIL (${failures.length})`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log('check-browser-status-accessibility: PASS (all-profile route summary, 9 accessible actions, 2 mutants killed)');
