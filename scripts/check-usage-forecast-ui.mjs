#!/usr/bin/env node
                                                                             
                                                                              
                                                   
                                                   
                                                              
                                                             
                                                              
                                                           
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const file = join(root, 'src', 'components', 'UsageStatsPanel.tsx');

let src;
try {
  src = readFileSync(file, 'utf8');
} catch (e) {
  console.error(`check:usage-forecast-ui FAIL — cannot read ${file}: ${e.message}`);
  process.exit(1);
}

const checks = [
  {
    name: 'calls window.api.usage.forecast()',
    ok: /window\.api\.usage\.forecast\(\)/.test(src),
  },
  {
    name: "renders a 'Limit forecast' section header",
    ok: /Limit forecast/.test(src),
  },
  {
    name: 'renders the forecast human summary label (f.label / forecast.label)',
                                                                        
                                                                            
    ok:
      /\{f\.label\}/.test(src) ||
      /forecast\.label/.test(src) ||
      (/const statusLabel =[\s\S]{0,400}\bf\.label\b/.test(src) && /\{statusLabel\}/.test(src)),
  },
  {
    name: 'warning style gated on willHitBeforeReset (danger token on the fill/label)',
    ok:
      /willHitBeforeReset/.test(src) &&
      /warn\s*\?\s*'bg-danger'/.test(src) &&
      /warn\s*\?\s*'text-danger'/.test(src),
  },
  {
    name: 'derives provider from the window key prefix (claude → Claude, codex/openai/gpt → ChatGPT)',
    ok:
      /startsWith\(\s*'claude'\s*\)/.test(src) &&
      /startsWith\(\s*'codex'\s*\)/.test(src) &&
      /'ChatGPT'/.test(src),
  },
];

let failed = 0;
for (const c of checks) {
  if (!c.ok) {
    failed++;
    console.error(`  FAIL: ${c.name}`);
  }
}

if (failed) {
  console.error(`check:usage-forecast-ui FAIL — ${failed}/${checks.length} assertion(s) failed in UsageStatsPanel.tsx`);
  process.exit(1);
}
console.log(`check:usage-forecast-ui OK — ${checks.length}/${checks.length} assertions pass`);
