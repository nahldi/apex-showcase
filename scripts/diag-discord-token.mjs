                                                                               
                                                                               
                                                                              
                                                                               
                                                                               
                                                                        
                                                                       
                                                      
                                                    
                                  
                                                                                
                                                           
                                                   
import { app, BrowserWindow, session } from 'electron';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(__dirname, '..', 'electron', 'browserStealthPreload.cjs'), 'utf8');
                                                           
const START = '// --- Discord: keep the session logged in';
const END = 'const GL1 = globalThis.WebGLRenderingContext;';
const blockStart = SRC.indexOf(START);
const blockEnd = SRC.indexOf(END);
if (blockStart < 0 || blockEnd < 0 || blockEnd < blockStart) { console.log('FAIL: could not locate discord block in source'); app.exit(5); }
const DISCORD_BLOCK = SRC.slice(blockStart, blockEnd).trim();

const UD = path.join(os.tmpdir(), 'apex-discord-token-test-' + Date.now());
app.setPath('userData', UD);
const PAGE = '<!doctype html><html><head><meta charset=utf8><title>d</title></head><body>discord</body></html>';

                                                                                
const RUNNER = (code) => `(() => { const markNative = (f) => f; ${code} return true; })()`;

app.whenReady().then(async () => {
  const part = 'persist:discord-token-test';
  const sess = session.fromPartition(part);
  sess.protocol.handle('https', (req) => {
    const u = new URL(req.url);
    if (u.hostname === 'discord.com') return new Response(PAGE, { headers: { 'content-type': 'text/html' } });
    return new Response('nope', { status: 404 });
  });
  const win = new BrowserWindow({ show: false, webPreferences: { partition: part, contextIsolation: true, sandbox: false, nodeIntegration: false } });

  await win.loadURL('https://discord.com/');
  await new Promise((r) => setTimeout(r, 150));
  const origin = await win.webContents.executeJavaScript('location.origin');

                                                                                     
  await win.webContents.executeJavaScript(`window.localStorage.clear()`, true);
  await win.webContents.executeJavaScript(RUNNER(DISCORD_BLOCK), true);

  const res = await win.webContents.executeJavaScript(`(() => {
    const out = {}; const ls = window.localStorage;
    try {
      ls.setItem('token', 'TOKv1');
      out.shadowMirrored = ls.getItem('__cab_discord_token') === 'TOKv1';
      ls.removeItem('token');
      out.tokenSurvivesRemove = ls.getItem('token') === 'TOKv1';
      ls.setItem('other', 'x'); ls.removeItem('other');
      out.otherStillRemovable = ls.getItem('other') === null;
      ls.setItem('token', 'TOKv2'); ls.clear();
      out.tokenSurvivesClear = ls.getItem('token') === 'TOKv2';
      // Simulate Discord's hard delete bypassing our instance override, leave shadow.
      ls.setItem('__cab_discord_token', 'RESTORE_ME');
      Object.getPrototypeOf(ls).removeItem.call(ls, 'token');
      out.tokenHardRemoved = ls.getItem('token') === null;
    } catch (e) { out.error = e.name + ':' + e.message; }
    return out;
  })()`, true);

                                                                                  
  await win.webContents.executeJavaScript(RUNNER(DISCORD_BLOCK), true);
  const restore = await win.webContents.executeJavaScript(`window.localStorage.getItem('token')`, true);

                                                                                 
                                                                                      
  const logout = await win.webContents.executeJavaScript(`(async () => {
    const out = {}; const ls = window.localStorage;
    try {
      ls.setItem('token', 'LIVE'); // logged in, token persisted
      try { await fetch('https://discord.com/api/v9/auth/logout', { method: 'POST' }); } catch {}
      out.tokenClearedOnLogout = ls.getItem('token') === null;          // logout removed it
      ls.removeItem('token');                                           // now allowed (tombstoned)
      out.removeAllowedAfterLogout = ls.getItem('token') === null;
    } catch (e) { out.error = e.name + ':' + e.message; }
    return out;
  })()`, true);
                                                                        
  await win.webContents.executeJavaScript(RUNNER(DISCORD_BLOCK), true);
  const deadNotRestored = await win.webContents.executeJavaScript(`window.localStorage.getItem('token')`, true);
                                                               
  const reloginPersists = await win.webContents.executeJavaScript(`(() => {
    const ls = window.localStorage; ls.setItem('token', 'NEWLOGIN'); ls.removeItem('token');
    return ls.getItem('token');
  })()`, true);
  win.destroy();

  const pass = /discord\.com$/.test(new URL(origin).hostname)
    && res.shadowMirrored && res.tokenSurvivesRemove && res.otherStillRemovable
    && res.tokenSurvivesClear && res.tokenHardRemoved && restore === 'RESTORE_ME'
    && logout.tokenClearedOnLogout && logout.removeAllowedAfterLogout
    && deadNotRestored === null && reloginPersists === 'NEWLOGIN';
  console.log('origin:', origin);
  console.log(JSON.stringify(res, null, 2));
  console.log('restore-on-load token:', restore);
  console.log('logout:', JSON.stringify(logout), '| deadNotRestored:', deadNotRestored, '| reloginPersists:', reloginPersists);
  console.log(pass ? 'DISCORD TOKEN-KEEP PASS' : 'DISCORD TOKEN-KEEP FAIL');
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch {}
  app.exit(pass ? 0 : 1);
}).catch((e) => { console.error('ERR', e); app.exit(9); });
