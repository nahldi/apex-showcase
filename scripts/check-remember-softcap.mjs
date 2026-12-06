                                                                      
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8');
let failures = 0;
const fail = (message) => { console.error('check-remember-softcap: FAIL - ' + message); failures++; };
const need = (source, re, message) => { if (!re.test(source)) fail(message); };

const rememberStart = main.indexOf("if (name === 'remember')");
const memoryCoreStart = main.indexOf("if (name === 'memory_core')", rememberStart);
                                                                                
                                                                                     
                                                                                    
                                                                                       
                                           
const projectScopeStart = main.indexOf('const ws = readSessionWorkspaceDir(sessionId)', memoryCoreStart);
const memoryCoreEnd = main.indexOf("if (action === 'replace'", projectScopeStart);
const ipcStart = main.indexOf("ipcMain.handle('memoryCenter:coreEdit'");
const ipcEnd = main.indexOf("type MemoryKvDeleteAddress", ipcStart);
if (rememberStart < 0 || memoryCoreStart < 0 || projectScopeStart < 0 || memoryCoreEnd < 0 || ipcStart < 0 || ipcEnd < 0) {
  fail('could not isolate all three append paths');
}
const remember = main.slice(rememberStart, memoryCoreStart);
const memoryCore = main.slice(projectScopeStart, memoryCoreEnd);
const ipcAppend = main.slice(ipcStart, ipcEnd);

if (/if \(fact\.length > 900\) return ['"]error:/.test(remember)) fail('remember must not hard-error only because fact exceeds 900 chars');
if (/if \(text\.length > 900\) return ['"]error:/.test(memoryCore)) fail('memory_core append must not hard-error only because text exceeds 900 chars');
if (/if \(t\.length > 900\) return \{ ok: false/.test(ipcAppend)) fail('memoryCenter core append must not return ok:false only because text exceeds 900 chars');

need(remember, /factWasTrimmed\s*=\s*fact\.length\s*>\s*900/, 'remember must record whether the fact was trimmed');
need(remember, /fact\s*=\s*fact\.slice\(0,\s*897\)\s*\+\s*'…'/, 'remember must keep 897 chars plus ellipsis');
need(remember, /trimmed to 900/, 'remember success text must disclose trimming');

need(memoryCore, /textWasTrimmed\s*=\s*text\.length\s*>\s*900/, 'memory_core must record whether the entry was trimmed');
need(memoryCore, /text\s*=\s*text\.slice\(0,\s*897\)\s*\+\s*'…'/, 'memory_core must keep 897 chars plus ellipsis');
need(memoryCore, /trimmed to 900/, 'memory_core success text must disclose trimming');
{
  const trimAt = memoryCore.search(/text\s*=\s*text\.slice\(0,\s*897\)/);
  const secretAt = memoryCore.indexOf('looksSecret(text)');
  if (trimAt < 0 || secretAt < 0 || secretAt < trimAt) fail('memory_core secret check must run after truncation');
}

need(ipcAppend, /tWasTrimmed\s*=\s*t\.length\s*>\s*900/, 'memoryCenter append must record whether the entry was trimmed');
need(ipcAppend, /t\s*=\s*t\.slice\(0,\s*897\)\s*\+\s*'…'/, 'memoryCenter append must keep 897 chars plus ellipsis');
need(ipcAppend, /already:\s*!!res\.already,\s*trimmed:\s*tWasTrimmed/, 'memoryCenter success must return the trimmed flag');
{
  const trimAt = ipcAppend.search(/t\s*=\s*t\.slice\(0,\s*897\)/);
  const secretAt = ipcAppend.indexOf('looksSecret(t)');
  if (trimAt < 0 || secretAt < 0 || secretAt < trimAt) fail('memoryCenter secret check must run after truncation');
}

if (failures) process.exit(1);
console.log('check-remember-softcap: OK');
