#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(path.join(root, 'src', 'components', 'SettingsPage.tsx'), 'utf8').replace(/\r\n/g, '\n');

const fail = (message) => {
  console.error(`check-settings-initial-tab-paint: FAIL - ${message}`);
  process.exit(1);
};

if (!/import\s*\{[^}]*\buseLayoutEffect\b[^}]*\}\s*from\s*['"]react['"]/.test(source)) {
  fail('SettingsPage must import useLayoutEffect for pre-paint target-tab synchronization');
}

const syncStart = source.indexOf('// Sync the tab to initialTab whenever:');
const syncEnd = source.indexOf('\n\n  useEffect(', syncStart);
if (syncStart < 0 || syncEnd < 0) {
  fail('initialTab synchronization block is missing');
}

const syncHookStart = source.lastIndexOf('  useLayoutEffect(', syncStart);
const syncBlock = source.slice(Math.max(0, syncHookStart), syncEnd);
if (!/useLayoutEffect\(\(\)\s*=>\s*\{/.test(syncBlock)) {
  fail('initialTab synchronization must run before paint');
}
if (!/setTab\(initialTab\)/.test(syncBlock)) {
  fail('initialTab synchronization no longer updates the active tab');
}

console.log('check-settings-initial-tab-paint: OK');
