                                           
  
                                                                              
                                                                               
                                                              
                                                                     
  
                                                                                 
                                                                              
                                                                           
                                                                               
import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const main = read('electron/main.ts');

                                                             
assert(/auto\?: boolean;/.test(main), 'HeadlessBrowserSlot must carry auto?: boolean');
assert(/opts\?: \{ auto\?: boolean \}/.test(main), 'ensureHeadlessBrowserSlot must accept opts.auto');
assert(/auto: !!opts\?\.auto,/.test(main), 'new slots must record opts.auto');
assert(/if \(!opts\?\.auto\) existing\.auto = false;/.test(main), 'explicit ensure must PIN a previously auto slot (auto -> explicit), never the reverse');

                                                                                           
assert(/getOrCreateSessionWebContents/.test(main), 'getOrCreateSessionWebContents must exist');
const resolver = main.slice(main.indexOf('async function getSessionWebContents'), main.indexOf('function hasVisibleBoundPane'));
const boundLookup = resolver.indexOf('const wcId = sessionWebContentsMap.get(sessionId);');
const explicitFallback = resolver.indexOf('if (headless && !headless.auto) return headlessActiveWc(headless);');
assert(boundLookup >= 0 && explicitFallback > boundLookup, 'getSessionWebContents must prefer a bound pane before EXPLICIT hidden fallback');
assert(/if \(headless && headless\.auto\) return headlessActiveWc\(headless\)/.test(main), 'getSessionWebContents must fall back to AUTO slots after webview resolution fails');

                                                                                           
const toolUses = (main.match(/await getOrCreateSessionWebContents\(sessionId\)/g) || []).length;
assert(toolUses >= 17, `tool dispatcher must resolve webviews via getOrCreateSessionWebContents (found ${toolUses}, want >= 17)`);
assert(/const wc = await getSessionWebContents\(sid\);/.test(main), 'renderer IPC paths (browser:screenshot etc.) must stay on the plain resolver');
assert(!/const wc = await getSessionWebContents\(sessionId\);/.test(main), 'no tool-layer call site may bypass the auto-creating resolver');

                                                                                           
assert(/function readSessionPreviewUrl/.test(main), 'readSessionPreviewUrl must exist');
assert(/readSessionPreviewUrl\(sessionId\)/.test(main), 'auto slot must seed from the session previewUrl');
assert(/^https\?:\\\/\\\//m.test(main) || /\^https\?:\\\/\\\//.test(main), 'previewUrl seed must validate http(s) scheme');

                                                                                         
assert(/slot && slot\.auto && headlessActiveWc\(slot\) === wc && wc\.getURL\(\) !== url/.test(main), 'browser_navigate must load the acked URL into an auto slot');

                                                                                                                  
assert(/if \(slot\?\.auto\) closeHeadlessBrowserSlot\(sessionId\);/.test(main), 'browser:bindPaneToSession must destroy AUTO slots');

                                                        
assert(/auto: !!existing\?\.auto,/.test(main), 'browser_set_headless status must report auto');

                                                                                 
                                                                  
assert(/const total = els\.length;/.test(main), 'click_selector must capture pre-filter total');
assert(/matched selector, \$\{info\.count\} after text filter/.test(main), 'click_selector error must report both counts honestly');
assert(!/matched selector before text filter/.test(main), 'the misleading "before text filter" wording must be gone');

if (!process.exitCode) {
  console.log('browser headless fallback contract OK');
}
