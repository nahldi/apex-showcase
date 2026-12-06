                                                                               
                                                                                   
                                                                              
                                                                                 
                                                                                
                                                  
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';

                                                                               
                                                   
const outFile = path.join(os.tmpdir(), 'agentControl.test.' + Date.now() + '.mjs');
buildSync({ entryPoints: [path.resolve('electron/agentControl.ts')], outfile: outFile, format: 'esm', platform: 'node', bundle: false });
const { AgentControl } = await import(pathToFileURL(outFile).href);

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-agentctl-'));
const controlFile = path.join(userDataDir, 'agent-control.json');
const statuses = [];

const fakeWin = {
  isDestroyed: () => false,
  webContents: {
    executeJavaScript: async (js) => ({ echoedLen: js.length, ran: true }),
    capturePage: async () => ({ toPNG: () => Buffer.from('PNGDATA') }),
  },
};

const ac = new AgentControl({
  userDataDir,
  getWindow: () => fakeWin,
  getStateSummary: () => ({ sessions: [{ id: 's1', title: 'Test' }], activeSessionId: 's1' }),
  onStatus: (s) => statuses.push({ enabled: s.enabled, controlling: s.controlling, lastAction: s.lastAction }),
  log: () => {},
});

const assert = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exit(1); } else console.log('PASS:', msg); };

function req(port, token, method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const r = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...(token ? { 'x-apex-control-token': token } : {}) } }, (res) => {
      let buf = '';
      res.on('data', (c) => (buf += c));
      res.on('end', () => resolve({ status: res.statusCode, json: (() => { try { return JSON.parse(buf); } catch { return null; } })() }));
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

                    
assert(!ac.isEnabled(), 'OFF by default');
assert(!fs.existsSync(controlFile), 'no control file before enable');

            
const enabledTogether = await Promise.all([ac.enable(), ac.enable(), ac.enable()]);
const st = enabledTogether[0];
assert(st.enabled && st.port > 0, `enabled, listening on ${st.port}`);
assert(enabledTogether.every((item) => item.enabled && item.port === st.port), 'concurrent enables share one listener');
assert(fs.existsSync(controlFile), 'control file written');
const fileJson = JSON.parse(fs.readFileSync(controlFile, 'utf-8'));
assert(fileJson.port === st.port && typeof fileJson.token === 'string' && fileJson.token.length === 64, 'file has {port, token(64hex), pid}');
if (process.platform !== 'win32') {
  const mode = fs.statSync(controlFile).mode & 0o777;
  assert(mode === 0o600, `file mode 0600 (got ${mode.toString(8)})`);
} else console.log('SKIP: 0600 mode check (Windows ACL)');

const token = fileJson.token;
const port = st.port;

                       
const noAuth = await req(port, null, 'POST', '/eval', { js: '1+1' });
assert(noAuth.status === 401, '401 without token');

                     
const badAuth = await req(port, 'deadbeef', 'POST', '/eval', { js: '1+1' });
assert(badAuth.status === 401, '401 with wrong token');

                      
const ev = await req(port, token, 'POST', '/eval', { js: 'window.api?.something' });
assert(ev.status === 200 && ev.json.ok && ev.json.result?.ran === true, '/eval returns renderer result');

                 
const shot = await req(port, token, 'POST', '/screenshot', {});
assert(shot.status === 200 && shot.json.ok && shot.json.base64 === Buffer.from('PNGDATA').toString('base64'), '/screenshot returns base64 png');

                         
const click = await req(port, token, 'POST', '/input', { kind: 'click', selector: '#go' });
assert(click.status === 200 && click.json.ok, '/input click dispatched');
const type = await req(port, token, 'POST', '/input', { kind: 'type', text: 'hi', selector: '#box' });
assert(type.status === 200 && type.json.ok, '/input type dispatched');
const badKind = await req(port, token, 'POST', '/input', { kind: 'nope' });
assert(badKind.status === 400, '/input rejects bad kind');

            
const state = await req(port, token, 'GET', '/state', null);
assert(state.status === 200 && state.json.ok && state.json.activeSessionId === 's1' && state.json.sessions.length === 1, '/state returns summary');

                                                                  
assert(statuses.some((s) => s.controlling === true), 'controlling pulse emitted');
assert(statuses.some((s) => s.lastAction === 'Running a command'), 'lastAction label recorded');

                                        
await ac.disable();
assert(!ac.isEnabled(), 'disabled');
assert(!fs.existsSync(controlFile), 'control file removed on disable');
const afterClose = await req(port, token, 'POST', '/eval', { js: '1' }).then(() => 'up').catch(() => 'down');
assert(afterClose === 'down', 'server no longer listening after disable');

                                                                             
                                                                    
const toggled = await Promise.all([ac.enable(), ac.disable(), ac.enable()]);
const predecessorPort = toggled[0].port;
const finalPort = toggled[2].port;
assert(toggled[1].enabled === false, 'queued disable observes the disabled state');
assert(toggled[2].enabled === true && finalPort > 0, 'final queued enable owns a listener');
assert(predecessorPort !== finalPort, 'final enable uses a new listener generation');
const finalFile = JSON.parse(fs.readFileSync(controlFile, 'utf-8'));
assert(finalFile.port === finalPort, 'control file names the final listener only');
const predecessorClosed = await req(predecessorPort, finalFile.token, 'GET', '/state', null).then(() => 'up').catch(() => 'down');
assert(predecessorClosed === 'down', 'superseded listener is closed');
await ac.disable();

          
try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
console.log('\nALL AGENT-CONTROL RUNTIME CHECKS PASSED');
