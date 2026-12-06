                                                                                                           
                                                                                 
                                                                            
                                                                 
                                                                               
                                                        
(() => {
  try {
    if (!window.api || !window.api.openai || typeof window.api.openai.signIn !== 'function') {
      return JSON.stringify({ ok: false, error: 'window.api.openai.signIn missing' });
    }
    if (window.__e2eLogin && !window.__e2eLogin.done) {
      return JSON.stringify({ ok: false, error: 'a previous e2e sign-in is still in flight' });
    }
    window.__e2eLogin = { done: false, startedAt: Date.now() };
    window.api.openai.signIn()
      .then((r) => { window.__e2eLogin = { done: true, startedAt: window.__e2eLogin.startedAt, result: r }; })
      .catch((e) => { window.__e2eLogin = { done: true, startedAt: window.__e2eLogin.startedAt, result: { ok: false, error: String(e) } }; });
    return JSON.stringify({ ok: true, started: true });
  } catch (e) {
    return JSON.stringify({ ok: false, error: String(e) });
  }
})()
