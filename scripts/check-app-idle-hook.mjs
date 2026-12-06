#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
const css = readFileSync(path.join(root, 'src/index.css'), 'utf8');
const failures = [];
const fail = (contract) => failures.push(contract);

const marker = '// Perf: pause the always-mounted trigger glow';
const start = app.indexOf(marker);
const end = start < 0 ? -1 : app.indexOf('}, [anySessionStreaming, runningWorkers]);', start);
const effect = start >= 0 && end >= 0
  ? app.slice(start, end + '}, [anySessionStreaming, runningWorkers]);'.length)
  : '';

if (!/document\.documentElement\.dataset\.appIdle\s*=/.test(effect)) {
  fail('C1 src/App.tsx must assign document.documentElement.dataset.appIdle');
}
if (!/dataset\.appIdle\s*=\s*!anySessionStreaming\s*&&\s*runningWorkers\s*===\s*0\s*\?\s*['"]true['"]\s*:\s*['"]false['"]/.test(effect)) {
  fail('C2 app-idle must derive from both anySessionStreaming and runningWorkers');
}
if (/\bset(?:Interval|Timeout)\s*\(/.test(effect)) {
  fail('C3 app-idle effect must be event-driven, never timer-polled');
}
if (!/\[data-app-idle=['"]true['"]\]\s+\.apex-trigger-glow/.test(css)) {
  fail("C4 src/index.css must keep [data-app-idle='true'] .apex-trigger-glow");
}

if (failures.length) {
  for (const failure of failures) console.error(`check-app-idle-hook: FAIL — ${failure}`);
  process.exit(1);
}
console.log('check-app-idle-hook: PASS');
