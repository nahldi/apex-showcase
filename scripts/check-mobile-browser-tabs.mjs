                                                                          
                                                                               
                                                                               
                                                                
import fs from 'node:fs';
import vm from 'node:vm';

const fail = (m) => { console.error(`check-mobile-browser-tabs: FAIL: ${m}`); process.exit(1); };
const read = (f) => fs.readFileSync(f, 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
const need = (s, re, m) => { if (!re.test(s)) fail(m); };

const portal = read('electron/mobilePortal.ts');
const main = read('electron/main.ts');
const types = read('src/types.ts');
const pkg = JSON.parse(read('package.json'));

                                    
need(types, /export interface PortalBrowserTab \{[\s\S]{0,200}id: string;[\s\S]{0,120}title: string;[\s\S]{0,120}url: string;[\s\S]{0,120}active: boolean;[\s\S]{0,120}faviconUrl\?: string;/,
  'src/types.ts must define the PortalBrowserTab contract');

                         
need(portal, /getBrowserTabs\?: \(sessionId: string\) => Promise<PortalBrowserTab\[\]>;/,
  'PortalDeps must declare getBrowserTabs');
need(portal, /activateBrowserTab\?: \(sessionId: string, tabId: string\) => Promise<\{ ok: boolean; error\?: string; tabs\?: PortalBrowserTab\[\] \}>;/,
  'PortalDeps must declare activateBrowserTab');

                                               
need(portal, /case 'browser\.tabs': \{[\s\S]{0,600}this\.deps\.getBrowserTabs[\s\S]{0,400}'browser\.tabs\.result'/,
  "portal must handle 'browser.tabs' and reply browser.tabs.result");
const activateCase = portal.match(/case 'browser\.tab\.activate': \{[\s\S]*?\n      \}\n      case '/)?.[0] || '';
need(activateCase, /validateRelaySession\(sid\)/,
  "portal must validate the session before 'browser.tab.activate'");
need(activateCase, /this\.deps\.activateBrowserTab\(sid, tabId\)[\s\S]*?'browser\.tabs\.result'/,
  "portal must handle 'browser.tab.activate' via activateBrowserTab");

                                 
need(main, /getBrowserTabs: async \(sessionId: string\): Promise<PortalBrowserTab\[\]> => \{/,
  'main must implement getBrowserTabs dep');
need(main, /activateBrowserTab: async \(sessionId: string, tabId: string\)/,
  'main must implement activateBrowserTab dep');
need(main, /function buildPortalBrowserTabs\(sessionId: string\): PortalBrowserTab\[\] \{[\s\S]{0,300}readSessionPreviewTabs\(/,
  'buildPortalBrowserTabs must read the real per-session previewTabs state');
need(main, /w\.webContents\.send\('browser-tabs:request', \{ id: reqId, op: 'browser_switch_tab', input: \{ index \}, sessionId \}\);/,
  'portalSwitchBrowserTab must drive the real browser-tabs:request bridge with browser_switch_tab');

                                                                               
                                                       
const m = main.match(/function buildPortalBrowserTabs\(sessionId: string\): PortalBrowserTab\[\] \{[\s\S]*?\n\}/);
if (!m) fail('could not extract buildPortalBrowserTabs');
const fnSrc = m[0]
  .replace('function buildPortalBrowserTabs(sessionId: string): PortalBrowserTab[]', 'function buildPortalBrowserTabs(sessionId)');
const ctx = {
  readSessionPreviewTabs: () => ({ urls: ['https://a.com/x', 'https://b.org/'], activeIndex: 1 }),
  derivePortalTabTitle: (u) => u,
  portalFaviconFor: () => 'fav',
  URL,
};
                                                                         
const helpers = main.match(/function derivePortalTabTitle[\s\S]*?\n\}\nfunction portalFaviconFor[\s\S]*?\n\}/);
if (!helpers) fail('could not extract tab title/favicon helpers');
const helperSrc = helpers[0]
  .replace('function derivePortalTabTitle(rawUrl: string): string', 'function derivePortalTabTitle(rawUrl)')
  .replace('function portalFaviconFor(rawUrl: string): string | undefined', 'function portalFaviconFor(rawUrl)');
const build = vm.runInNewContext(`${helperSrc}\n(${fnSrc})`, { readSessionPreviewTabs: ctx.readSessionPreviewTabs, URL });
const tabs = build('s1');
if (tabs.length !== 2) fail(`expected 2 tabs, got ${tabs.length}`);
if (!tabs[1].active || tabs[0].active) fail('active flag must follow activeIndex');
if (tabs[0].id !== '0' || tabs[1].id !== '1') fail('tab ids must be stable indices');

const buildEmpty = vm.runInNewContext(`${helperSrc}\n(${fnSrc})`, { readSessionPreviewTabs: () => ({ urls: [], activeIndex: 0 }), URL });
if (buildEmpty('s2').length !== 0) fail('a session with no browser tabs must return an empty list');

if (pkg.scripts?.['check:mobile-browser-tabs'] !== 'node scripts/check-mobile-browser-tabs.mjs') {
  fail('package.json must register check:mobile-browser-tabs');
}
console.log('check-mobile-browser-tabs: OK: browser.tabs + browser.tab.activate wired to real per-session tab state (active/id correct, empty graceful)');
