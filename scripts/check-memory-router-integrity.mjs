import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROUTER_ENTRY = /^(\.apex\/memory\/[A-Za-z0-9._-]+\.md) — (\S.*) — READ WHEN (\S.*)$/;

function validate(root) {
  const memoryFile = path.join(root, '.apex', 'MEMORY.md');
  const topicDir = path.join(root, '.apex', 'memory');
  const topicNames = fs.existsSync(topicDir)
    ? fs.readdirSync(topicDir)
        .filter((name) => name.endsWith('.md') && fs.lstatSync(path.join(topicDir, name)).isFile())
        .sort()
    : [];
  if (!fs.existsSync(memoryFile)) {
    return topicNames.length === 0 ? [] : ['topic files exist but .apex/MEMORY.md is absent'];
  }
  const lines = fs.readFileSync(memoryFile, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const routerAt = lines.findIndex((line) => line.trim() === '## Router');
  if (routerAt < 0) return topicNames.length === 0 ? [] : ['topic files exist but ## Router is absent'];
  const errors = [];
  const nextHeading = lines.findIndex((line, index) => index > routerAt && /^##\s+/.test(line));
  if (nextHeading >= 0) errors.push('## Router must be the terminal section');
                                                                                 
                                                                                
  const routerLines = lines
    .slice(routerAt + 1, nextHeading < 0 ? lines.length : nextHeading)
    .filter((line) => line.trim().length > 0);
  const counts = new Map();
  for (const line of routerLines) {
    const match = line.match(ROUTER_ENTRY);
    if (!match) {
      errors.push(`invalid Router line: ${line}`);
      continue;
    }
    const target = match[1];
    counts.set(target, (counts.get(target) || 0) + 1);
    if (!fs.existsSync(path.join(root, ...target.split('/')))) errors.push(`Router target does not exist: ${target}`);
  }
  for (const name of topicNames) {
    const target = `.apex/memory/${name}`;
    const count = counts.get(target) || 0;
    if (count !== 1) errors.push(`${target} must be referenced exactly once; found ${count}`);
  }
  for (const [target, count] of counts) {
    if (count !== 1) errors.push(`${target} is referenced ${count} times`);
  }
  return [...new Set(errors)];
}

if (process.argv.includes('--probe-red')) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-memory-router-'));
  try {
    fs.mkdirSync(path.join(tmp, '.apex', 'memory'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.apex', 'MEMORY.md'), '# Project memory\n\n## Preferences\n- (2026-07-29) [preference] keep this above Router\n\n## Router\n.apex/memory/missing.md — missing target — READ WHEN testing\n');
    fs.writeFileSync(path.join(tmp, '.apex', 'memory', 'orphan.md'), '# Orphan\n');
    const errors = validate(tmp);
    if (errors.length === 0) {
      console.error('FAIL: stale/orphan router mutation escaped the integrity guard');
      process.exitCode = 2;
    } else {
      console.error('RED (expected): ' + errors.join('; '));
      process.exitCode = 1;
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
} else {
  const errors = validate(process.cwd());
  if (errors.length) {
    for (const error of errors) console.error('FAIL: ' + error);
    process.exitCode = 1;
  } else {
    console.log('PASS: memory Router and existing topic files are one-to-one');
  }
}
