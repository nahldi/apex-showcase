                                                                                  
                                                                                  
                                                                          
                                                                                   
                                                                         
                                                                              
                                                                                  
                                                                                   
import fs from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
const fail = (m) => { console.error('check-mobile-theme-system: FAIL - ' + m); process.exit(1); };
const need = (src, re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

const app = fs.readFileSync('mobile-portal/web/app.js', 'utf8');
const html = fs.readFileSync('mobile-portal/web/index.html', 'utf8');
const bootstrap = fs.readFileSync('mobile-portal/web/bootstrap.js', 'utf8');
const css = fs.readFileSync('mobile-portal/web/styles.css', 'utf8');

                                                                         
need(app, /const THEME_STORE_KEY = 'apex\.theme';/, "app.js must persist the theme under localStorage 'apex.theme'");
need(app, /const THEMES = \[/, 'app.js must declare the THEMES registry');
const themesStart = app.indexOf('const THEMES = [');
const themesEnd = app.indexOf('];', themesStart);
const themesSrc = app.slice(themesStart, themesEnd);
const themeIds = [...themesSrc.matchAll(/\{ id: '([a-z0-9-]+)',\s*name: '([^']+)'/g)].map((m) => m[1]);
if (themeIds.length < 2) fail('THEMES must ship at least TWO selectable appearances (found: ' + themeIds.join(', ') + ')');
if (!themeIds.includes('command-deck')) fail("THEMES must keep the 'command-deck' (Original) theme");
if (!themeIds.includes('aether')) fail("THEMES must ship the 'aether' theme");
need(app, /function applyTheme\(id\)/, 'applyTheme(id) must exist');
need(app, /d\.setAttribute\('data-theme', theme\.id\);/, 'applyTheme must swap [data-theme] on documentElement');
need(app, /localStorage\.setItem\(THEME_STORE_KEY, theme\.id\);/, 'applyTheme must persist the choice');
need(app, /m\.setAttribute\('content', theme\.bar\);/, "applyTheme must re-pin the PWA status bar (meta theme-color) to the theme's canvas");
need(app, /applyTheme\(currentTheme\(\)\);/, 'boot must apply the persisted theme');

                                                                                             
need(app, /function themePickerNode\(\)/, 'themePickerNode() picker must exist');
need(app, /drawerItem\(ICON\.gauge \|\| ICON\.info, 'Control center',[\s\S]{0,120}openControlCenterSheet\(\)/,
  'the focused drawer must expose Control center');
need(app, /function openControlCenterSheet\(\)[\s\S]{0,900}drawerItem\(ICON\.palette, 'Appearance', openAppearanceSheet\)/,
  'Control center must expose Appearance');
need(app, /function openAppearanceSheet\(\)[\s\S]{0,500}themePickerNode\(\)/,
  'the Appearance sheet must mount the picker');
need(app, /applyTheme\(t\.id\); fill\(\);/, 'tapping a tile must apply the theme live and re-ring the tiles');
need(app, /role: 'radio', 'aria-checked': on \? 'true' : 'false'/, 'picker tiles must be accessible radios');

                                                                                    
const headEnd = html.indexOf('</head>');
const appTag = html.indexOf('src="/app.js');
const bootstrapTag = html.match(/<script src="\/bootstrap\.js\?b=([a-f0-9]{12})"><\/script>/);
if (!bootstrapTag) fail('index.html must load the external bootstrap.js in <head>');
const bootstrapAt = html.indexOf(bootstrapTag[0]);
if (!(bootstrapAt >= 0 && bootstrapAt < headEnd && bootstrapAt < appTag)) {
  fail('bootstrap.js must load in <head>, BEFORE app.js (pre-first-paint)');
}
const bootstrapRevision = createHash('sha256').update(Buffer.from(bootstrap)).digest('hex').slice(0, 12);
if (bootstrapTag[1] !== bootstrapRevision) fail('bootstrap.js query revision must equal its SHA-256 prefix');
need(bootstrap, /localStorage\.getItem\('apex\.theme'\)/, "bootstrap.js must read localStorage('apex.theme')");
need(bootstrap, /root\.setAttribute\('data-theme', theme\);/, 'bootstrap.js must apply the persisted [data-theme]');
need(bootstrap, /\{ 'command-deck': '#0A0A0B', aether: '#F4EFE9' \}/,
  'bootstrap.js theme bars must map each theme to its own canvas');

                                                                                  
need(css, /:root\[data-theme='aether'\] \{/, "styles.css must define the :root[data-theme='aether'] token override block");
need(css, /--bg-canvas: #F4EFE9;/, "aether must re-point the surface ladder (--bg-canvas)");
need(css, /\[data-theme='aether'\] body::before \{/, 'aether must ship its prism presentation layer');
need(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]{0,120}\[data-theme='aether'\] body::before,[\s\S]{0,180}animation: none !important;/,
  'the grouped reduced-motion rule must cover the aether prism layer');
need(css, /-webkit-backdrop-filter: blur\(var\(--glass-blur\)\)/, 'aether glass bars must carry the -webkit- prefix for iOS Safari');
need(css, /\.theme-pick \{/, 'picker styles (.theme-pick) must exist');
need(css, /\.tp-tile\.on \{/, 'the selected tile ring (.tp-tile.on) must exist');

                                                                                
function makeDoc() {
  const attrs = {};
  const meta = { content: null, setAttribute(k, v) { this[k === 'content' ? 'content' : k] = v; }, getAttribute(k) { return this[k]; } };
  return {
    meta,
    documentElement: {
      style: {},
      setAttribute(k, v) { attrs[k] = v; },
      getAttribute(k) { return attrs[k]; },
    },
    querySelectorAll(sel) { return sel.includes('theme-color') ? [meta] : []; },
    querySelector(sel) { return sel.includes('theme-color') ? meta : null; },
  };
}
function makeLS(init) {
  const m = new Map(Object.entries(init || {}));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m };
}
const bootEnd = bootstrap.indexOf('\n\n(function registerServiceWorker()');
if (bootEnd < 0) fail('could not bound the pre-paint theme bootstrap');
const boot = bootstrap.slice(0, bootEnd);
function runPrePaint(saved, source = boot) {
  const document = makeDoc();
  const localStorage = makeLS(saved == null ? {} : { 'apex.theme': saved });
  vm.runInNewContext(source, { document, localStorage, Object }, { filename: 'bootstrap-theme.vm.js' });
  return { theme: document.documentElement.getAttribute('data-theme'), bar: document.meta.content };
}
let r = runPrePaint('aether');
if (r.theme !== 'aether' || r.bar !== '#F4EFE9') fail('pre-paint: saved aether must apply data-theme=aether + its status bar (got ' + JSON.stringify(r) + ')');
r = runPrePaint(null);
if (r.theme !== 'command-deck' || r.bar !== '#0A0A0B') fail('pre-paint: no saved value must fall back to command-deck (got ' + JSON.stringify(r) + ')');
r = runPrePaint('v7-stale-light-theme');
if (r.theme !== 'command-deck' || r.bar !== '#0A0A0B') fail('pre-paint: an unknown/stale saved value must collapse to the default (got ' + JSON.stringify(r) + ')');

                                                                                        
const start = app.indexOf('const THEME_STORE_KEY');
const endMark = 'applyTheme(currentTheme());';
const end = app.indexOf(endMark);
if (start < 0 || end < 0) fail('could not slice the theme block out of app.js');
const themeBlock = app.slice(start, end + endMark.length);
const document2 = makeDoc();
const localStorage2 = makeLS({});
const ctx = { document: document2, localStorage: localStorage2, Object };
vm.runInNewContext(themeBlock + '\nglobalThis.__t = { applyTheme, currentTheme, THEMES };', Object.assign(ctx, { globalThis: {} }), { filename: 'theme-block.vm.js' });
const T = ctx.globalThis.__t;
if (T.THEMES.length < 2) fail('VM: THEMES registry must hold >= 2 themes');
if (document2.documentElement.getAttribute('data-theme') !== 'command-deck') fail('VM: boot apply must default to command-deck');
T.applyTheme('aether');
if (document2.documentElement.getAttribute('data-theme') !== 'aether') fail('VM: applyTheme(aether) must swap [data-theme] live');
if (localStorage2.getItem('apex.theme') !== 'aether') fail('VM: applyTheme must persist to localStorage');
if (document2.meta.content !== '#F4EFE9') fail('VM: applyTheme must re-pin meta theme-color');
if (T.currentTheme() !== 'aether') fail('VM: currentTheme must read the persisted choice back');
T.applyTheme('bogus-theme');
if (document2.documentElement.getAttribute('data-theme') !== 'command-deck') fail('VM: an unknown id must collapse to the default theme');
if (T.currentTheme() !== 'command-deck') fail('VM: the fallback must also persist coherently');

                                                                                       
const keyMutant = boot.replace("localStorage.getItem('apex.theme')", "localStorage.getItem('apex.theme.mutant')");
if (keyMutant === boot) fail('mutation setup could not locate the bootstrap theme key');
const mutantResult = runPrePaint('aether', keyMutant);
if (mutantResult.theme === 'aether') fail('mutation tooth: a wrong bootstrap storage key survived');

console.log('check-mobile-theme-system: PASS (themes: ' + themeIds.join(', ') + ')');
