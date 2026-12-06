                                                                          
                                                                          
                                                                                 
                                                          





import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const fail = (msg) => {
  console.error(`check-agent-browser-headless: FAIL - ${msg}`);
  process.exit(1);
};

                                                                            
if (!/function visiblePaneUsable\(\)/.test(main)) {
  fail('visiblePaneUsable() must exist (decides if the visible pane is a valid agent target)');
}
if (!/visiblePaneUsable[\s\S]{0,200}win\.isVisible\(\)[\s\S]{0,40}!win\.isMinimized\(\)/.test(main)) {
  fail('visiblePaneUsable() must require the window to be visible AND not minimized');
}

                                                                                  
const resolver = main.slice(main.indexOf('async function getSessionWebContents'), main.indexOf('function describeBrowserTarget'));
const boundLookup = resolver.indexOf('const wcId = sessionWebContentsMap.get(sessionId);');
const windowFallback = resolver.indexOf('!getActingAgent() && !visiblePaneUsable()) return null');
if (boundLookup < 0 || windowFallback <= boundLookup) {
  fail('getSessionWebContents must use a bound pane before window-state hidden fallback');
}

                                                                               
                                                                               
                                                           
if (!/!getActingAgent\(\) &&[\s\S]{0,120}!operatorBrowserBusy\(sessionId\) &&[\s\S]{0,120}visiblePaneUsable\(\) &&[\s\S]{0,120}!hasExplicitHeadlessSlot\(sessionId\)/.test(main)) {
  fail('browser_navigate foreground path must also require visiblePaneUsable() and no explicit headless slot (else navigate splits from screenshot/reads)');
}

                                                                           
if (!/function hasExplicitHeadlessSlot\(sessionId\?\: string\)/.test(main)) {
  fail('hasExplicitHeadlessSlot() must exist so navigate honors browser_set_headless');
}

console.log('check-agent-browser-headless: OK');
