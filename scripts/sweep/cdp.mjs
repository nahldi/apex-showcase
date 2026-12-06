                                                                        
  
                                                                                 
                                                                               
                                                         
  
                                                            
                                                                                         
                                                              
                                                                  
                                                                                      
                                                                                             
  
                                                                                 
                                                
import fs from 'node:fs';
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true) : d; };
const PORT = String(arg('port', '9333'));
const rest = []; for (let i = 0; i < argv.length; i++) { if (argv[i] === '--port') { i++; continue; } if (argv[i].startsWith('--')) continue; rest.push(argv[i]); }
const cmd = rest[0];
const cmdArg = rest.slice(1).join(' ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getPage() {
  for (let i = 0; i < 25; i++) {
    try {
      const list = await (await fetch(`http://localhost:${PORT}/json`, { signal: AbortSignal.timeout(2500) })).json();
      const p = list.find((t) => t.type === 'page' && (t.url.includes('index.html') || t.url.startsWith('file')));
      if (p) return p;
    } catch {              }
    await sleep(400);
  }
  throw new Error('no CDP page target on port ' + PORT);
}

async function main() {
  let ws;
  const pending = new Map();
  try {
  const page = await getPage();
  ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const consoleLines = []; const net = [];
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error('CDP websocket open timed out')); }, 8000);
    ws.onopen = () => { clearTimeout(timer); resolve(); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('ws error')); };
  });
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); }
    else if (msg.method === 'Runtime.consoleAPICalled') { consoleLines.push(`[${msg.params.type}] ` + (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 240)); }
    else if (msg.method === 'Runtime.exceptionThrown') { consoleLines.push('[exception] ' + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || '').slice(0, 300)); }
    else if (msg.method === 'Network.responseReceived') { net.push(`${msg.params.response.status} ${msg.params.type} ${msg.params.response.url.slice(0, 130)}`); }
  };
  const send = (method, params = {}, timeoutMs = 12000) => new Promise((resolve, reject) => {
    const mid = ++id;
    const timer = setTimeout(() => { pending.delete(mid); reject(new Error(`CDP ${method} timed out`)); }, timeoutMs);
    pending.set(mid, (value) => { clearTimeout(timer); resolve(value); });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  await send('Runtime.enable'); await send('Network.enable'); await send('Page.enable');
  const evalJs = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) return 'EVAL-EXCEPTION: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r?.result?.value; };

  let out;
  if (cmd === 'eval') out = await evalJs(cmdArg);
  else if (cmd === 'evalfile') out = await evalJs(fs.readFileSync(cmdArg, 'utf8'));                                                    
  else if (cmd === 'text') out = await evalJs('(document.body.innerText||"").slice(0,9000)');
  else if (cmd === 'html') out = await evalJs('document.documentElement.outerHTML.slice(0,24000)');
  else if (cmd === 'screenshot') { const r = await send('Page.captureScreenshot', { format: 'png' }); if (!r?.data) throw new Error('no screenshot data'); fs.writeFileSync(cmdArg || 'shot.png', Buffer.from(r.data, 'base64')); out = 'saved ' + (cmdArg || 'shot.png'); }
  else if (cmd === 'press') { const key = cmdArg; const codes = { Enter: 13, Escape: 27, Tab: 9 }; await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, windowsVirtualKeyCode: codes[key] || 0 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: codes[key] || 0 }); out = 'pressed ' + key; }
  else if (cmd === 'type') { await send('Input.insertText', { text: cmdArg }); out = 'typed ' + cmdArg.length + ' chars'; }
  else if (cmd === 'monitor') { const ms = Math.min(120000, Math.max(0, Number(cmdArg) || 6000)); await sleep(ms); out = `--- console (${consoleLines.length}) ---\n` + consoleLines.slice(-60).join('\n') + `\n--- network (${net.length}) ---\n` + net.slice(-40).join('\n'); }
  else if (cmd === 'wait') { await sleep(Number(cmdArg) || 1000); out = 'waited ' + (cmdArg || 1000); }
  else throw new Error('unknown cmd: ' + cmd + ' (eval|text|html|screenshot|press|type|monitor|wait)');

  console.log(typeof out === 'string' ? out : JSON.stringify(out, null, 2));
  } finally {
    for (const finish of pending.values()) {
      try { finish(undefined); } catch {}
    }
    pending.clear();
    try { ws?.close(); } catch {}
  }
}
main().catch((error) => {
  console.error('CDP-ERR', error?.message || error);
  process.exitCode = 1;
});
