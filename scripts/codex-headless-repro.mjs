                                                                                
                                                                               
                                                                                 
                                                                                 
import { spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { captureProcessIdentity, killOwnedProcessTree } from './lib/owned-process.mjs';

const APPDATA = process.env.APPDATA || '';
const codexJs = path.join(APPDATA, 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js');

const MODEL = process.argv[2] || 'gpt-5.5';
const EFFORT = process.argv[3] || 'high';
const cwd = process.cwd();

console.log(`[repro] codexJs=${codexJs}`);
console.log(`[repro] model=${MODEL} effort=${EFFORT} cwd=${cwd}`);

                                                                                             
const child = spawn('node', [codexJs, 'app-server', '--listen', 'stdio://'], {
  cwd,
  stdio: ['pipe', 'pipe', 'pipe'],
  windowsHide: true,
});
const childIdentity = await captureProcessIdentity(child.pid);
if (!childIdentity) throw new Error('could not capture ownership of codex repro process');

let buffer = '';
let nextId = 1;
const pending = new Map();

function send(msg) {
  const line = JSON.stringify(msg) + '\n';
  child.stdin.write(line);
}
function rawRequest(method, params, timeoutMs = 30000) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(String(id)); reject(new Error(`${method} timed out`)); }, timeoutMs);
    pending.set(String(id), { resolve, reject, timer, method });
    send({ id, method, params });
  });
}

child.stdout.on('data', (d) => {
  buffer += d.toString('utf8');
  let idx;
  while ((idx = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { console.log('[stdout-nonjson]', line.slice(0, 200)); continue; }
    onMessage(msg);
  }
});
child.stderr.on('data', (d) => {
  for (const line of d.toString('utf8').split(/\r?\n/).filter(Boolean)) {
    let parsed; try { parsed = JSON.parse(line); } catch {}
    const m = parsed?.fields?.message || parsed?.message || line;
    console.log('[stderr]', String(m).slice(0, 300));
  }
});
child.on('exit', (code, sig) => { console.log(`[repro] app-server exited code=${code} sig=${sig}`); });

const notifications = [];
function onMessage(msg) {
                            
  if (msg.id !== undefined && pending.has(String(msg.id))) {
    const p = pending.get(String(msg.id));
    clearTimeout(p.timer);
    pending.delete(String(msg.id));
    if (msg.error) p.reject(new Error(msg.error?.message || JSON.stringify(msg.error)));
    else p.resolve(msg.result);
    return;
  }
                                                                      
  if (msg.id !== undefined && msg.method) {
    console.log('[server-request]', msg.method);
    if (msg.method.endsWith('/requestApproval')) { send({ id: msg.id, result: { decision: 'decline' } }); return; }
    if (msg.method === 'item/tool/requestUserInput') { send({ id: msg.id, result: { answers: {} } }); return; }
                                                                                  
    send({ id: msg.id, error: { message: `repro: unsupported server request ${msg.method}` } });
    return;
  }
  if (!msg.method) return;
                 
  notifications.push(msg.method);
  const params = msg.params || {};
  if (/turn|item|error|token/i.test(msg.method)) {
    console.log('[notify]', msg.method, JSON.stringify(params).slice(0, 240));
  }
}

async function main() {
  try {
    const init = await rawRequest('initialize', { clientInfo: { name: 'ApexRepro', version: '0.0.0' }, capabilities: { experimentalApi: true } }, 15000);
    console.log('[repro] initialize OK; codexHome=', init?.codexHome);
    send({ method: 'initialized' });

                                         
    try {
      const acct = await rawRequest('account/read', {}, 15000);
      console.log('[repro] account:', JSON.stringify(acct?.account ? { type: acct.account.type, email: acct.account.email, planType: acct.account.planType } : acct).slice(0, 300));
    } catch (e) { console.log('[repro] account/read ERROR:', e.message); }

                                                                                 
                                                                                             
    const baseParams = {
      model: MODEL,
      modelProvider: 'openai',
      serviceTier: null,
      cwd,
      approvalPolicy: 'never',
      approvalsReviewer: 'user',
      sandbox: 'read-only',
      developerInstructions: 'You are a headless repro worker. Reply with the single word OK.',
      personality: 'pragmatic',
    };
    console.log('[repro] thread/start ...');
    const started = await rawRequest('thread/start', { ...baseParams, ephemeral: false, sessionStartSource: 'startup', threadSource: 'user', dynamicTools: [] }, 45000);
    const threadId = String(started?.thread?.id || started?.id || '');
    console.log('[repro] thread/start OK; threadId=', threadId, 'modelProvider=', started?.thread?.modelProvider || started?.modelProvider);

    console.log('[repro] turn/start ...');
    const turn = await rawRequest('turn/start', {
      threadId,
      clientUserMessageId: `repro:${Date.now()}`,
      input: [{ type: 'text', text: 'Say OK.', text_elements: [] }],
      cwd,
      approvalPolicy: 'never',
      approvalsReviewer: 'user',
      sandboxPolicy: { type: 'readOnly', networkAccess: true },
      model: MODEL,
      effort: EFFORT,
      summary: 'concise',
      personality: 'pragmatic',
    }, 30000);
    console.log('[repro] turn/start OK; turnId=', turn?.turn?.id);

    const terminal = await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error('turn terminal notification timed out')), 60000);
      const timer = setInterval(() => {
        const hit = notifications.find((name) => /turn\/(completed|failed|aborted)/i.test(name));
        if (!hit) return;
        clearInterval(timer);
        clearTimeout(deadline);
        resolve(hit);
      }, 200);
    });
    if (!/turn\/completed/i.test(String(terminal))) throw new Error(`turn ended unsuccessfully: ${terminal}`);
    console.log('[repro] DONE. notifications seen:', [...new Set(notifications)].join(', '));
    console.log('[repro] RESULT: model', MODEL, 'completed a headless turn.');
  } catch (e) {
    console.error('[repro] FAILED at some step:', e.message);
    console.error('[repro] RESULT: this is the error a headless sub-agent would hit with model', MODEL, '.');
    process.exitCode = 1;
  } finally {
    for (const request of pending.values()) clearTimeout(request.timer);
    pending.clear();
    await killOwnedProcessTree(childIdentity);
  }
}
main();
