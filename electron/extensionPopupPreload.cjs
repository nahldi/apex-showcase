                                                                                    
                                                                                      
                                                                  
                                                                              
                                                                                        
  
                                                                                        
                                                                                      
                                                                                  
                                                                    
                                                                                       
                                                                                       
                                                                                     
                                                    
  
                                                                                       
                                                                                        
                                                                                       
                                                                                      
                                                                                         
                                                                                   
                                                                                   
                                    
const { webFrame } = require('electron');

                                                                                   
                                                                                    
                                                                                    
                                             
function applyExtensionPopupStubs(w) {
  try {
    w.chrome = w.chrome || {};
    var c = w.chrome;
                                                                               
                                                                          
    var extId = (c.runtime && c.runtime.id)
      || (w.location && w.location.hostname)
      || (typeof location !== 'undefined' && location.hostname)
      || '';
    var noop = function () {};
                                                                                  
                                                                       
    if (c.runtime && typeof c.runtime.getURL !== 'function') {
      c.runtime.getURL = function (p) { return 'chrome-extension://' + extId + '/' + (p ? String(p).replace(/^\/+/, '') : ''); };
    }
                                                                                    
    if (!c.identity) {
      c.identity = {
        getRedirectURL: function (p) { return 'https://' + extId + '.chromiumapp.org/' + (p ? String(p).replace(/^\/+/, '') : ''); },
        launchWebAuthFlow: function (_opts, cb) { if (typeof cb === 'function') { cb(undefined); return; } return Promise.resolve(undefined); },
        getAuthToken: function (_opts, cb) { if (typeof cb === 'function') cb(undefined); },
        removeCachedAuthToken: function (_opts, cb) { if (typeof cb === 'function') cb(); },
        clearAllCachedAuthTokens: function (cb) { if (typeof cb === 'function') cb(); },
        getProfileUserInfo: function (a, b) { var cb = typeof a === 'function' ? a : b; if (typeof cb === 'function') cb({ email: '', id: '' }); },
        onSignInChanged: { addListener: noop, removeListener: noop, hasListener: function () { return false; } },
      };
    }
                                                                                       
                                                                                         
                                                                                    
                                                                                   
                                                                                        
                                                                                      
                                                                                      
                                                                                      
                                                                                   
    var patchBrowser = function (b) {
      try {
        if (b && typeof b === 'object') {
          for (var k in c) {
            try { if (b[k] === undefined && c[k] !== undefined) b[k] = c[k]; } catch (e) {              }
          }
          if (!b.identity) { try { b.identity = c.identity; } catch (e2) {              } }
        }
      } catch (e) {              }
      return b;
    };
    if (typeof w.browser !== 'undefined' && w.browser) {
      patchBrowser(w.browser);
    } else {
      try {
        var _b;
        Object.defineProperty(w, 'browser', {
          configurable: true,
          enumerable: true,
          get: function () { return _b; },
          set: function (v) { _b = patchBrowser(v); },
        });
      } catch (e) {              }
    }
  } catch (e) {                             }
}

                                                                                 
                                                                                   
                                      
try {
  const injected = webFrame.executeJavaScript('(' + applyExtensionPopupStubs.toString() + ')(window);');
                                                                                   
                                                                        
  if (injected && typeof injected.catch === 'function') injected.catch(function () {});
} catch (e) {                             }
