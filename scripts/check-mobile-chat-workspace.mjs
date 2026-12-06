#!/usr/bin/env node
   
                              
  
                                                                           
                                                                                
  
                                                                        
                                                                                 
                                                                                   
                                                                                   
                                                  
                                                                                 
                                                                                   
                                                                                   
                                                               
                                                                              
                                                                                    
                                   
                                                                                
                                                                                    
                                                                                   
  
                                                    
                                                                         
                     
   
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const APP_PATH = path.join(ROOT, 'mobile-portal', 'web', 'app.js');
const CSS_PATH = path.join(ROOT, 'mobile-portal', 'web', 'styles.css');

                                                                                

                                                                         
function braceBlock(src, from) {
  let i = src.indexOf('{', from);
  if (i < 0) return '';
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (c === '\\') { escaped = true; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '/' && src[j + 1] === '/') { const nl = src.indexOf('\n', j); j = nl < 0 ? src.length : nl; continue; }
    if (c === '/' && src[j + 1] === '*') { const e = src.indexOf('*/', j); j = e < 0 ? src.length : e + 1; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(from, j + 1); }
  }
  return '';
}

                                                                               
                                                                                  
                                                              
function fnSrc(src, name) {
  const sig = 'function ' + name + '(';
  const at = src.indexOf(sig);
  if (at < 0) return '';
  let depth = 0;
  let quote = null;
  let escaped = false;
  let bodyAt = -1;
  for (let j = at + sig.length - 1; j < src.length; j++) {
    const c = src[j];
    if (quote) {
      if (escaped) { escaped = false; continue; }
      if (c === '\\') { escaped = true; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (depth === 0) { bodyAt = j + 1; break; } }
  }
  if (bodyAt < 0) return '';
  const body = braceBlock(src, bodyAt);
  if (!body) return '';
  return src.slice(at, bodyAt) + body;
}

                                                                       
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

function objSrc(src, header) {
  const at = src.indexOf(header);
  if (at < 0) return '';
  return braceBlock(src, at);
}

                                                                                 
                                                                                  

function makeDom() {
  class FakeText {
    constructor(data) { this.nodeType = 3; this._text = String(data); this.childNodes = []; }
    get textContent() { return this._text; }
    set textContent(v) { this._text = String(v); }
  }
  class FakeEl {
    constructor(tag) {
      this.nodeType = 1;
      this.tagName = String(tag).toUpperCase();
      this.className = '';
      this.attrs = Object.create(null);
      this.childNodes = [];
      this.listeners = Object.create(null);
      this._text = null;
      this._html = '';
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    removeAttribute(k) { delete this.attrs[k]; }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
    appendChild(n) { this._text = null; this.childNodes.push(n); return n; }
    get innerHTML() { return this._html; }
    set innerHTML(v) { this._html = String(v); this.childNodes = []; this._text = null; }
    get textContent() {
      if (this._text != null) return this._text;
      return this.childNodes.map((c) => c.textContent).join('');
    }
    set textContent(v) { this._text = String(v); this.childNodes = []; }
  }
  const document = {
    createElement: (t) => new FakeEl(t),
    createTextNode: (d) => new FakeText(d),
  };
  return { document, FakeEl, FakeText };
}

function walk(node, out = []) {
  if (!node || !node.childNodes) return out;
  for (const c of node.childNodes) { out.push(c); walk(c, out); }
  return out;
}
function byClass(node, cls) {
  return walk(node).filter((n) => typeof n.className === 'string' && n.className.split(/\s+/).includes(cls));
}
function fire(node, type) {
  const fns = (node.listeners && node.listeners[type]) || [];
  const ev = { type, currentTarget: node, target: node, stopPropagation() {}, preventDefault() {} };
  for (const fn of fns) fn(ev);
  return fns.length;
}

                                                                                 

const GLOBAL_CALLEES = new Set([
  'Number', 'String', 'Boolean', 'Array', 'Object', 'Date', 'Math', 'JSON', 'Set', 'Map', 'Error',
  'parseInt', 'parseFloat', 'isNaN', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
  'requestAnimationFrame', 'encodeURIComponent', 'decodeURIComponent', 'Promise', 'RegExp', 'Symbol',
]);
const CALL_KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'function', 'new', 'else', 'do',
  'await', 'yield', 'delete', 'void', 'in', 'of', 'case', 'throw',
]);

function definedInBundle(app, name) {
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');                                    
  const pats = [
    new RegExp('function\\s+' + n + '\\s*\\('),
    new RegExp('(?:const|let|var)\\s+' + n + '\\s*='),
    new RegExp('class\\s+' + n + '\\b'),
  ];
  return pats.some((re) => re.test(app));
}

                                                                                    
function undefinedCallees(app, sources) {
  const missing = [];
  const seen = new Set();
  for (const raw of sources) {
    const src = stripComments(raw);
                                                                             
    const local = new Set();
    for (const m of src.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g)) local.add(m[1]);
    for (const m of src.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)) local.add(m[1]);
    for (const m of src.matchAll(/(^|[^.\w$'"`])([A-Za-z_$][\w$]*)\s*\(/g)) {
      const name = m[2];
      if (CALL_KEYWORDS.has(name) || GLOBAL_CALLEES.has(name) || local.has(name)) continue;
      if (seen.has(name)) continue;
      seen.add(name);
      if (!definedInBundle(app, name)) missing.push(name);
    }
  }
  return missing;
}

function runChecks(app, css) {
  const failures = [];
  const fail = (m) => failures.push(m);

                                                               
  const nodeFn = fnSrc(app, 'chatWorkspaceNode');
  const fillFn = fnSrc(app, 'fillChatWorkspace');
  if (!nodeFn) fail('chatWorkspaceNode() is not defined in app.js (the chat view has no workspace affordance)');
  if (!fillFn) fail('fillChatWorkspace() is not defined in app.js');

  const hdrAt = app.indexOf("el('div', { class: 'hdr hdr-chat' }");
  if (hdrAt < 0) fail("could not locate the chat header builder (el('div', { class: 'hdr hdr-chat' }))");
  else {
    const hdrBlock = app.slice(hdrAt, hdrAt + 2600);
    if (!/chatWorkspaceNode\s*\(/.test(hdrBlock)) fail('the hdr-chat header does not mount chatWorkspaceNode() (no in-chat workspace affordance)');
  }

                                                                           
  const chipsFn = fnSrc(app, 'updateChatHeaderChips');
  if (!chipsFn) fail('updateChatHeaderChips() is not defined');
  else if (!/fillChatWorkspace\s*\(/.test(chipsFn)) {
    fail('updateChatHeaderChips() does not refresh the workspace chip (it would go stale until a reload)');
  }

                                                                   
  if (!/f\.workspaceDir\s*!=\s*null\)\s*s\.workspaceDir\s*=\s*f\.workspaceDir/.test(app)) {
    fail('session.updated does not apply f.workspaceDir to the session (chip cannot be live-correct)');
  }
  if (!/f\.workspaceDir[\s\S]{0,220}?updateChatHeaderChips\s*\(/.test(app)) {
    fail('a workspaceDir session.updated does not trigger updateChatHeaderChips() for the open chat');
  }

                                                                     
  for (const src of [nodeFn, fillFn]) {
    if (!src) continue;
    for (const m of src.matchAll(/ICON\.[A-Za-z_$][\w$]*/g)) {
      const before = src.slice(Math.max(0, m.index - 26), m.index);
      if (!/html\s*:\s*$/.test(before)) {
        fail('an ICON svg is passed as an el() CHILD instead of via html: (renders as escaped markup on the phone): ' + m[0]);
      }
    }
  }

                                                     
  for (const [label, src] of [['chatWorkspaceNode', nodeFn], ['fillChatWorkspace', fillFn]]) {
    if (src && src.includes('\t')) fail('tab character in ' + label + ' (this file indents with spaces)');
  }

                                                                          
  const missing = undefinedCallees(app, [nodeFn, fillFn].filter(Boolean));
  if (missing.length) fail('new chat-workspace code calls undefined function(s): ' + missing.join(', '));

                                                                              
  if (!/\.chat-ws-chip\s*\{/.test(css)) fail('styles.css has no .chat-ws-chip rule');
  else {
                                                                                   
                                                                               
    const chipCss = braceBlock(css, css.indexOf('.chat-ws-chip'));
    const mh = /min-height:\s*(\d+(?:\.\d+)?)px/.exec(chipCss);
    const painted = mh ? Number(mh[1]) : 0;
    let grow = 0;
    const afterAt = css.indexOf('.chat-ws-chip::after');
    if (afterAt >= 0) {
      const afterCss = braceBlock(css, afterAt);
      const inset = /inset:\s*(-?\d+(?:\.\d+)?)px/.exec(afterCss);
      if (inset && Number(inset[1]) < 0) grow = Math.abs(Number(inset[1])) * 2;
    }
    if (painted + grow < 44) {
      fail('.chat-ws-chip effective hit target is ' + (painted + grow) + 'px, under the 44px iOS minimum');
    }
  }
  if (!/\.chat-ws-chip:focus-visible|\.chat-ws:focus-visible/.test(css) && !/button:focus-visible/.test(css)) {
    fail('no focus-visible ring covers the workspace chip');
  }

                                                                       
  if (!fillFn || !nodeFn) return failures;

                                                                                  
  const elFn = fnSrc(app, 'el');
  const baseFn = fnSrc(app, 'baseName');
  const iconObj = objSrc(app, 'const ICON = {');
  if (!elFn) fail('could not extract el() for the executable check');
  if (!baseFn) fail('could not extract baseName() for the executable check');
  if (!iconObj) fail('could not extract the ICON table for the executable check');
  if (!elFn || !baseFn || !iconObj) return failures;

  const dom = makeDom();
  const copied = [];
  let haptics = 0;
  const sandbox = {
    document: dom.document,
    console,
    state: { openId: 's1', sessions: [], screen: 'chat', chatWsOpen: false },
    haptic: () => { haptics++; },
    copyToClipboard: (text, btn) => { copied.push({ text, btn: !!btn }); },
    showToast: () => {},
    $: () => null,
    out: {},
  };
  vm.createContext(sandbox);
  const preamble = 'const TRUSTED_HTML = new Set();\n'
    + 'function trustedMarkup(h) { return { __trustedHTML: h }; }\n'
    + iconObj + ';\n'
    + 'for (const k in ICON) TRUSTED_HTML.add(ICON[k]);\n';
  const exportLine = '\nout.el = el; out.fill = fillChatWorkspace; out.node = chatWorkspaceNode;\n';
  try {
    vm.runInContext(preamble + elFn + '\n' + baseFn + '\n' + nodeFn + '\n' + fillFn + exportLine, sandbox, { timeout: 5000 });
  } catch (e) {
    fail('the new chat-workspace code threw while loading: ' + (e && e.message ? e.message : String(e)));
    return failures;
  }

  const FULL = 'C:\\Users\\you\\Desktop\\projects\\apex';
  const BASE = 'claudeappbeter';

                                                        
  for (const meta of [{ id: 's1' }, { id: 's1', workspaceDir: '' }, { id: 's1', workspaceDir: '   ' }]) {
    sandbox.state.chatWsOpen = false;
    let host;
    try { host = sandbox.out.node(meta); } catch (e) { fail('chatWorkspaceNode threw for an empty workspace: ' + e.message); break; }
    const chips = byClass(host, 'chat-ws-chip');
    if (chips.length) fail('a session with no workspaceDir still rendered a chip (' + JSON.stringify(meta.workspaceDir || null) + ')');
    if ((host.textContent || '').trim()) fail('a session with no workspaceDir rendered placeholder text: ' + JSON.stringify(host.textContent));
  }

                                                                                
  sandbox.state.chatWsOpen = false;
  const meta = { id: 's1', workspaceDir: FULL };
  const host = sandbox.out.node(meta);
  const chip = byClass(host, 'chat-ws-chip')[0];
  if (!chip) { fail('a session WITH a workspaceDir rendered no chip in the chat view'); return failures; }
  if (!(host.textContent || '').includes(BASE)) fail('the chat workspace chip does not show the folder basename');
  if (!chip.getAttribute('aria-label')) fail('the chat workspace chip has no aria-label');

                                                                                    
  const beforeHaptics = haptics;
  let fired = 0;
  try { fired = fire(chip, 'click'); }
  catch (e) { fail('tapping the workspace chip threw (a callee is missing at runtime): ' + e.message); return failures; }
  if (!fired) { fail('the workspace chip has no click handler (the full path is unreachable)'); return failures; }
  if (haptics === beforeHaptics) fail('tapping the workspace chip gives no haptic feedback');
  const openHost = sandbox.out.node(meta);
  const openText = openHost.textContent || '';
  if (!openText.includes(FULL)) {
    fail('the FULL absolute path is not reachable from the chat view after tapping the chip (saw: ' + JSON.stringify(openText.slice(0, 120)) + ')');
    return failures;
  }

                                                                                     
  const copyBtn = byClass(openHost, 'chat-ws-copy')[0];
  if (!copyBtn) fail('no copy control on the revealed full path');
  else {
    const n = copied.length;
    fire(copyBtn, 'click');
    if (copied.length === n) fail('the copy control does not call the copy helper');
    else {
      const last = copied[copied.length - 1];
      if (last.text !== FULL) fail('the copy control copied ' + JSON.stringify(last.text) + ' instead of the full path');
      if (!last.btn) fail('the copy call passes no button, so there is no success/failure feedback');
    }
  }

  return failures;
}

                                                                                 

function read(p) { return fs.readFileSync(p, 'utf8'); }

function main() {
  const app = read(APP_PATH);
  const css = read(CSS_PATH);

  if (process.argv.includes('--mutants')) {
                                                                                   
    const mutants = [
      {
        name: 'empty-workspace-still-renders-a-chip',
        apply: (s) => s.replace("if (!dir) { wrap.removeAttribute('data-open'); return; }", "if (!dir) { wrap.removeAttribute('data-open'); }"),
      },
      {
        name: 'full-path-dropped-from-the-reveal',
        apply: (s) => s.replace("el('span', { class: 'chat-ws-path mono' }, dir)", "el('span', { class: 'chat-ws-path mono' }, baseName(dir))"),
      },
      {
        name: 'callee-renamed-to-an-undefined-function',
        apply: (s) => s.replace(
          "onclick: () => { haptic(); state.chatWsOpen = !state.chatWsOpen;",
          "onclick: () => { hapticTapThatDoesNotExist(); state.chatWsOpen = !state.chatWsOpen;",
        ),
      },
      {
        name: 'icon-passed-as-an-el-child-instead-of-html',
        apply: (s) => s.replace(
          "el('span', { class: 'chat-ws-ic', 'aria-hidden': 'true', html: ICON.folder || '' })",
          "el('span', { class: 'chat-ws-ic', 'aria-hidden': 'true' }, ICON.folder || '')",
        ),
      },
      {
        name: 'chip-no-longer-repaints-on-a-meta-update',
        apply: (s) => s.replace(/function updateChatHeaderChips\(\) \{[^\n]*\n?/, 'function updateChatHeaderChips() { fillChatHeaderSub($(\'#chat-hdr-sub\')); fillChatContextMeter(); }\n'),
      },
    ];
    let bitten = 0;
    for (const m of mutants) {
      const mutated = m.apply(app);
      const changed = mutated !== app;
      let failures = [];
      try { failures = runChecks(mutated, css); } catch (e) { failures = ['threw: ' + e.message]; }
      const bit = changed && failures.length > 0;
      if (bit) bitten++;
      console.log('  mutant ' + (bit ? 'BITTEN ' : 'ESCAPED') + ' ' + m.name + (changed ? '' : ' (mutation did not apply)')
        + (failures.length ? ' :: ' + failures[0] : ''));
    }
    console.log('check-mobile-chat-workspace mutants: ' + bitten + '/' + mutants.length + ' bitten');
    process.exit(bitten === mutants.length ? 0 : 1);
  }

  const failures = runChecks(app, css);
  if (failures.length) {
    console.error('check-mobile-chat-workspace: FAIL');
    for (const f of failures) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('check-mobile-chat-workspace: ok');
}

main();
