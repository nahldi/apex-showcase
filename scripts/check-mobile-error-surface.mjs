                                                                       
                                                                            
                                                                                 
                                                                             
                                                                             
                                                                                 
                                                                                
                                                                    
                                                                               
                                                                               
import fs from 'node:fs';
import vm from 'node:vm';
const fail = (m) => { console.error('check-mobile-error-surface: FAIL - ' + m); process.exit(1); };
const need = (src, re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

const app = fs.readFileSync('mobile-portal/web/app.js', 'utf8');
const css = fs.readFileSync('mobile-portal/web/styles.css', 'utf8');

                                                                    
need(app, /relay\.on\('app\.error', \(f\) => \{[\s\S]{0,240}try \{ applyAppError\(f\); \} catch \(e\) \{\}\s*\}\);/,
  "relay must handle 'app.error' inside a try/catch (a bad frame must never break the dispatch path)");

                                                          
need(app, /function applyAppError\(f\)/, 'applyAppError(f) must exist');
need(app, /if \(!f \|\| typeof f !== 'object'\) return;/, 'applyAppError must drop malformed frames');
need(app, /const level = f\.level === 'error' \? 'error' : 'warn';/, "level must collapse to the 'warn'|'error' contract");
need(app, /f\.code\.trim\(\) : 'app_error';/, 'a missing code must fall back, never render blank');
need(app, /rawMsg \|\| 'The desktop app reported a problem\.'/, 'a missing message must fall back to friendly copy');
need(app, /_appErrRecent/, 'repeat episodes must be deduped (an episode can re-emit)');
need(app, /showAppErrorBanner\(err\);/, 'every accepted frame must render the banner');
need(app, /sessionId === state\.openId\) \{\s*\n\s*appendMessage\(\{ id: err\.id, role: 'app-error'/,
  'a frame naming the OPEN chat must additionally push an inline app-error row into that thread');
need(app, /renderThreadIncremental\(\);\s*\n\s*\}\s*\n\s*haptic\(\);/, 'the inline row must repaint via the incremental reconciler');

                                                                                    
need(app, /function showAppErrorBanner\(err\)/, 'showAppErrorBanner must exist');
need(app, /class: 'app-error-banner lvl-' \+ err\.level, role: 'alert'/, 'banner must be an ARIA alert carrying its severity class');
need(app, /appErrorLabel\(err\.code\)/, 'banner must surface the CODE (labelled)');
need(app, /'aeb-msg' \}, err\.message/, 'banner must surface the MESSAGE');
need(app, /'aria-label': 'Dismiss', onclick:/, 'banner must be dismissible');
need(app, /if \(err\.level === 'warn'\) setTimeout\(\(\) => dismissAppErrorBanner\(banner\), 8000\);/,
  'warnings must auto-retire; errors must persist until dismissed');
need(app, /while \(wrap\.children\.length >= 3\) wrap\.removeChild\(wrap\.firstChild\);/, 'the banner stack must stay shallow (max 3)');

                                                                        
need(app, /if \(m\.role === 'app-error'\) \{\s*\n\s*const node = el\('div', \{ class: 'msg app-error-msg' \}/,
  "messageNode must render role 'app-error' rows");
                                                                             
                                                                                
                                                                               
                                                                                 
                                                                                  
                                                             
function extractFn(source, signature) {
  const start = source.indexOf(signature);
  if (start < 0) return '';
  const open = source.indexOf('{', start + signature.length);
  if (open < 0) return '';
  let depth = 0, quote = '', escaped = false;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  return '';
}
function stableRowFailures(source) {
  const bad = [];
  const raw = extractFn(source, 'function messageNode(m)');
  if (!raw) return ['messageNode(m) must exist'];
                                                                    
  const fn = raw.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  const returns = [...fn.matchAll(/return\s+([^;]+);/g)]
    .map((hit) => ({ expr: hit[1].trim(), at: hit.index }))
    .filter((hit) => !/^(?:false|true|null|undefined)$/.test(hit.expr));
  if (returns.length < 3) bad.push('messageNode must keep its per-role row returns (found ' + returns.length + ')');
  for (const ret of returns) {
    if (/^[A-Za-z_$][\w$]*$/.test(ret.expr)) {
      const before = fn.slice(0, ret.at);
      const stamped = before.lastIndexOf(ret.expr + '._msg = m;');
      const created = Math.max(before.lastIndexOf('const ' + ret.expr + ' ='), before.lastIndexOf('let ' + ret.expr + ' ='));
      if (stamped < 0 || stamped < created) {
        bad.push('messageNode returns `' + ret.expr + '` without stamping ' + ret.expr
          + '._msg = m first - the incremental reconciler cannot treat it as a stable child');
      }
      continue;
    }
    const call = /^([A-Za-z_$][\w$]*)\s*\(/.exec(ret.expr);
    if (!call) { bad.push('messageNode returns an unrecognized expression `' + ret.expr + '` - cannot prove it carries ._msg'); continue; }
    const helper = extractFn(source, 'function ' + call[1] + '(');
    if (!helper || !/\._msg = m;/.test(helper)) {
      bad.push('messageNode delegates to ' + call[1] + '() but that helper never stamps ._msg on the node it returns');
    }
  }
  return bad;
}
for (const problem of stableRowFailures(app)) fail(problem);
                                                                           
need(extractFn(app, 'function messageNode(m)'), /if \(m\.role === 'app-error'\) \{[\s\S]{0,900}?node\._msg = m;[\s\S]{0,40}?return node;/,
  'the app-error row must carry ._msg so the incremental reconciler treats it as a stable child');
need(app, /if \(m\.role === 'app-error'\) \{ out\.level = m\.level; out\.code = m\.code; out\._closed = true; \}/,
  'normMsg must carry level+code through a cache restore');

                                                                      
need(css, /\.app-error-wrap \{\s*\n\s*position: fixed;\s*\n\s*top: calc\(var\(--safe-t\) \+ 8px\);/,
  'banner stack must respect the iOS safe area');
need(css, /pointer-events: none;/, 'the wrap must not block taps outside the banners (non-blocking)');
need(css, /\.app-error-banner\.lvl-error \{ border-left-color: var\(--danger\); \}/, 'error severity styling must exist');
need(css, /\.app-error-banner \{ animation: none; \}/, 'banner entrance must respect prefers-reduced-motion');
need(css, /\[data-theme='aether'\] \.app-error-banner \{/, 'the banner must restyle under the aether theme');
need(css, /\.app-error-inline \{/, 'inline in-thread row styles must exist');

                                                                        
class FakeNode {
  constructor(tag) { this.tag = tag; this.className = ''; this.children = []; this.attrs = {}; this.handlers = {}; this.text = ''; }
  appendChild(k) { this.children.push(k); return k; }
  removeChild(k) { this.children = this.children.filter((c) => c !== k); }
  get firstChild() { return this.children[0] || null; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(t, fn) { this.handlers[t] = fn; }
  get classList() { const self = this; return { add(c) { self.className += ' ' + c; } }; }
  get parentNode() { return this._parent || null; }
  remove() {}
  find(pred, acc = []) { if (pred(this)) acc.push(this); for (const c of this.children) { if (c instanceof FakeNode) c.find(pred, acc); } return acc; }
  allText() { let s = this.text; for (const c of this.children) if (c instanceof FakeNode) s += ' ' + c.allText(); return s; }
}
function fakeEl(tag, attrs = {}, ...kids) {
  const n = new FakeNode(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on') && typeof v === 'function') n.handlers[k.slice(2)] = v;
    else n.attrs[k] = v;
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    if (typeof kid === 'string') n.text += kid; else n.appendChild(kid);
  }
  return n;
}
                                                         
const start = app.indexOf('const APP_ERROR_LABELS');
const endMark = 'function dismissAppErrorBanner';
let end = app.indexOf(endMark);
if (start < 0 || end < 0) fail('could not slice the app.error block out of app.js');
end = app.indexOf('\n}', end);                                
const block = app.slice(start, end + 2);

const root = new FakeNode('root');
const timeouts = [];
const calls = { cache: 0, renderInc: 0, haptic: 0 };
const ctx = {
  root,
  el: fakeEl,
  $: (sel) => root.find((n) => n.className.split(/\s+/).includes(sel.replace(/^\./, '')))[0] || null,
  state: { screen: 'chat', openId: 's1', messages: [], sessions: [{ id: 's1', title: 'My chat' }] },
  appendMessage: (message) => { ctx.state.messages.push(message); return message; },
  cacheOpenMessages: () => calls.cache++,
  renderThreadIncremental: () => calls.renderInc++,
  haptic: () => calls.haptic++,
  setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); return timeouts.length; },
  Date, String, Number, Array, Object, Map, JSON, Math,
};
vm.runInNewContext(block + '\nglobalThis.__e = { applyAppError, appErrorLabel };', Object.assign(ctx, { globalThis: {} }), { filename: 'app-error-block.vm.js' });
const E = ctx.globalThis.__e;

                    
if (E.appErrorLabel('rate_limit') !== 'Rate limit') fail("VM: appErrorLabel('rate_limit') must read 'Rate limit'");
if (E.appErrorLabel('usage_cap') !== 'Usage cap') fail("VM: appErrorLabel('usage_cap') must read 'Usage cap'");

                                                                                          
E.applyAppError({ type: 'app.error', level: 'warn', code: 'rate_limit', message: 'Claude usage limit reached', sessionId: 's1', ts: Date.now() });
const wrap = ctx.$('.app-error-wrap');
if (!wrap) fail('VM: banner wrap must be created');
if (wrap.children.length !== 1) fail('VM: exactly one banner must render');
const banner = wrap.children[0];
if (!banner.className.includes('lvl-warn')) fail('VM: warn frame must carry lvl-warn');
if (!banner.allText().includes('Rate limit')) fail('VM: banner must show the code label');
if (!banner.allText().includes('Claude usage limit reached')) fail('VM: banner must show the message');
if (!banner.allText().includes('My chat')) fail('VM: banner must name the session it hit');
if (ctx.state.messages.length !== 1 || ctx.state.messages[0].role !== 'app-error') fail('VM: open-chat frame must push ONE inline app-error row');
if (calls.renderInc !== 1 || calls.cache !== 1) fail('VM: inline row must repaint + persist the thread');
if (!timeouts.some((t) => t.ms === 8000)) fail('VM: a warn banner must schedule its auto-retire');

                                                                             
E.applyAppError({ type: 'app.error', level: 'warn', code: 'rate_limit', message: 'Claude usage limit reached', sessionId: 's1', ts: Date.now() });
if (wrap.children.length !== 1 || ctx.state.messages.length !== 1) fail('VM: a re-emitted identical episode must be deduped');

                                                                                       
const beforeTimeouts = timeouts.length;
E.applyAppError({ type: 'app.error', level: 'error', code: 'provider_error', message: 'Anthropic API 529 overloaded', sessionId: 'other', ts: Date.now() });
if (wrap.children.length !== 2) fail('VM: a distinct error must add a second banner');
if (!wrap.children[1].className.includes('lvl-error')) fail('VM: error frame must carry lvl-error');
if (ctx.state.messages.length !== 1) fail('VM: a frame for another session must NOT inline into the open chat');
if (timeouts.length !== beforeTimeouts) fail('VM: an error banner must NOT auto-retire (dismiss only)');

                                                             
for (const bad of [null, undefined, 42, 'x', {}, { level: 'error' }, { code: 7, message: null }]) {
  try { E.applyAppError(bad); } catch (e) { fail('VM: malformed frame must never throw (' + JSON.stringify(bad) + ': ' + e.message + ')'); }
}
if (wrap.children.length > 5) fail('VM: malformed frames must not spam banners');

                                     
E.applyAppError({ level: 'error', code: 'auth', message: 'ChatGPT signed out', ts: Date.now() });
E.applyAppError({ level: 'error', code: 'usage_cap', message: 'Weekly cap hit', ts: Date.now() });
E.applyAppError({ level: 'error', code: 'provider_error', message: 'Grok 503', ts: Date.now() });
if (wrap.children.length > 3) fail('VM: the banner stack must cap at 3 (got ' + wrap.children.length + ')');

                                                                              
                                                                             
                                                                          
const rowMutations = [
  ['app-error row loses ._msg (rebuilt on every repaint)',
    app.replace(/(if \(m\.role === 'app-error'\) \{[\s\S]{0,900}?)node\._msg = m;/, '$1')],
  ['user row loses ._msg',
    app.replace(/(if \(m\.role === 'user'\) \{[\s\S]{0,1600}?)\n\s*node\._msg = m;/, '$1')],
  ['the shared-context delegation target stops stamping ._msg',
    app.replace(/(function sharedContextNode\(m, info\)[\s\S]{0,2400}?)\n\s*node\._msg = m;/, '$1')],
];
let rowSurvivors = 0;
for (const [name, mutated] of rowMutations) {
  if (mutated === app) { console.error('check-mobile-error-surface: FAIL - mutation probe did not apply: ' + name); rowSurvivors++; continue; }
  if (stableRowFailures(mutated).length === 0) {
    console.error('check-mobile-error-surface: FAIL - mutation survived: ' + name);
    rowSurvivors++;
  }
}
if (rowSurvivors) process.exit(1);

console.log('check-mobile-error-surface: PASS (' + rowMutations.length + '/' + rowMutations.length + ' stable-row mutations rejected)');
