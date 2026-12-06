                                                                              
                                              
import assert from 'node:assert/strict';
import fs from 'node:fs';

const fail = (m) => { throw new Error('check-mobile-attachment-thumbnails: ' + m); };
const css = fs.readFileSync('mobile-portal/web/styles.css', 'utf8');
const app = fs.readFileSync('mobile-portal/web/app.js', 'utf8').replace(/\r\n/g, '\n');
const need = (src, re, m) => { if (!re.test(src)) fail(m); };

function functionSource(name) {
  const start = app.indexOf('function ' + name + '(');
  if (start < 0) fail('missing function ' + name);
  let i = app.indexOf('{', start);
  let depth = 0;
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (; i < app.length; i += 1) {
    const ch = app[i], next = app[i + 1];
    if (lineComment) { if (ch === '\n') lineComment = false; continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; i += 1; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i += 1; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i += 1; continue; }
    if (ch === "'" || ch === '"' || ch === String.fromCharCode(96)) { quote = ch; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}' && --depth === 0) return app.slice(start, i + 1);
  }
  fail('unterminated function ' + name);
}

class FakeNode {
  constructor(tag, attrs = {}, kids = []) {
    this.tagName = String(tag).toUpperCase();
    this.attrs = { ...attrs };
    this.className = attrs.class || '';
    this.children = [];
    this.listeners = new Map();
    this.parentNode = null;
    this.isConnected = true;
    if (typeof attrs.onclick === 'function') this.onclick = attrs.onclick;
    for (const kid of kids) if (kid != null) this.appendChild(kid);
  }
  appendChild(node) {
    this.children.push(node);
    if (node && typeof node === 'object') { node.parentNode = this; node.isConnected = true; }
    return node;
  }
  addEventListener(name, fn) { this.listeners.set(name, fn); }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((child) => child !== this);
    this.parentNode = null;
    this.isConnected = false;
  }
  focus() { document.activeElement = this; }
  getAttribute(name) { return this.attrs[name] == null ? null : String(this.attrs[name]); }
}

const documentListeners = new Map();
const document = {
  activeElement: null,
  addEventListener(name, fn) { documentListeners.set(name, fn); },
  removeEventListener(name, fn) { if (documentListeners.get(name) === fn) documentListeners.delete(name); },
};
const root = new FakeNode('main');
const inertCalls = [];
let haptics = 0;
const el = (tag, attrs = {}, ...kids) => new FakeNode(tag, attrs, kids);
const runtime = new Function(
  'el', 'haptic', 'a11yButton', 'document', 'root', 'applySheetBackgroundInert', 'requestAnimationFrame',
  functionSource('openLightbox') + '\n' + functionSource('attachmentNode') +
    '\nreturn { attachmentNode, openLightbox };',
)(
  el,
  () => { haptics += 1; },
  () => {},
  document,
  root,
  (on) => inertCalls.push(on),
  (fn) => { fn(); return 1; },
);

                                                                           
need(css, /\.msg-att \{[^}]*max-width: min\(248px, 72vw\);[^}]*max-height:[^}]*cursor: pointer;/,
  '.msg-att must be a bounded natural-aspect thumbnail');
need(css, /\.msg-att-vid \{[^}]*width: min\(220px, 70vw\);[^}]*height: 240px;[^}]*object-fit: cover;/,
  '.msg-att-vid keeps a fixed cover thumbnail');
need(css, /\.lightbox-media \{[^}]*object-fit: contain;/,
  'lightbox media must preserve the full image/video');

const thumbnail = runtime.attachmentNode({
  dataUrl: 'data:image/png;base64,AA==',
  mime: 'image/png',
  name: 'diagram.png',
});
assert.equal(thumbnail.tagName, 'IMG');
assert.equal(thumbnail.className, 'msg-att');
assert.equal(thumbnail.getAttribute('role'), 'button', 'image thumbnail must expose button semantics');
assert.equal(thumbnail.getAttribute('tabindex'), '0', 'image thumbnail must be keyboard focusable');
assert.equal(thumbnail.getAttribute('aria-label'), 'Open diagram.png');
document.activeElement = thumbnail;
thumbnail.onclick();
assert.equal(haptics, 1, 'thumbnail activation must haptic once');
assert.equal(root.children.length, 1, 'thumbnail activation must mount one lightbox');
const lightbox = root.children[0];
assert.equal(lightbox.className, 'lightbox');
assert.equal(lightbox.getAttribute('role'), 'dialog');
assert.equal(lightbox.getAttribute('aria-modal'), 'true');
assert.equal(lightbox.children[0]?.tagName, 'IMG');
assert.equal(lightbox.children[0]?.attrs.src, 'data:image/png;base64,AA==');
assert.deepEqual(inertCalls, [true], 'lightbox activation must inert the background');

lightbox.remove();
let prevented = false;
thumbnail.listeners.get('keydown')?.({ key: 'Enter', preventDefault() { prevented = true; } });
assert.equal(prevented, true, 'Enter must activate the focused thumbnail');
assert.equal(root.children.length, 1, 'keyboard activation must mount the lightbox');
assert.equal(haptics, 2, 'keyboard activation must haptic once');

const video = runtime.attachmentNode({ dataUrl: 'data:video/mp4;base64,AA==', mime: 'video/mp4', name: 'clip.mp4' });
assert.equal(video.tagName, 'VIDEO');
assert.equal(video.className, 'msg-att msg-att-vid');

console.log('check-mobile-attachment-thumbnails: OK');
