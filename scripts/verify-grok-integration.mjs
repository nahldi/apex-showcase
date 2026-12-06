                                                                                 
                                                                                  
                                                                                 
                                                                            
                                                                          
const PORT = process.argv[2] || '9333';

const list = await (await fetch(`http://localhost:${PORT}/json`)).json();
const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
if (!page) { console.error('FAIL: no page target'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const consoleErrors = [];
const send = (method, params = {}) => new Promise((resolve) => { const mid = ++id; pending.set(mid, resolve); ws.send(JSON.stringify({ id: mid, method, params })); });
await new Promise((r) => (ws.onopen = r));
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); }
  else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description || '').join(' '));
  else if (msg.method === 'Runtime.exceptionThrown') consoleErrors.push('EXC: ' + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || ''));
};
await send('Runtime.enable');
await send('Page.enable');
const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) return { __err: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  return r.result?.value;
};
await new Promise((r) => setTimeout(r, 1500));

const checks = [];
const ok = (name, cond, extra = '') => checks.push({ name, pass: !!cond, extra });

ok('renderer mounted', await evalJs('!!document.getElementById("root") && document.getElementById("root").children.length>0'));
ok('window.api.grok.realtimeStart present', await evalJs('typeof window.api?.grok?.realtimeStart === "function"'));
ok('window.api.grok.onRealtimeEvent present', await evalJs('typeof window.api?.grok?.onRealtimeEvent === "function"'));

                                                                                  
const grokReady = await evalJs(`(async () => {
  for (let i=0;i<40;i++){
    try { const st = await window.api.mcp.status(); const g = (st||[]).find(s=>/grok/i.test(s.name));
      if (g && g.running && g.ready) return { ok:true, tools:g.tools, name:g.name };
    } catch {}
    await new Promise(r=>setTimeout(r,1000));
  }
  try { const st = await window.api.mcp.status(); return { ok:false, status: JSON.stringify(st).slice(0,300) }; } catch(e){ return { ok:false, err:String(e) }; }
})()`);
ok('grok-mcp auto-started + ready', grokReady && grokReady.ok, grokReady && grokReady.ok ? `tools=${grokReady.tools}` : `status=${grokReady && (grokReady.status||grokReady.err)}`);

                                                               
if (grokReady && grokReady.ok) {
  const img = await evalJs(`(async () => {
    try {
      const r = await window.api.mcp.call('grok-mcp','generate_grok_image',{ prompt:'a tiny flat terracotta circle on dark charcoal, minimal', save_artifacts:true, resolution:'1k' });
      const t = (r && r.result && r.result.content && r.result.content[0] && r.result.content[0].text) || '';
      return { ok:!!r.ok, hasArtifact: /artifacts/.test(t) && /\\.(jpe?g|png|webp)/i.test(t), err:r&&r.error, sample:t.slice(0,160) };
    } catch(e){ return { ok:false, err:String(e) }; }
  })()`);
  ok('real image generated (artifact w/ image path)', img && img.ok && img.hasArtifact, img ? (img.err || img.sample || '') : 'no result');
}

                                                                                  
if (grokReady && grokReady.ok) {
  const rt = await evalJs(`new Promise((resolve)=>{
    let done=false; const events=[];
    const finish=(o)=>{ if(done) return; done=true; try{off&&off();}catch{} try{window.api.grok.realtimeStop();}catch{} resolve(Object.assign({events},o)); };
    let off=null;
    try { off = window.api.grok.onRealtimeEvent((ev)=>{ events.push(ev.type+(ev.state?(':'+ev.state):'')); if(ev.type==='state'&&ev.state==='live') finish({live:true}); else if(ev.type==='error') finish({live:false,error:ev.error}); }); } catch(e){ return resolve({live:false, subErr:String(e)}); }
    window.api.grok.realtimeStart().then(r=>{ if(!r||!r.ok) finish({live:false,startError:(r&&r.error)||'start failed'}); }).catch(e=>finish({live:false,startThrew:String(e)}));
    setTimeout(()=>finish({live:false,timeout:true}), 18000);
  })`);
  const rtwhy = rt ? (rt.startError ? `startErr:${rt.startError}` : rt.error ? `err:${rt.error}` : rt.timeout ? 'TIMEOUT' : rt.subErr ? `subErr:${rt.subErr}` : '') : 'no result';
  ok('realtime voice ws connected to xAI (state:live)', rt && rt.live, `events=[${(rt && rt.events || []).join(',')}] ${rtwhy}`);
}

                              
ok('Create pill mounted', await evalJs('!!document.querySelector(\'button[aria-label="Open Grok Create studio"]\')'));
await evalJs('(()=>{ const b=document.querySelector(\'button[aria-label="Open Grok Create studio"]\'); if(b) b.click(); return true; })()');
await new Promise((r) => setTimeout(r, 1200));
ok('Grok Create modal rendered', await evalJs('!!document.querySelector(\'[role=dialog]\') && /image|video|voice/i.test(document.body.innerText)'));

console.log('\n=== GROK INTEGRATION RUNTIME PROBE ===');
let failed = 0;
for (const c of checks) { console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.name}${c.extra ? '  (' + c.extra + ')' : ''}`); if (!c.pass) failed++; }
console.log(`\nConsole errors: ${consoleErrors.length}`);
for (const e of consoleErrors.slice(0, 12)) console.log('  warn ' + String(e).slice(0, 200));
ws.close();
console.log(`\n=== ${failed === 0 ? 'ALL PASS' : failed + ' FAILED'} ===`);
process.exit(failed === 0 ? 0 : 1);
