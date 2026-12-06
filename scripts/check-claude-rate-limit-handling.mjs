import fs from 'node:fs';

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const main = fs.readFileSync('electron/main.ts', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

assert(/shouldFailFastClaudeRateLimit/.test(main), 'Claude stream path must classify exhausted subscription rate limits');
assert(/r\.status\s*===\s*429[\s\S]*shouldFailFastClaudeRateLimit\(r\.headers\)/.test(main), 'Claude fetch retry loop must fail fast on exhausted 429s');
assert(/anthropic-ratelimit-unified-7d-status/.test(main), 'Claude rate-limit handling must inspect the weekly unified status header');
assert(/retry-after/.test(main), 'Claude rate-limit handling must inspect retry-after');
assert(/"check:claude-rate-limit":\s*"node scripts\/check-claude-rate-limit-handling\.mjs"/.test(pkg), 'package.json must expose check:claude-rate-limit');

if (!process.exitCode) {
  console.log('Claude rate-limit handling contract OK');
}
