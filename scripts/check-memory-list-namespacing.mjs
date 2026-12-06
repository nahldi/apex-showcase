#!/usr/bin/env node
   
                                
  
                                                          
  
                                                                         
                                                                                   
                                                                                  
                                                                     
  
                                
                                                                                  
                                                                                 
                                                                                    
                               
                                                           
                                                                              
                                                                                 
                                                                                   
                                  
  
                                                                               
                                                                                  
                                                                                
                                                                              
                                     
   
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => {
  const full = join(root, p);
  return existsSync(full) ? readFileSync(full, 'utf8').replace(/\r\n/g, '\n') : '';
};
const snapshot = { main: read('electron/main.ts') };

const WS_SEP = '\u0000';

                                                                              
function buildLister(main) {
  const startMarker = "      const m = loadAgentMemoryDb();\n      const scopeFilter = input.scope ? agentMemoryScope(input.scope) : null;";
  const start = main.indexOf(startMarker);
  if (start < 0) return { error: 'memory_list body anchor not found' };
  const endMarker = '        : body;\n';
  const end = main.indexOf(endMarker, start);
  if (end < 0) return { error: 'memory_list disclosure tail not found' };
  let body = main.slice(start, end + endMarker.length);

                                                                                
                                                                                    
  body = body
    .replace('const m = loadAgentMemoryDb();', 'const m = FIXTURE_DB;')
    .replace('const scopeFilter = input.scope ? agentMemoryScope(input.scope) : null;', 'const scopeFilter = input.scope || null;')
    .replace('const scopes = scopeFilter ? [scopeFilter] : AGENT_MEMORY_SCOPES;', "const scopes = scopeFilter ? [scopeFilter] : ['user', 'project', 'local'];")
    .replace('const curWsKey = agentMemoryWsKey(sessionId);', 'const curWsKey = CUR_WS;');
                                                                                   
  const src = `
    return function run(input, FIXTURE_DB, CUR_WS, WS_MEM_SEP, memoryKeyLooksSecret, redactMemoryPreview) {
${body}
    };
  `;
  try {
    // eslint-disable-next-line no-new-func
    return { run: new Function(src)() };
  } catch (err) {
    return { error: 'memory_list body failed to evaluate: ' + (err?.message || String(err)) };
  }
}

const SECRET_KEY_RE = /(token|secret|api[_-]?key|password|credential)/i;
const SECRET_VALUE_RE = /(sk-[A-Za-z0-9]{8,}|ghp_[A-Za-z0-9]{8,})/;

function inspect({ main }) {
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };

  const lifted = buildLister(main);
  if (lifted.error) { failures.push(lifted.error); return failures; }

  const keyCalls = [];
  const previewCalls = [];
  const keyLooksSecret = (k) => { keyCalls.push(k); return SECRET_KEY_RE.test(k); };
  const previewRedact = (v) => {
    previewCalls.push(String(v));
    return SECRET_VALUE_RE.test(String(v)) ? '[redacted]' : String(v).slice(0, 80);
  };

  const OTHER = 'ws-other';
  const MINE = 'ws-mine';
  const db = {
    scopes: {
      user: {
        'global-pref': { value: 'prefers short replies', ts: 5_000 },
      },
      project: {
        [`${MINE}${WS_SEP}mine-note`]: { value: 'MY-WORKSPACE-CONTENT', ts: 4_000 },
        [`${OTHER}${WS_SEP}their-note`]: { value: 'OTHER-WORKSPACE-SECRET-CONTENT', ts: 3_000 },
        'vercel_token': { value: 'legacy-credential-value', ts: 2_000 },
        'legacy-plain': { value: 'LEGACY-UNSCOPED-CONTENT', ts: 1_000 },
      },
      local: {
        [`${MINE}${WS_SEP}api_key`]: { value: 'sk-abcdefghijklmno', ts: 6_000 },
      },
    },
  };

  let out;
  try {
    out = lifted.run({}, db, MINE, WS_SEP, keyLooksSecret, previewRedact);
  } catch (err) {
    failures.push('lifted memory_list threw: ' + (err?.message || String(err)));
    return failures;
  }
  const text = String(out ?? '');

                                                        
  need(!text.includes('OTHER-WORKSPACE-SECRET-CONTENT'),
    "another workspace's namespaced content must never appear in this workspace's memory_list");
  need(!text.includes('their-note'),
    "another workspace's namespaced KEY must not be listed either");
  need(text.includes('mine-note') && text.includes('MY-WORKSPACE-CONTENT'),
    "this workspace's own namespaced entry must still list with its content");
  need(!text.includes(`${MINE}${WS_SEP}`) && !text.includes(WS_SEP),
    'the workspace namespace prefix must be stripped from the displayed key');

                                                                                 
                               
  need(text.includes('legacy-plain'),
    'a legacy un-namespaced entry must stay VISIBLE (it is still reachable via memory_get)');
  need(!text.includes('LEGACY-UNSCOPED-CONTENT'),
    "a legacy un-namespaced entry's CONTENT must be withheld — it may belong to another workspace");
  need(/\[legacy:unscoped\]/.test(text),
    'a legacy entry must be marked so the reader knows why its content is missing');
  need(/hidden: legacy entry is not scoped to this workspace/.test(text),
    'the withheld legacy preview must state the honest reason');

                                                                  
  need(!text.includes('vercel_token'),
    'a credential-shaped KEY must be redacted — the key name is itself a signal');
  need(/\[redacted-key\]/.test(text),
    'a redacted key must be shown as a redacted-key marker rather than dropped');
  need(keyCalls.includes('vercel_token') && keyCalls.includes('api_key'),
    'every displayed key must be run through the shared secret-key detector');

                                                                             
  need(!text.includes('sk-abcdefghijklmno'),
    'a credential-shaped VALUE must never reach the listing');
  need(!previewCalls.includes('LEGACY-UNSCOPED-CONTENT'),
    'a withheld legacy value must not even be handed to the preview redactor');
  need(previewCalls.includes('MY-WORKSPACE-CONTENT'),
    'an owned value must still route through the shared preview redactor');

                                                               
  need(text.includes('global-pref') && text.includes('prefers short replies'),
    'user-scope memory is global by design and must still list normally');

                                                                                 
  need(/legacy entr(y|ies) predate per-workspace scoping/.test(text),
    'the listing must disclose that legacy entries were withheld');
  need(/2 legacy entr/.test(text),
    'the disclosure must report the ACCURATE withheld count (2 legacy rows in the fixture)');
  need(/memory_put/.test(text),
    'the disclosure must tell the operator how to claim a legacy entry for this workspace');

                                                                    
  need(/const secretKey = memoryKeyLooksSecret\(displayKey\);/.test(main),
    'the key redaction must use the shared memoryKeyLooksSecret detector');
  need(/redactMemoryPreview\(v\.value, 80\)/.test(main),
    'the preview must use the shared redactMemoryPreview redactor');

  return failures;
}

const failures = inspect(snapshot);
if (failures.length) {
  console.error(`check-memory-list-namespacing: FAIL (${failures.length})`);
  for (const f of failures) console.error('- ' + f);
  process.exit(1);
}

                                                                               
const mutants = [
  ['cross-workspace filter removed', 'main',
    "              if (k.slice(0, sepIdx) !== curWsKey) return [];",
    "              if (false) return [];"],
  ['legacy content leaked', 'main',
    "          const preview = unscopedLegacy\n            ? '[hidden: legacy entry is not scoped to this workspace]'",
    "          const preview = false\n            ? '[hidden: legacy entry is not scoped to this workspace]'"],
  ['legacy entries silently dropped', 'main',
    '            if (sepIdx === -1) {\n              unscopedLegacy = true;',
    '            if (sepIdx === -1) {\n              return [];'],
  ['secret key no longer redacted', 'main',
    '          const secretKey = memoryKeyLooksSecret(displayKey);',
    '          const secretKey = false;'],
  ['value preview redaction removed', 'main',
    '              : redactMemoryPreview(v.value, 80);',
    '              : String(v.value).slice(0, 80);'],
  ['legacy marker dropped', 'main', "${e.unscopedLegacy ? ' [legacy:unscoped]' : ''}", ''],
  ['disclosure suppressed', 'main',
    '      return legacyCount\n        ? `${body}',
    '      return false\n        ? `${body}'],
  ['namespace prefix left on the key', 'main',
    '              displayKey = k.slice(sepIdx + 1);',
    '              displayKey = k;'],
];
for (const [label, file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error(`mutation anchor missing: ${label}`);
  const mutant = { ...snapshot, [file]: snapshot[file].split(from).join(to) };
  if (inspect(mutant).length === 0) throw new Error(`mutation survived: ${label}`);
}
console.log(`check-memory-list-namespacing: PASS (cross-workspace isolation + withheld legacy content + key/value redaction + honest disclosure, ${mutants.length} mutation teeth rejected)`);
