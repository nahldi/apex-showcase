#!/usr/bin/env node
                                            
                                                              
                                                                           
                                                                             
                                                                          
                                                                  

import { resolveBrowserToolTarget } from '../electron/browser-target-resolver.ts';

const cases = [
                              
  {
    name: 'affinity-wins',
    input: {
      sessionId: 's1',
      focusedSessionId: 's1',
      webviews: [{ id: 10, boundSessionId: null, url: 'about:blank' }],
      affinity: { wcId: 99, kind: 'headless', alive: true, stillInSlot: true },
    },
    want: { kind: 'affinity', wcId: 99 },
  },
                                     
  {
    name: 'lone-bound-to-us',
    input: {
      sessionId: 's1',
      focusedSessionId: 's1',
      webviews: [{ id: 10, boundSessionId: 's1', url: 'https://x.com' }],
      affinity: { wcId: 99, kind: 'headless', alive: true, stillInSlot: true },
    },
    want: { kind: 'lone-webview', wcId: 10 },
  },
                              
  {
    name: 'lone-has-url',
    input: {
      sessionId: 's1',
      focusedSessionId: 's1',
      webviews: [{ id: 10, boundSessionId: null, url: 'https://example.com' }],
      affinity: { wcId: 99, kind: 'headless', alive: true, stillInSlot: true },
    },
    want: { kind: 'lone-webview', wcId: 10 },
  },
                     
  {
    name: 'affinity-dead',
    input: {
      sessionId: 's1',
      focusedSessionId: 's1',
      webviews: [{ id: 10, boundSessionId: null, url: 'about:blank' }],
      affinity: { wcId: 99, kind: 'headless', alive: false, stillInSlot: true },
    },
    want: { kind: 'lone-webview', wcId: 10 },
  },
                            
  {
    name: 'affinity-not-in-slot',
    input: {
      sessionId: 's1',
      focusedSessionId: 's1',
      webviews: [{ id: 10, boundSessionId: null, url: 'about:blank' }],
      affinity: { wcId: 99, kind: 'headless', alive: true, stillInSlot: false },
    },
    want: { kind: 'lone-webview', wcId: 10 },
  },
                                       
  {
    name: 'affinity-pane-kind',
    input: {
      sessionId: 's1',
      focusedSessionId: 's1',
      webviews: [{ id: 10, boundSessionId: null, url: 'about:blank' }],
      affinity: { wcId: 99, kind: 'pane', alive: true, stillInSlot: true },
    },
    want: { kind: 'lone-webview', wcId: 10 },
  },
                                           
  {
    name: 'legacy-global',
    input: {
      sessionId: null,
      focusedSessionId: null,
      webviews: [{ id: 10, boundSessionId: null, url: 'about:blank' }],
      affinity: null,
    },
    want: { kind: 'lone-webview', wcId: 10 },
  },
                                       
  {
    name: 'lone-bound-other',
    input: {
      sessionId: 's1',
      focusedSessionId: 's1',
      webviews: [{ id: 10, boundSessionId: 's2', url: 'https://x.com' }],
      affinity: null,
    },
    want: { kind: 'own-pool' },
  },
                                              
  {
    name: 'background-session',
    input: {
      sessionId: 's2',
      focusedSessionId: 's1',
      webviews: [{ id: 10, boundSessionId: null, url: 'about:blank' }],
      affinity: null,
    },
    want: { kind: 'own-pool' },
  },
];

let pass = 0;
for (const c of cases) {
  const got = resolveBrowserToolTarget(c.input);
  const ok = JSON.stringify(got) === JSON.stringify(c.want);
  if (!ok) {
    console.error(`FAIL case ${c.name}: got ${JSON.stringify(got)} want ${JSON.stringify(c.want)}`);
    process.exit(1);
  }
  pass++;
}
console.log(`cases: ${pass}/${cases.length} OK`);

                                                                                       
const mutants = [
  {
    name: 'flip-affinity-order',
    fn: (input) => {
                                                                
      if (input.webviews.length === 1) {
        const only = input.webviews[0];
        if (!input.sessionId) return { kind: 'lone-webview', wcId: only.id };
        if (only.boundSessionId === input.sessionId) return { kind: 'lone-webview', wcId: only.id };
        if (!only.boundSessionId && input.sessionId === input.focusedSessionId) return { kind: 'lone-webview', wcId: only.id };
      }
      if (input.affinity && input.affinity.kind === 'headless' && input.affinity.alive && input.affinity.stillInSlot) {
        const only = input.webviews.length === 1 ? input.webviews[0] : null;
        if (only && !only.boundSessionId && (!only.url || only.url === 'about:blank')) {
          return { kind: 'affinity', wcId: input.affinity.wcId };
        }
      }
      return { kind: 'own-pool' };
    },
  },
  {
    name: 'drop-kind-check',
    fn: (input) => {
      if (input.affinity && input.affinity.alive && input.affinity.stillInSlot) {
        const only = input.webviews.length === 1 ? input.webviews[0] : null;
        if (only && !only.boundSessionId && (!only.url || only.url === 'about:blank')) {
          return { kind: 'affinity', wcId: input.affinity.wcId };
        }
      }
      if (input.webviews.length === 1) {
        const only = input.webviews[0];
        if (!input.sessionId) return { kind: 'lone-webview', wcId: only.id };
        if (only.boundSessionId === input.sessionId) return { kind: 'lone-webview', wcId: only.id };
        if (!only.boundSessionId && input.sessionId === input.focusedSessionId) return { kind: 'lone-webview', wcId: only.id };
      }
      return { kind: 'own-pool' };
    },
  },
  {
    name: 'drop-blank-check',
    fn: (input) => {
      if (input.affinity && input.affinity.kind === 'headless' && input.affinity.alive && input.affinity.stillInSlot) {
        const only = input.webviews.length === 1 ? input.webviews[0] : null;
        if (only && !only.boundSessionId) {
          return { kind: 'affinity', wcId: input.affinity.wcId };
        }
      }
      if (input.webviews.length === 1) {
        const only = input.webviews[0];
        if (!input.sessionId) return { kind: 'lone-webview', wcId: only.id };
        if (only.boundSessionId === input.sessionId) return { kind: 'lone-webview', wcId: only.id };
        if (!only.boundSessionId && input.sessionId === input.focusedSessionId) return { kind: 'lone-webview', wcId: only.id };
      }
      return { kind: 'own-pool' };
    },
  },
  {
    name: 'drop-stillInSlot',
    fn: (input) => {
      if (input.affinity && input.affinity.kind === 'headless' && input.affinity.alive) {
        const only = input.webviews.length === 1 ? input.webviews[0] : null;
        if (only && !only.boundSessionId && (!only.url || only.url === 'about:blank')) {
          return { kind: 'affinity', wcId: input.affinity.wcId };
        }
      }
      if (input.webviews.length === 1) {
        const only = input.webviews[0];
        if (!input.sessionId) return { kind: 'lone-webview', wcId: only.id };
        if (only.boundSessionId === input.sessionId) return { kind: 'lone-webview', wcId: only.id };
        if (!only.boundSessionId && input.sessionId === input.focusedSessionId) return { kind: 'lone-webview', wcId: only.id };
      }
      return { kind: 'own-pool' };
    },
  },
  {
    name: 'ignore-focus',
    fn: (input) => {
      if (input.webviews.length === 1) {
        const only = input.webviews[0];
        if (!input.sessionId) return { kind: 'lone-webview', wcId: only.id };
        if (only.boundSessionId === input.sessionId) return { kind: 'lone-webview', wcId: only.id };
        if (!only.boundSessionId) return { kind: 'lone-webview', wcId: only.id };                              
      }
      if (input.affinity && input.affinity.kind === 'headless' && input.affinity.alive && input.affinity.stillInSlot) {
        const only = input.webviews.length === 1 ? input.webviews[0] : null;
        if (only && !only.boundSessionId && (!only.url || only.url === 'about:blank')) {
          return { kind: 'affinity', wcId: input.affinity.wcId };
        }
      }
      return { kind: 'own-pool' };
    },
  },
];

let mutantHits = 0;
for (const m of mutants) {
  let disagreed = false;
  for (const c of cases) {
    const real = resolveBrowserToolTarget(c.input);
    const bad = m.fn(c.input);
    if (JSON.stringify(real) !== JSON.stringify(bad)) {
      disagreed = true;
      break;
    }
  }
  if (!disagreed) {
    console.error(`FAIL mutation "${m.name}" would break guard`);
    process.exit(1);
  }
  mutantHits++;
}
console.log(`mutations: ${mutantHits}/${mutants.length} teeth OK`);
process.exit(0);
