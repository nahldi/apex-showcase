#!/usr/bin/env node
                                                                              
                                                                            
                                                                          
                                                                                 
                                                                              
                                                                     
import fs from 'node:fs';

const f = 'src/components/BrowserPane.tsx';
const s = fs.readFileSync(f, 'utf8');
let failed = 0;
const ok = (m) => console.log('ok: ' + m);
const need = (cond, m) => { if (!cond) { console.error('FAIL: ' + m); failed++; } else ok(m); };

need(/allowpopups="true"/.test(s), 'AP-01 <webview> sets allowpopups="true" (string, survives React)');
need(!/allowpopups=\{/.test(s), 'AP-02 no allowpopups={...} form (boolean true is dropped by React 18)');
                                                                                  
const main = fs.readFileSync('electron/main.ts', 'utf8');
need(/setWindowOpenHandler/.test(main), 'AP-03 main process has a setWindowOpenHandler for popups');

if (failed) { console.error(`\ncheck-webview-allowpopups: ${failed} FAILED`); process.exit(1); }
console.log('\ncheck-webview-allowpopups: all checks passed');
