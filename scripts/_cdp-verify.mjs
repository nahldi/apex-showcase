                                                                           
                                                                        
                                                                              
const PORT = process.argv[2] || '9333';

const list = await (await fetch(`http://localhost:${PORT}/json`, { signal: AbortSignal.timeout(3000) })).json();
const page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
if (!page) {
  console.error('FAIL: no page target found');
  process.exit(1);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const consoleErrors = [];
const send = (method, params = {}, timeoutMs = 8000) =>
  new Promise((resolve, reject) => {
    const mid = ++id;
    const timer = setTimeout(() => { pending.delete(mid); reject(new Error(`CDP ${method} timed out`)); }, timeoutMs);
    pending.set(mid, (value) => { clearTimeout(timer); resolve(value); });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

await new Promise((resolve, reject) => {
  const timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error('CDP websocket open timed out')); }, 8000);
  ws.onopen = () => { clearTimeout(timer); resolve(); };
  ws.onerror = () => { clearTimeout(timer); reject(new Error('CDP websocket failed')); };
});
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg.result);
    pending.delete(msg.id);
  } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description || '').join(' '));
  } else if (msg.method === 'Runtime.exceptionThrown') {
    consoleErrors.push('EXC: ' + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || ''));
  }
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

ok('renderer mounted (#root has children)', await evalJs('!!document.getElementById("root") && document.getElementById("root").children.length > 0'));
ok('window.api.workflow present', await evalJs('!!(window.api && window.api.workflow && window.api.workflow.onEvent)'));
ok('window.api.browserTabs.onBgTabs present', await evalJs('!!(window.api && window.api.browserTabs && window.api.browserTabs.onBgTabs)'));
                                                                                 
                                                                             
ok('workflow.recent() returns array', Array.isArray(await evalJs('window.api.workflow.recent()')));
ok('window.api.claude.steer present', await evalJs('!!(window.api && window.api.claude && typeof window.api.claude.steer === "function")'));
ok('window.api.claude.onSteer present', await evalJs('!!(window.api && window.api.claude && typeof window.api.claude.onSteer === "function")'));
ok('window.api.attachment.videoFrames present', await evalJs('!!(window.api && window.api.attachment && typeof window.api.attachment.videoFrames === "function")'));
ok('window.api.attachment.dataUrl present', await evalJs('!!(window.api && window.api.attachment && typeof window.api.attachment.dataUrl === "function")'));
ok('window.api.persona.get/set present', await evalJs('!!(window.api && window.api.persona && typeof window.api.persona.get === "function" && typeof window.api.persona.set === "function")'));
ok('window.api.claude.sideChat present (Ask side-chat)', await evalJs('!!(window.api && window.api.claude && typeof window.api.claude.sideChat === "function")'));
ok('persona.get() returns object', await evalJs('window.api.persona.get().then(r => r && typeof r === "object").catch(() => false)'));
ok('window.api.mobilePortal.get present', await evalJs('!!(window.api && window.api.mobilePortal && typeof window.api.mobilePortal.get === "function")'));
ok('window.api.mobilePortal.setEnabled present', await evalJs('!!(window.api && window.api.mobilePortal && typeof window.api.mobilePortal.setEnabled === "function")'));
ok('window.api.workflow.onSubagentDone present', await evalJs('!!(window.api && window.api.workflow && typeof window.api.workflow.onSubagentDone === "function")'));
ok('mobilePortal.get() returns object (status off)', await evalJs('window.api.mobilePortal.get().then(r => r && typeof r === "object").catch(() => false)'));
ok('Mobile portal button mounted', await evalJs('!!document.querySelector(\'button[aria-label="Mobile portal"]\')'));
ok('window.api.mobilePortal.signIn present (no device key)', await evalJs('!!(window.api && window.api.mobilePortal && typeof window.api.mobilePortal.signIn === "function" && typeof window.api.mobilePortal.signOut === "function")'));
ok('mobilePortal.get() has signedIn field', await evalJs('window.api.mobilePortal.get().then(r => r && ("signedIn" in r)).catch(() => false)'));
                                                             
ok('window.api.browser.downloads present', await evalJs('!!(window.api && window.api.browser && window.api.browser.downloads && typeof window.api.browser.downloads.list === "function" && typeof window.api.browser.downloads.onUpdate === "function")'));
ok('browser.downloads.list() returns array', Array.isArray(await evalJs('window.api.browser.downloads.list()')));
ok('window.api.workspace.revealItem present', await evalJs('!!(window.api && window.api.workspace && typeof window.api.workspace.revealItem === "function")'));
ok('window.api.workspace.walkFiles + searchInFiles present', await evalJs('!!(window.api && window.api.workspace && typeof window.api.workspace.walkFiles === "function" && typeof window.api.workspace.searchInFiles === "function")'));
ok('window.api.browser.permissions present', await evalJs('!!(window.api && window.api.browser && window.api.browser.permissions && typeof window.api.browser.permissions.onRequest === "function" && typeof window.api.browser.permissions.respond === "function")'));

const title = await evalJs('document.title');
ok('document.title is Apex Dev', title === 'Apex Dev', `got: ${title}`);
                                                                     
ok('body text rendered', (await evalJs('document.body.innerText.length')) > 0);

console.log('\n=== CDP RUNTIME PROBE ===');
let failed = 0;
for (const c of checks) {
  console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.name}${c.extra ? '  (' + c.extra + ')' : ''}`);
  if (!c.pass) failed++;
}
console.log(`\nConsole errors captured: ${consoleErrors.length}`);
for (const e of consoleErrors.slice(0, 15)) console.log('  ⚠ ' + String(e).slice(0, 200));
ws.close();
console.log(`\n=== ${failed === 0 ? 'ALL PASS' : failed + ' FAILED'} ===`);
process.exit(failed === 0 ? 0 : 1);
