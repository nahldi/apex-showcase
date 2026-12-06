import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const pane = read('src/components/BrowserPane.tsx');

                                                                            
                                                                        
                                                                           
                                                               
assert(
  /final\.includes\('\.'\)\s*&&\s*!final\.includes\(' '\)\s*\)\s*final\s*=\s*'https:\/\/'\s*\+\s*final/.test(pane),
  'navigate() must send a dotted, space-free input straight to https:// (typed domain = direct nav)',
);
assert(
  /else\s+final\s*=\s*'https:\/\/www\.google\.com\/search\?q='\s*\+\s*encodeURIComponent\(final\)/.test(pane),
  'navigate() must Google-search a dotless input (bare word = search)',
);

                                                                                
                                                                               
                                                                                
                                                                            
                                                                                
                                                                                 
assert(
  /setAutocompleteOpen\(!!e\.target\.value\.trim\(\)\);[\s\S]{0,700}setAutocompleteIndex\(-1\);/.test(pane),
  'typing must set autocompleteIndex to -1 (no auto-highlight) so Enter uses navigate(input), not the ranked top suggestion',
);
assert(
  /if \(e\.key === 'Enter'\)[\s\S]{0,240}navigate\(input\);/.test(pane),
  'the Enter handler must fall through to navigate(input) when no suggestion is explicitly selected',
);

                                                                                 
                                                                          
assert(
  /kind: 'history' \| 'bookmark' \| 'search'/.test(pane),
  "UrlBarSuggestion kind union must include 'bookmark' (history + bookmarks + search sources)",
);
assert(
  /function rankUrlBarSuggestions\(\s*entries: BrowserHistoryEntry\[\],\s*rawQuery: string,\s*bookmarks:/.test(pane),
  'rankUrlBarSuggestions must take a bookmarks argument (bookmark suggestion source)',
);
assert(
  /rankUrlBarSuggestions\(historyEntries, input, bookmarks\)/.test(pane),
  'the suggestion memo must actually pass the live bookmarks list into rankUrlBarSuggestions',
);

                                                                            
                                                                                
                                                                            
                                                                                  
                                      
assert(
  !/\bnavEpoch\b/.test(pane) && !/\bwebviewSrc\b/.test(pane),
  'navEpoch/webviewSrc must be gone (replaced by the persistent per-tab webview pool)',
);
                                                                               
                                                                                
                                                                   
assert(
  /srcMapRef\.current\.set\(activeUidRef\.current, final\)/.test(pane) &&
    /loadURL\?\.\(final\)/.test(pane),
  'navigate() must load the typed URL into the live webview (loadURL) + mirror it into srcMap',
);
                                                                             
                                                                                
                                                                             
const newTabBody = pane.slice(pane.indexOf('function newTab('));
const newTabHead = newTabBody.slice(0, newTabBody.indexOf('setShowWelcome(false);'));
assert(
  /tabUidsRef\.current = \[\.\.\.tabUidsRef\.current, uid\]/.test(newTabHead) &&
    /srcMapRef\.current\.set\(uid, newUrl\)/.test(newTabHead),
  'newTab() must mint a uid + seed its src so the welcome-page first navigation mounts+loads the typed URL',
);

if (!process.exitCode) {
  console.log('browser omnibox nav contract OK');
}
