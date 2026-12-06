                                                                     
                                                                       
                                                                                 
                                                                    
                                                        
  
                                                                                
                                                                  





import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

const routines = read('src/components/RoutinesModal.tsx');
const embedHost = read('src/components/EmbedHost.tsx');
const settings = read('src/components/SettingsPage.tsx');
const preload = read('electron/preload.ts');
const chat = read('src/components/ChatPane.tsx');
const types = read('src/types.ts');
const main = read('electron/main.ts');

const failures = [];
let mutationsProven = 0;
const need = (condition, message) => { if (!condition) failures.push(message); };

                                                                              
                                                                              
function block(src, marker) {
  const at = src.indexOf(marker);
  if (at < 0) return null;
  let i = at + marker.length - 1;                                          
  if (src[i] !== '{') { i = src.indexOf('{', at + marker.length - 1); if (i < 0) return null; }
  const start = i;
  let depth = 0;
  let mode = 'code';
  let quote = '';
  for (; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (mode === 'code') {
      if (c === '/' && n === '/') { mode = 'line'; i++; continue; }
      if (c === '/' && n === '*') { mode = 'block'; i++; continue; }
      if (c === '"' || c === "'" || c === '`') { mode = 'str'; quote = c; continue; }
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
    } else if (mode === 'line') {
      if (c === '\n') mode = 'code';
    } else if (mode === 'block') {
      if (c === '*' && n === '/') { mode = 'code'; i++; }
    } else if (mode === 'str') {
      if (c === '\\') { i++; continue; }
      if (c === quote) mode = 'code';
    }
  }
  return null;
}

                                                                                  
                                                                      
                                                                              
                                                                                  
                                                                                   
                                                                             
function codeOnly(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*)/.test(line))
    .join('\n');
}

                                                                                   
                                                                                
function resultIsConsumed(body, call) {
  const i = body.indexOf(call);
  if (i < 0) return false;
  const stmtStart = Math.max(body.lastIndexOf(';', i), body.lastIndexOf('{', i), body.lastIndexOf('}', i));
  const prefix = body.slice(stmtStart + 1, i);
  return /[=(!?]|\breturn\b/.test(prefix);
}

const has = (text, re) => (text ? re.test(text) : false);
                                                                                         
const at = (text, needle) => {
  if (!text) return Infinity;
  const i = typeof needle === 'string' ? text.indexOf(needle) : text.search(needle);
  return i < 0 ? Infinity : i;
};

function openingTagContaining(source, tag, needle) {
  const atNeedle = source.indexOf(needle);
  if (atNeedle < 0) return '';
  const start = source.lastIndexOf(`<${tag}`, atNeedle);
  const terminator = source.slice(atNeedle).match(/\n\s*\/?>/);
  const end = terminator?.index == null ? -1 : atNeedle + terminator.index + terminator[0].length;
  return start >= 0 && end >= start ? source.slice(start, end) : '';
}

function proveMutation(label, src, mutate, predicate) {
  const mutant = mutate(src);
  if (mutant === src) { failures.push(`${label}: mutation was a no-op (guard has no teeth)`); return; }
  if (predicate(mutant)) { failures.push(`${label}: mutation did not trip the assertion`); return; }
  mutationsProven++;
}

                                                                              
                                                                           
                                                                              
const REMOVE_SIG = 'async function remove(r: Routine) {';

function p1RoutineDeleteIsSafe(rawSrc) {
  const body = block(codeOnly(rawSrc), REMOVE_SIG);
  if (!body) return false;
  const iCancel = at(body, 'autonomous.cancel(');
  const iPersist = at(body, 'persist(');
  if (!Number.isFinite(iCancel) || !Number.isFinite(iPersist) || iPersist < iCancel) return false;
                                                                                      
  if (!resultIsConsumed(body, 'window.api.autonomous.cancel(')) return false;
                                                   
  if (/catch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(body)) return false;
                                                                            
                                                           
  const between = body.slice(iCancel, iPersist);
  const iReturn = at(between, /\breturn;/);
  if (!Number.isFinite(iReturn)) return false;
  const iMsg = at(between, 'setMsg(');
  return Number.isFinite(iMsg) && iMsg < iReturn;
}

need(p1RoutineDeleteIsSafe(routines), 'P1-1 (R-07): remove() must consume the autonomous.cancel result, surface a failure via setMsg and return BEFORE persist() deletes the routine');
                                                                                      
need(has(block(codeOnly(routines), REMOVE_SIG) || '', /window\.api\.autonomous\.cancel\(r\.id\)/), 'P1-1 (R-07): remove() must still cancel the running job');

proveMutation('P1-1 swallow-the-error', routines,
  (s) => s.replace('stopped = (await window.api.autonomous.cancel(r.id)) === true;', 'await window.api.autonomous.cancel(r.id);'),
  p1RoutineDeleteIsSafe);
proveMutation('P1-1 delete-anyway', routines,
  (s) => s.replace(/\n( +)\}\);\n +return;\n/, '\n$1});\n'),                                            
  p1RoutineDeleteIsSafe);
proveMutation('P1-1 empty-catch', routines,
  (s) => s.replace('      } catch (e) {\n        cancelError = e instanceof Error ? e.message : String(e);\n      }', '      } catch (e) { }'),
  p1RoutineDeleteIsSafe);

                                                                              
                                                                               
                                                                              
const CLOSE_SIG = 'const closeActive = useCallback(async (id: string) => {';

function p1EmbedCloseIsHonest(rawSrc) {
  const body = block(codeOnly(rawSrc), CLOSE_SIG);
  if (!body) return false;
                                                                                   
                                                              
  if (!resultIsConsumed(body, 'window.api?.embed?.close?.(')) return false;
                                                                             
                                                                        
  const iOk = at(body, /\w+\?\.ok !== true/);
  if (!Number.isFinite(iOk)) return false;
  const iRemove = at(body, /\bremove\(id\)/);
  if (!Number.isFinite(iRemove) || iRemove < iOk) return false;
                                                                         
  const between = body.slice(iOk, iRemove);
  if (!/\breturn;/.test(between)) return false;
  if (!/setCloseError\(/.test(between)) return false;
  if (/catch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(body)) return false;
  return true;
}

need(p1EmbedCloseIsHonest(embedHost), 'P1-2 (R-05): the embed Close handler must bind the close result, require ok === true, surface the failure and keep the store record otherwise');
need(/closeError/.test(embedHost.slice(embedHost.indexOf('return ('))), 'P1-2 (R-05): the close failure must be RENDERED, not just stored');
                                                                                  
                                                                              
                                                                               
need(!/aria-[a-z]+|role=/.test(embedHost), 'P1-2: EmbedHost must stay free of aria-/role= while its KNOWN_A11Y_DEBT waiver stands');

proveMutation('P1-2 unbound-close', embedHost,
  (s) => s.replace('res = await window.api?.embed?.close?.(id);', 'await window.api?.embed?.close?.(id);'),
  p1EmbedCloseIsHonest);
proveMutation('P1-2 truthy-ok', embedHost,
                                                                              
  (s) => s.replace('res?.ok !== true', 'res?.ok === false'),
  p1EmbedCloseIsHonest);
proveMutation('P1-2 remove-anyway', embedHost,
                                                                                         
  (s) => s.replace(/\n +return;\n( +)\}\n( +)remove\(id\);/, '\n$1}\n$2remove(id);'),
  p1EmbedCloseIsHonest);

                                                                              
                                                                                 
                                                                              
const CREDENTIAL_SAVES = [
  { name: 'Anthropic', sig: 'async function saveAnthropicKey() {', busy: 'setApiKeySaving', err: 'setApiKeyError', ok: 'setSaved(true)', call: 'window.api.settings.set({ apiKey: nextKey })' },
  { name: 'Moonshot', sig: 'async function saveMoonshot() {', busy: 'setMoonshotSaving', err: 'setMoonshotError', ok: 'setMoonshotSaved(true)', call: 'window.api.settings.set({ moonshotApiKey: nextKey })' },
  { name: 'xAI', sig: 'async function saveXaiApiKey() {', busy: 'setXaiSaving', err: 'setXaiError', ok: 'setXaiSaved(true)', call: 'window.api.settings.set({ xaiApiKey: nextKey })' },
];

function credentialSaveIsHonest(rawSrc, spec) {
  const body = block(codeOnly(rawSrc), spec.sig);
  if (!body) return false;
  if (!body.includes(spec.call)) return false;                                      
  const iTry = at(body, 'try {');
  const iCatch = at(body, /\bcatch\b/);
  const iFinally = at(body, 'finally {');
  if (!Number.isFinite(iTry) || !Number.isFinite(iCatch) || !Number.isFinite(iFinally)) return false;
                                                   
  if (!new RegExp(`${spec.busy}\\(true\\)`).test(body.slice(0, iTry))) return false;
  if (!new RegExp(`${spec.busy}\\(false\\)`).test(body.slice(iFinally))) return false;
                                                                                    
  const iOk = at(body, spec.ok);
  const iCall = at(body, spec.call);
  if (!(iCall < iOk && iOk < iCatch)) return false;
                                     
  const catchBody = body.slice(iCatch, iFinally);
  if (!new RegExp(`${spec.err}\\(`).test(catchBody)) return false;
  if (/catch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(body)) return false;
  return true;
}

for (const spec of CREDENTIAL_SAVES) {
  need(credentialSaveIsHonest(settings, spec), `P1-3 (R-03): ${spec.name} key save must set a busy flag, clear it in finally, show the success state only after the write resolves, and surface the real error on failure`);
}
                                                                     
need(/disabled=\{[^}]*apiKeySaving/.test(settings), 'P1-3 (R-03): the Anthropic save control must be disabled while the save is in flight');
const anthropicPane = settings.slice(settings.indexOf('const claudeApiKeyPane'), settings.indexOf('const moonshotPane'));
const anthropicSaveButton = openingTagContaining(anthropicPane, 'Button', 'onClick={saveAnthropicKey}');
const anthropicKeyInput = openingTagContaining(anthropicPane, 'Input', 'aria-label="Anthropic Console API key"');
const anthropicRevealButton = openingTagContaining(anthropicPane, 'Button', 'onClick={() => setReveal');
need(/disabled=\{[^}]*apiKeySaving/.test(anthropicSaveButton), 'P1-3 (R-03): the Anthropic save control must be disabled while the save is in flight');
need(/disabled=\{apiKeySaving\}/.test(anthropicKeyInput), 'P1-3 (R-03): the Anthropic key input must lock while a captured value is being saved');
need(/disabled=\{apiKeySaving\}/.test(anthropicRevealButton), 'P1-3 (R-03): the Anthropic reveal control must lock during save');
const anthropicSaveBody = block(codeOnly(settings), CREDENTIAL_SAVES[0].sig) || '';
need(
  at(anthropicSaveBody, 'window.api.settings.set({ apiKey: nextKey })') < at(anthropicSaveBody, 'await refreshAuth()')
    && at(anthropicSaveBody, 'await refreshAuth()') < at(anthropicSaveBody, 'setSaved(true)'),
  'P1-3 (R-03): a successful Anthropic save must refresh global auth before reporting success',
);
need(/apiKeyError/.test(settings.slice(settings.indexOf('saveAnthropicKey'))), 'P1-3 (R-03): the Anthropic save error must be rendered');

proveMutation('P1-3 no-try', settings,
  (s) => {
    const body = block(s, CREDENTIAL_SAVES[0].sig);
    if (!body) return s;
    return s.replace(body, body.replace('try {', 'if (true) {'));
  },
  (m) => credentialSaveIsHonest(m, CREDENTIAL_SAVES[0]));
proveMutation('P1-3 optimistic-success', settings,
  (s) => {
    const body = block(s, CREDENTIAL_SAVES[0].sig);
    if (!body) return s;
    return s.replace(body, body.replace('setApiKeySaving(true);', 'setApiKeySaving(true);\n    setSaved(true);'));
  },
  (m) => {
                                                    
    const body = block(m, CREDENTIAL_SAVES[0].sig) || '';
    return credentialSaveIsHonest(m, CREDENTIAL_SAVES[0]) && at(body, 'setSaved(true)') > at(body, CREDENTIAL_SAVES[0].call);
  });
proveMutation('P1-3 swallowed-error', settings,
  (s) => {
    const body = block(s, CREDENTIAL_SAVES[0].sig);
    if (!body) return s;
    return s.replace(body, body.replace(/setApiKeyError\(error instanceof Error[^;]*;/, ''));
  },
  (m) => credentialSaveIsHonest(m, CREDENTIAL_SAVES[0]));
proveMutation('P1-3 never-disabled', settings,
  (s) => s.replace(/disabled=\{apiKeySaving \|\| \(!apiKey\.trim\(\) && !apiKeySet\)\}/, 'disabled={false}'),
  (m) => {
    const pane = m.slice(m.indexOf('const claudeApiKeyPane'), m.indexOf('const moonshotPane'));
    return /disabled=\{[^}]*apiKeySaving/.test(openingTagContaining(pane, 'Button', 'onClick={saveAnthropicKey}'));
  });
proveMutation('P1-3 editable-during-save', settings,
  (s) => s.replace('          error={apiKeyError || undefined}\n          disabled={apiKeySaving}', '          error={apiKeyError || undefined}'),
  (m) => {
    const pane = m.slice(m.indexOf('const claudeApiKeyPane'), m.indexOf('const moonshotPane'));
    return /disabled=\{apiKeySaving\}/.test(openingTagContaining(pane, 'Input', 'aria-label="Anthropic Console API key"'));
  });
proveMutation('P1-3 reveal-during-save', settings,
  (s) => s.replace('          onClick={() => setReveal((v) => !v)}\n          disabled={apiKeySaving}', '          onClick={() => setReveal((v) => !v)}'),
  (m) => {
    const pane = m.slice(m.indexOf('const claudeApiKeyPane'), m.indexOf('const moonshotPane'));
    return /disabled=\{apiKeySaving\}/.test(openingTagContaining(pane, 'Button', 'onClick={() => setReveal'));
  });
proveMutation('P1-3 stale-auth-after-save', settings,
  (s) => s.replace('      await refreshAuth();\n', ''),
  (m) => {
    const body = block(codeOnly(m), CREDENTIAL_SAVES[0].sig) || '';
    return at(body, 'window.api.settings.set({ apiKey: nextKey })') < at(body, 'await refreshAuth()')
      && at(body, 'await refreshAuth()') < at(body, 'setSaved(true)');
  });

                                                                              
                                                                           
                                                                             
                                                                              
const deadQuickSurfaceIsGone = (src) =>
  !/(?:quick:prompt|quick:submit|quick\.onPrompt|quick\.submit)/.test(codeOnly(src));

need(deadQuickSurfaceIsGone(preload), 'P1-4 (R-01): electron/preload.ts must not revive the dead quick bridge');
need(deadQuickSurfaceIsGone(chat), 'P1-4 (R-01): ChatPane must not consume the dead quick bridge');
need(deadQuickSurfaceIsGone(types), 'P1-4 (R-01): src/types.ts must not declare the dead quick bridge');
need(deadQuickSurfaceIsGone(main), 'P1-4 (R-01): electron/main.ts must not handle either dead quick channel');

proveMutation('P1-4 revived-dead-quick-submit', preload,
  (s) => "const reviveQuickSubmit = (prompt) => ipcRenderer.invoke('quick:submit', prompt);\n" + s,
  deadQuickSurfaceIsGone);

                                                                              
                                                                                 
                                                                      
                                                                        
                                                                       
                                                                             
                                                                              
const storeTwinIsGone = (pre) => { const c = codeOnly(pre); const b = block(c, 'store: {') || ''; return !/store:changed/.test(c) && !/onChanged/.test(b) && /onSessionsChanged/.test(b); };
const interactiveShellIsGone = (pre) => {
  const b = block(codeOnly(pre), '  shell: {') || '';
  return !!b && /run:/.test(b) && !/(start|write|kill|resize|onData|onExit):/.test(b);
};

need(storeTwinIsGone(preload), 'R-02: store.onChanged must stay removed (and its live sibling store.onSessionsChanged must stay)');
need(interactiveShellIsGone(preload), 'R-15: the interactive shell.* bridge (start/write/kill/resize/onData/onExit) must stay removed; only run survives');
need(!/shell\.(start|write|kill|resize|onData|onExit)\(/.test(codeOnly(types)), 'R-15: src/types.ts must not re-declare the removed interactive shell members');
                                                                                                     
need(/ipcMain\.handle\('shell:start', \(\) => false\)/.test(main), 'R-15: main must keep its fail-closed shell:start shim');

proveMutation('R-02 revived-store-twin', preload,
  (s) => s.replace(
    "      return () => ipcRenderer.removeListener('store:sessions-changed', h);\n    },\n",
    "      return () => ipcRenderer.removeListener('store:sessions-changed', h);\n    },\n    onChanged: (cb: (data: unknown) => void) => {\n      const h = (_: unknown, data: unknown) => cb(data);\n      ipcRenderer.on('store:changed', h);\n      return () => ipcRenderer.removeListener('store:changed', h);\n    },\n"),
  storeTwinIsGone);
proveMutation('R-15 revived-interactive-shell', preload,
  (s) => s.replace('  shell: {\n', "  shell: {\n    start: (id: string, cwd?: string) => ipcRenderer.invoke('shell:start', { id, cwd }),\n"),
  interactiveShellIsGone);

                                                                              
if (failures.length) {
  for (const f of failures) console.error(`FAIL: ${f}`);
  console.error(`\nrenderer P1 fixes: ${failures.length} failure(s); ${mutationsProven} mutation(s) proven`);
  process.exit(1);
}
console.log(`renderer P1 fixes OK (R-07, R-05, R-03, R-01); ${mutationsProven} mutations proven`);
