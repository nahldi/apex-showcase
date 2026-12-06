                                                                               
                                                                                 
                                                                                   
                                                                                  
                                                                                 
                                                                                 
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:crash-resilience FAIL: ' + m); process.exit(1); };
const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8');

                                                                         
if (!/const crashLogFile = path\.join\(userDataDir, 'crash\.log'\)/.test(main)) fail('must write a persistent crash.log under userData');
if (!/function recordCrash\(kind: string, detail: string\)/.test(main)) fail('must have a recordCrash(kind, detail) helper');
if (!/256 \* 1024/.test(main) || !/128 \* 1024/.test(main)) fail('crash.log must be bounded (truncate when it grows too large)');

                                                                           
if (!/process\.on\('uncaughtException'/.test(main)) fail('must register process.on(uncaughtException)');
if (!/process\.on\('unhandledRejection'/.test(main)) fail('must register process.on(unhandledRejection)');
if (!/app\.on\('child-process-gone'/.test(main)) fail('must log child-process-gone (GPU/utility deaths)');
                                                                                         
const ue = (main.match(/process\.on\('uncaughtException',[\s\S]{0,240}?\}\);/) || [''])[0];
if (/process\.exit|throw /.test(ue)) fail('uncaughtException handler must not exit/rethrow (log + keep running)');

                                                                                
if (!/win\.webContents\.on\('render-process-gone'/.test(main)) fail('main window must handle render-process-gone');
const rpg = (main.match(/win\.webContents\.on\('render-process-gone',[\s\S]{0,1600}?\}\);/) || [''])[0];
if (!/win\.reload\(\)/.test(rpg)) fail('render-process-gone recovery must reload the window');
if (!/rendererReloads/.test(rpg)) fail('render-process-gone reload must be bounded (no reload storm)');
if (!/recordCrash\(/.test(rpg)) fail('render-process-gone must record the crash to the breadcrumb log');

                                                          
const DASH = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH.test(fs.readFileSync(path.join(root, 'scripts/check-crash-resilience.mjs'), 'utf8'))) fail('this guard contains an em/en dash');

console.log('check:crash-resilience OK');
