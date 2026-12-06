                                                                                                         
                                                                  
                                                                       
                                                                              
                                             
(async () => {
  const login = window.__e2eLogin || { done: false, result: null, missing: true };
  let status = null;
  if (login.done) {
    try { status = await window.api.openai.status(); }
    catch (e) { status = { error: String(e) }; }
  }
  return JSON.stringify({ login, status });
})()
