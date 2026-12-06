#!/usr/bin/env node
                                                                                    
                                    
  
                                                                                     
                                                                                    
                                                                                      
                                                                                    
                                                                                  
                                                                                       
                                                                                     
                                      
  
                                                                                     
                                                                                     
                                                                           
                                                                                     
                                                                                  
  
                                                                                       
                                                                                     
                                                                                      
                                                         
  
                                                                                     
                                                                                    
                                             

import Module from 'node:module';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = join(root, 'electron', 'main.ts');
const preloadPath = join(root, 'electron', 'extensionPopupPreload.cjs');
const mainSrc = readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, pass, fail) => {
  if (cond) ok(pass);
  else { console.error('FAIL:', fail || pass); failures++; }
};

                                                                               
                                                                                    
                                

                                                                                    
                                                                                    
                          
function judgeWebPreferences(block) {
  const problems = [];
  const check = (cond, why) => { if (!cond) problems.push(why); };
  check(block.length > 0, 'the options block could not be read');
  check(/\bcontextIsolation:\s*true\b/.test(block), 'contextIsolation:true is not set');
  check(!/\bcontextIsolation:\s*false\b/.test(block), 'contextIsolation:false is still set');
  check(/\bnodeIntegration:\s*false\b/.test(block), 'nodeIntegration:false is not pinned');
  check(!/\bsandbox:\s*false\b/.test(block), 'the renderer sandbox is disabled');
  check(/\bsandbox:\s*true\b/.test(block), 'sandbox:true is not set');
  check(/\bsession:\s*sess\b/.test(block), 'the popup no longer pins its extension session');
  return problems;
}

{
  const anchor = mainSrc.indexOf("const popupShimPreload = path.join(__dirname, 'extensionPopupPreload.cjs');");
  expect(anchor > 0,
    'the extension popup construction site is present and still loads the shim preload',
    'could not find the extension popup construction site; this guard is no longer pointed at real code');

  if (anchor > 0) {
    const openAt = mainSrc.indexOf('new BrowserWindow({', anchor);
    const closeAt = mainSrc.indexOf('\n    });', openAt);
    const block = openAt > 0 && closeAt > openAt ? mainSrc.slice(openAt, closeAt) : '';
    const problems = judgeWebPreferences(block);
    expect(problems.length === 0,
      'the popup window is isolated, sandboxed, node-free, and pinned to its own extension session',
      `the popup window's webPreferences regressed: ${problems.join('; ')}`);
  }

                                                                               
                                                                                    
  const after = anchor > 0 ? mainSrc.slice(anchor, anchor + 8000) : '';
  expect(/will-navigate/.test(after) && /chrome-extension:/.test(after),
    'off-origin navigation out of the popup is still denied',
    'the popup no longer denies navigation away from its own extension origin');
}

                                                                                
                                                                               
                              
let injectedSource = '';
{
  const require_ = createRequire(import.meta.url);
  const load = Module._load;
  let calls = 0;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return {
        webFrame: {
          executeJavaScript(src) { calls++; injectedSource = String(src); return Promise.resolve(); },
        },
      };
    }
    return load.apply(this, arguments);
  };
  try {
    delete require_.cache?.[preloadPath];
    require_(preloadPath);
  } catch (e) {
    console.error('FAIL: the popup preload threw while loading:', e.message);
    failures++;
  } finally {
    Module._load = load;
  }

  expect(calls === 1,
    'the preload injects its stub source into the main world exactly once, synchronously at load',
    `the preload called webFrame.executeJavaScript ${calls} time(s); the stubs no longer reach the main world`);
  expect(!/\brequire\s*\(/.test(injectedSource) && !/\bprocess\b/.test(injectedSource),
    'the injected source carries no require/process reference into the page world',
    'the injected source references require or process; that would hand privilege to extension code');
}

                                                                        
function runStubs(source, win) {
  const sandboxCtx = { window: win, location: win.location, Object, Promise, String, console };
  sandboxCtx.globalThis = sandboxCtx;
  vm.createContext(sandboxCtx);
  vm.runInContext(source, sandboxCtx, { timeout: 5000 });
  return win;
}

function fakeWindow(overrides = {}) {
  const w = {
    location: { hostname: 'aaaabbbbccccddddeeeeffffgggghhhh' },
    ...overrides,
  };
  return w;
}

const EXPECTED_IDENTITY_STUBS = [
  'getRedirectURL', 'launchWebAuthFlow', 'getAuthToken', 'removeCachedAuthToken',
  'clearAllCachedAuthTokens', 'getProfileUserInfo', 'onSignInChanged',
];

                                                                                  
                                                                               
function fixtureProblems(source) {
  const problems = [];
  const check = (cond, why) => { if (!cond) problems.push(why); };

                                                                   
  {
    const w = runStubs(source, fakeWindow());
    check(!!w.chrome, 'no chrome object after injection');
    check(!!(w.chrome && w.chrome.identity), 'chrome.identity was not stubbed');
    for (const k of EXPECTED_IDENTITY_STUBS) {
      check(!!(w.chrome && w.chrome.identity && w.chrome.identity[k] !== undefined), `chrome.identity.${k} missing`);
    }
    const redirect = w.chrome?.identity?.getRedirectURL?.('cb');
    check(redirect === 'https://aaaabbbbccccddddeeeeffffgggghhhh.chromiumapp.org/cb',
      `getRedirectURL derived the wrong url: ${redirect}`);
                                                                            
    check(w.chrome.runtime === undefined, 'the preload invented chrome.runtime; Electron owns that object');
  }

                                                                                     
  {
    const realRuntime = { id: 'realrealrealrealrealrealrealreal', getURL: function () { return 'REAL'; }, sendMessage: function () {} };
    const realStorage = { local: {} };
    const realIdentity = { getRedirectURL: function () { return 'REAL-IDENTITY'; } };
    const w = runStubs(source, fakeWindow({ chrome: { runtime: realRuntime, storage: realStorage, identity: realIdentity } }));
    check(w.chrome.runtime === realRuntime, 'chrome.runtime was replaced');
    check(w.chrome.runtime.getURL() === 'REAL', 'chrome.runtime.getURL was overwritten');
    check(w.chrome.storage === realStorage, 'chrome.storage was replaced');
    check(w.chrome.identity === realIdentity, 'an existing chrome.identity was replaced instead of left alone');
    check(w.chrome.identity.getRedirectURL() === 'REAL-IDENTITY', 'an existing identity implementation was overwritten');
  }

                                                                                    
                                               
  {
    const w = runStubs(source, fakeWindow({ chrome: { runtime: { id: 'liveliveliveliveliveliveliveliv' } } }));
    check(typeof w.chrome.runtime.getURL === 'function', 'getURL was not added to a runtime that lacked it');
    check(w.chrome.runtime.getURL('/p.html') === 'chrome-extension://liveliveliveliveliveliveliveliv/p.html',
      'getURL did not use the live runtime id');
  }

                                                                                   
                                                                           
  {
    const w = runStubs(source, fakeWindow({ chrome: { runtime: { id: 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' } } }));
    w.chrome.tabs = { query: function () {} };
    w.browser = { runtime: w.chrome.runtime };
    check(!!w.browser.identity, 'browser.identity was not bridged from chrome.identity');
    check(!!w.browser.tabs, 'a late chrome namespace was not mirrored onto browser');
  }

  return problems;
}

{
  const problems = injectedSource ? fixtureProblems(injectedSource) : ['no source was injected'];
  expect(problems.length === 0,
    'the injected stubs apply additively: gaps filled, Electron-owned objects never replaced, browser bridged',
    `the injected stubs misbehaved: ${problems.join('; ')}`);
}

                                                                                
                                                                              
                                                                                      
{
  const mutant = `(${function (w) {
    w.chrome = { runtime: { id: 'mutant', getURL: function () { return 'MUTANT'; } } };
  }.toString()})(window);`;
  let caught = [];
  try { caught = fixtureProblems(mutant); } catch (e) { caught = ['threw: ' + e.message]; }
  expect(caught.length > 0,
    'the fixture rejects a stub set that replaces chrome.runtime, so a pass is evidence and not a formality',
    'the fixture accepted a destructive mutant; its assertions do not constrain the real preload');
}

                                                                                       
                                                                                     
                                                            
{
  const anchor = mainSrc.indexOf("const popupShimPreload = path.join(__dirname, 'extensionPopupPreload.cjs');");
  const openAt = mainSrc.indexOf('new BrowserWindow({', anchor);
  const closeAt = mainSrc.indexOf('\n    });', openAt);
  const real = anchor > 0 && openAt > 0 && closeAt > openAt ? mainSrc.slice(openAt, closeAt) : '';
  const regressed = real
    .replace(/contextIsolation:\s*true/, 'contextIsolation: ' + 'false')
    .replace(/sandbox:\s*true/, 'sandbox: ' + 'false');
  expect(regressed !== real, 'the regressed variant really differs from the shipping block',
    'the mutant is identical to the real block, so this check proves nothing');
  const caught = judgeWebPreferences(regressed);
  expect(caught.length >= 2,
    'the same judgement rejects the pre-packet settings, so half (a) passing is evidence',
    `the judgement accepted an unisolated, unsandboxed popup block (found only: ${caught.join('; ') || 'nothing'})`);
                                                                 
  expect(judgeWebPreferences('').length > 0,
    'an unreadable options block fails closed',
    'an empty options block passed; a refactor that breaks the anchor would go unnoticed');
}

if (failures) {
  console.error(`check-extension-popup-isolation: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-extension-popup-isolation: PASS (${relative(root, mainPath)}, ${relative(root, preloadPath)}; popup isolated + sandboxed, stubs still additive in the main world)`);
