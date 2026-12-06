#!/usr/bin/env node
                                                                            
                                                                             
                                                                  
                                                                                    
                                                                                
                                                                                      

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let failures = 0;
const need = (cond, m) => { if (!cond) { console.error('FAIL:', m); failures++; } else console.log('  ok:', m); };

const score = read('scripts/ship-score.mjs');
need(/export function runShipScore/.test(score), 'SS-01 ship-score exports runShipScore');
for (const c of ['types', 'guards', 'tree', 'scratch', 'version']) {
  need(new RegExp(`['\\[]${c}['\\],]`).test(score), `SS-02 ship-score includes the ${c} check`);
}
need(/score === 1/.test(score), 'SS-02 ship-score requires a perfect 1.00 to pass');

const pub = read('scripts/publish-update.mjs');
need(/import \{ runShipScoreWithReceipt \} from '\.\/ship-score\.mjs'/.test(pub), 'SS-03 publish imports receipt-aware ship score');
need(/await runShipScoreWithReceipt\(\{[\s\S]{0,200}reviewedIndexTree/.test(pub), 'SS-03 publish calls the exact receipt-aware gate');
need(/if \(!scored\.ok\)[\s\S]{0,300}process\.exit\(1\)/.test(pub), 'SS-03 publish ABORTS when the score is not perfect');
need(/APEX_SKIP_SHIP_SCORE/.test(pub), 'SS-04 emergency override is env-gated (not default-on)');

if (failures === 0) console.log('check-ship-score: all checks passed');
process.exit(failures === 0 ? 0 : 1);
