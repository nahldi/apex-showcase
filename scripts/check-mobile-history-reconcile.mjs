                                                                          
                                                                              
                                                                  
                                                                               
                                       






import fs from 'node:fs';

const fail = (m) => { throw new Error('check-mobile-history-reconcile: ' + m); };
const src = fs.readFileSync('mobile-portal/web/app.js', 'utf-8');
const need = (re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };
const no = (re, m) => { if ((re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

                            
                                                               
                                                                             
                                                                       
                                                                                     
                                                                                            
need(/replaceMessages\(\s*reconcileHistory\(\s*state\.messages\s*,\s*incoming\.map\(normMsg\)/,
  'session.history must assign via reconcileHistory(state.messages, incoming.map(normMsg)) — not clobber');
no(/state\.messages\s*=\s*\(f\.messages\s*\|\|\s*\[\]\)\.map\(normMsg\);/,
  'the old clobbering assignment `state.messages = (f.messages||[]).map(normMsg)` is back — it wipes optimistic/streaming tail');
need(/replaceMessages\(\s*reconcileHistory\(\s*state\.messages\s*,\s*incoming\.map\(normMsg\)[\s\S]{0,500}cacheOpenMessages\(\)/,
  'session.history must refresh the per-session message cache after reconcile');
                                                                               
                                                                               
                                       


need(/else if \(incoming\.length > state\.messages\.length\) \{[\s\S]{0,1700}reconcileHistory\(state\.messages, incoming\.map\(normMsg\), true,/,
  'session.history must reconcile a strictly-longer partial snapshot over existing local content (not drop it)');
need(/function cacheOpenMessages\(\)[\s\S]{0,220}const next = \(state\.messages \|\| \[\]\)\.slice\(-200\)[\s\S]{0,900}state\.msgCache\[state\.openId\] = \(next\.length === 0/,
  'cacheOpenMessages must keep a capped per-session cache with the no-blank guard (an empty view never clobbers a populated cache)');
need(/const cached = \(state\.msgCache\[id\] && state\.msgCache\[id\]\.length\) \? state\.msgCache\[id\] : null;[\s\S]{0,120}const persisted = loadPersistedThread\(id\);[\s\S]{0,220}persisted\.length > cached\.length \? persisted : cached[\s\S]{0,140}replaceMessages\(pick\.slice\(\)\)/,
  'openChat must seed from the LONGER of the per-session cache or the persisted thread (empty cache treated as null → falls through; never blanks)');
need(/function backToChats\(\)[\s\S]{0,140}cacheOpenMessages\(\)/,
  'backToChats must cache the open messages before closing the chat');
                                                                                   
                                                                                  
                                                                                 
                                                                                
                                                                                       
                           
need(/case 'done':[\s\S]{0,700}cacheOpenMessages\(\)/,
  'done delta must cache the settled reply for later reopen (cacheOpenMessages in the done case)');
                                                                         
need(/if\s*\(\s*!hasPendingTurn\(\)\s*\)\s*\{\s*state\.streaming\s*=\s*false;\s*setComposerStreaming\(false\);\s*\}/,
  'session.history must only clear streaming when !hasPendingTurn() (else it flips "responding" -> Send mid-turn)');
                                                                  
need(/function localMsg\(init\)\s*\{\s*const m = normMsg\(init\);\s*m\._local = true;\s*return m;\s*\}/,
  'localMsg() optimistic tagger missing');
                                                                                            
no(/push\(normMsg\(\{ role: 'user'/, 'an optimistic user send still uses normMsg instead of localMsg (won\'t survive a resync)');
                                                                
                                                                                
                                                                              
                                                           
const localCount = (src.match(/localMsg\(\s*\{\s*role:\s*'user'/g) || []).length;
if (localCount < 4) fail(`expected >=4 optimistic localMsg user constructions, found ${localCount}`);
need(/function onSend\(\)[\s\S]{0,1800}const msg = localMsg\(\{ role: 'user'[\s\S]{0,180}appendChronologicalUserTurn\(msg\)/,
  'fresh sends must tag the user row and append it chronologically');
need(/function onSteerNow\(\)[\s\S]{0,3600}appendChronologicalUserTurn\(localMsg\(\{ role: 'user'/,
  'live steers must tag the user row and append it chronologically');
need(/function flushQueue\(\)[\s\S]{0,2200}appendChronologicalUserTurn\(localMsg\(\{ role: 'user'/,
  'automatic queue flush must tag the user row and append it chronologically');
need(/function appendAcceptedQueuedMessage\([\s\S]{0,650}appendChronologicalUserTurn\(localMsg\(\s*\{\s*role: 'user'/,
  'accepted queued-chip actions must tag the user row and append it chronologically');

                                                     
function extract(name) {
  const start = src.indexOf(`function ${name}(`);
  if (start < 0) fail('source not found: ' + name);
  let i = src.indexOf('{', start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) { i++; break; } }
  }
  return src.slice(start, i);
}
const body = extract('hasPendingTurn') + '\n' + extract('newestAssistantIndexByTimestamp') + '\n' +
  extract('preserveLocalProse') + '\n' + extract('reconcileHistory') +
  '\nreturn { reconcileHistory, hasPendingTurn };';
function run(local, incoming, streaming, partial) {
  const state = { messages: local, streaming: !!streaming };
  const m = new Function('state', body)(state);
  return { result: m.reconcileHistory(local, incoming, partial), pending: m.hasPendingTurn() };
}
const U = (c, l) => ({ role: 'user', content: c, _local: !!l });
const A = (c, closed, id) => ({ role: 'assistant', content: c, _closed: !!closed, thinking: '', toolCalls: [], ...(id ? { id } : {}) });
const ids = (a) => a.map((m) => m.role[0] + ':' + (m.content || '') + (m._local ? '*' : '') + (m.role === 'assistant' && !m._closed ? '~' : ''));
const expect = (label, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) fail(`${label}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };

                                                               
expect('fresh-open', ids(run([], [U('old'), A('hi', true)], false).result), ['u:old', 'a:hi']);
                                                                      
expect('empty-snapshot-keeps-local', ids(run([U('old'), A('hi', true)], [], false).result), ['u:old', 'a:hi']);
                                                                             
expect('shorter-snapshot-keeps-local', ids(run([U('one'), A('two', true), U('three')], [U('one')], false).result),
  ['u:one', 'a:two', 'u:three']);
                                                                              
expect('longer-snapshot-replaces-local', ids(run([U('one')], [U('one'), A('two', true)], false).result), ['u:one', 'a:two']);
                                                                                                     
{ const r = run([U('old'), A('hi', true), U('hey', true), A('respo')], [U('old'), A('hi', true)], true);
  expect('mid-send-keep', ids(r.result), ['u:old', 'a:hi', 'u:hey*', 'a:respo~']);
  if (r.pending !== true) fail('mid-send must report hasPendingTurn=true'); }
                                                                                                   
expect('caught-up-user', ids(run([U('old'), U('hey', true), A('respo')], [U('old'), U('hey')], true).result),
  ['u:old', 'u:hey', 'a:respo~']);
                                                                                    
{ const r = run([U('old'), U('hey', true), A('full', true)], [U('old'), U('hey'), A('full', true)], false);
  expect('done-resync', ids(r.result), ['u:old', 'u:hey', 'a:full']);
  if (r.pending !== false) fail('settled turn must report hasPendingTurn=false'); }
                                                                                            
expect('drop-empty-shell', ids(run([U('old'), U('hey', true), A('')], [U('old'), U('hey'), A('done', true)], true).result),
  ['u:old', 'u:hey', 'a:done']);
                                                                                      
                                                                                    
                                                                                          
                                                                                           
                                                                                          
expect('empty-snapshot-row-restores-local-prose',
  ids(run([U('q'), A('full reply', true, 'a1')], [U('q'), A('', true, 'a1')], false).result),
  ['u:q', 'a:full reply']);
                                                                              
                                                               
                                                                              



expect('partial-adopts-new-trailing',
  ids(run([U('q1'), A('r1', true)], [U('q1'), A('r1', true), U('q2'), A('r2', true)], false, true).result),
  ['u:q1', 'a:r1', 'u:q2', 'a:r2']);
                                                                                     
                                                                                   
expect('partial-shorter-keeps-local',
  ids(run([U('q1'), A('r1', true), U('q2'), A('r2', true)], [U('q1'), A('r1', true)], false, true).result),
  ['u:q1', 'a:r1', 'u:q2', 'a:r2']);

                                                                              
                                                                               
                                                                               
                   



{
  const Aid = (c, closed, id) => ({ role: 'assistant', content: c, _closed: !!closed, id, thinking: '', toolCalls: [] });
  const st = { messages: null, streaming: true };
  const fns = new Function('state', body)(st);
  const r = fns.reconcileHistory(
    [U('keep', true), Aid('Filing the report now, repo created', false, 'X')],
    [U('keep'), Aid('Working', false, 'X')], false, { activeStreaming: true, activeAssistantId: 'X' });
  expect('live-prose-not-blanked', ids(r), ['u:keep', 'a:Filing the report now, repo created~']);
  const r2 = fns.reconcileHistory(
    [U('keep', true), Aid('Filing', false, 'X')],
    [U('keep'), Aid('Filing the full persisted reply', false, 'X')], false, { activeStreaming: true, activeAssistantId: 'X' });
  expect('live-prose-longer-snapshot-wins', ids(r2), ['u:keep', 'a:Filing the full persisted reply~']);
}

console.log('check-mobile-history-reconcile: OK (contract + 9 lifecycle behaviours)');
