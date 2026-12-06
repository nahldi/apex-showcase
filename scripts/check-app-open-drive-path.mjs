                                                                                      
                                                                                 
                                                                                   
                                                                                   
                                                                                       
                                                                                   
                                                                          
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
const fail = (m) => { console.error(`check-app-open-drive-path: FAIL — ${m}`); process.exit(1); };

                                   
const start = src.indexOf('async function openNativeTarget(');
if (start === -1) fail('openNativeTarget not found in electron/main.ts');
const end = src.indexOf('\nfunction ', start + 10);
const body = src.slice(start, end === -1 ? start + 4000 : end);

                                                                    
if (!/isWindowsDrivePath/.test(body)) {
  fail('openNativeTarget must compute an isWindowsDrivePath guard so a "C:\\..." path is not parsed as a URL scheme');
}
const driveReMatch = body.match(/isWindowsDrivePath\s*=\s*(\/[^;]+\/)\.test\(target\)/);
if (!driveReMatch) fail('isWindowsDrivePath must be `/<regex>/.test(target)` deriving from the raw target');
if (!/const\s+schemeMatch\s*=\s*isWindowsDrivePath\s*\?\s*null\s*:/.test(body)) {
  fail('schemeMatch must be gated on isWindowsDrivePath (isWindowsDrivePath ? null : <scheme regex>.exec(target))');
}

                                                                                   
if (/const\s+schemeMatch\s*=\s*\/\^\(\[a-z\]\[a-z0-9\+\.\-\]\*\)\:\/i\.exec\(target\)\s*;/.test(body)) {
  fail('found the OLD unconditional `const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(target);` — the drive-path guard was reverted');
}

                                                                                
                                                                              
const sample = 'C:\\Users\\you\\Desktop\\projects\\x\\tool.exe';
let driveRe;
try { driveRe = eval(driveReMatch[1]); } catch { fail('could not evaluate the isWindowsDrivePath regex from source'); }
if (!(driveRe instanceof RegExp) || !driveRe.test(sample)) {
  fail(`the isWindowsDrivePath regex ${driveReMatch[1]} must match a real drive path (${sample})`);
}
if (driveRe.test('https://example.com') || driveRe.test('ms-settings:display')) {
  fail('the isWindowsDrivePath regex must NOT match real URL schemes (http/ms-settings)');
}
const schemeRe = /^([a-z][a-z0-9+.-]*):/i;
if (!schemeRe.test(sample)) {
  fail('sanity: the scheme regex should match the drive sample (proving the bug exists without the guard)');
}
                                              
if (!driveRe.test('C:/Users/x/tool.exe')) fail('the guard must also exclude forward-slash drive paths (C:/...)');

console.log('check-app-open-drive-path: OK (openNativeTarget excludes Windows drive paths from URL-scheme parsing; C:\\...\\.exe falls through to the file/launch branch; scheme regex still catches real schemes)');
