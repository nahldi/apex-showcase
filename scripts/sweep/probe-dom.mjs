#!/usr/bin/env node
                              
                                                                             
                                                                           
                                                                      
  
                                                 
                                                                                  

                                                                     

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.split('=').slice(1).join('=');
  const i = argv.indexOf(`--${name}`);
  if (i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--')) return argv[i + 1];
  return dflt;
};
const PORT = parseInt(arg('port', '9222'), 10);
const SEL = arg('sel', '');
const SHOT = arg('shot', '');

async function listTargets() {
  const res = await fetch(`http://localhost:${PORT}/json`, { signal: AbortSignal.timeout(4000) });
  return res.json();
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let id = 0;
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); } catch { return; }
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); }
    });
    ws.addEventListener('error', () => reject(new Error('websocket error')));
    ws.addEventListener('open', () => {
      const send = (method, params = {}) => new Promise((res, rej) => {
        const mid = ++id;
        const t = setTimeout(() => { pending.delete(mid); rej(new Error(`${method} timed out`)); }, 8000);
        pending.set(mid, (v) => { clearTimeout(t); res(v); });
        ws.send(JSON.stringify({ id: mid, method, params }));
      });
      resolve({ ws, send });
    });
  });
}

async function main() {
  const targets = await listTargets();
  console.log(`=== CDP targets on ${PORT} (${targets.length}) ===`);
  for (const t of targets) {
    console.log(`  [${t.type}] ${JSON.stringify(t.title)} url=${String(t.url).slice(0, 90)}`);
  }

  const pages = targets.filter((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!pages.length) { console.log('NO page target'); process.exit(2); }

  for (const page of pages) {
    console.log(`\n=== probing page ${JSON.stringify(page.title)} ===`);
    const { ws, send } = await connect(page.webSocketDebuggerUrl);
    await send('Runtime.enable');
    const evalJs = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r?.exceptionDetails) return `EVAL-EXCEPTION: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`;
      return r?.result?.value;
    };

    if (SHOT) {
      await send('Page.enable');
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      if (shot?.data) {
        const out = SHOT.endsWith('.png') ? SHOT : `${SHOT}.png`;
        (await import('fs')).writeFileSync(out, Buffer.from(shot.data, 'base64'));
        console.log('screenshot :', out);
      } else {
        console.log('screenshot : FAILED (no data)');
      }
    }

    console.log('url        :', await evalJs('location.href'));
    console.log('readyState :', await evalJs('document.readyState'));
    console.log('body nodes :', await evalJs('document.querySelectorAll("*").length'));
    console.log('#root      :', await evalJs('!!document.querySelector("#root")'));

    if (SEL) {
      console.log(`sel ${SEL} ->`, await evalJs(`document.querySelectorAll(${JSON.stringify(SEL)}).length`));
    }

    const labels = await evalJs(`
      Array.from(document.querySelectorAll('[aria-label]'))
        .map(e => e.getAttribute('aria-label'))
        .filter(Boolean)
        .slice(0, 400)
    `);
    console.log(`aria-labels (${Array.isArray(labels) ? labels.length : 0}):`);
    if (Array.isArray(labels)) for (const l of labels) console.log('   -', l);

    const titles = await evalJs(`
      Array.from(document.querySelectorAll('[title]'))
        .map(e => e.getAttribute('title'))
        .filter(Boolean).slice(0, 120)
    `);
    console.log(`titles (${Array.isArray(titles) ? titles.length : 0}):`, Array.isArray(titles) ? titles.join(' | ').slice(0, 1500) : titles);

    const btns = await evalJs(`
      Array.from(document.querySelectorAll('button'))
        .map(e => (e.textContent || '').trim())
        .filter(t => t && t.length < 40).slice(0, 150)
    `);
    console.log(`button texts (${Array.isArray(btns) ? btns.length : 0}):`, Array.isArray(btns) ? btns.join(' | ').slice(0, 1500) : btns);

    try { ws.close(); } catch {}
  }
}

main().catch((e) => { console.error('probe failed:', e.message); process.exit(1); });
