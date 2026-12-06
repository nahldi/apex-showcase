                                                                                        
                                                                                      
                                                                                        
                                                                                       
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const uw = readFileSync(path.join(root, 'src/lib/usageWindows.ts'), 'utf8');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                                                                                        
need(/function usageWindowLabel\(key: string\): string \| null/.test(main), 'main.ts must define usageWindowLabel that returns null for non-plan windows');
need(/const label = usageWindowLabel\(key\);\s*\n\s*if \(!label\) continue;/.test(main), 'computeUsageWindowsLite must surface every window via usageWindowLabel (drop the hardcoded LABELS whitelist)');
need(/\(5h\|1d\|7d\|weekly\|monthly\)\$/.test(main), 'usageWindowLabel must recognize model-specific windows by their duration suffix');
need(/\^\(requests\|tokens\|input\[-_\]tokens\|output\[-_\]tokens\)/.test(main), 'usageWindowLabel must filter per-minute request/token limits as noise');

                                                                                
need(/export function usageWindowLabel\(key: string\): string/.test(uw), 'usageWindows.ts must export a usageWindowLabel helper');
need(/label: usageWindowLabel\(key\)/.test(uw), 'parseAnthropicRateLimitWindows must label windows via usageWindowLabel (so a model window reads "<Model> <window>")');

if (fails.length) {
  console.error('check-usage-window-generalization: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-usage-window-generalization: OK');
