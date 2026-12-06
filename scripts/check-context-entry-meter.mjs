                                                                               
                                                                               
                                                                              
          



import fs from 'node:fs';
import vm from 'node:vm';

const fail = (m) => { console.error(`check-context-entry-meter: FAIL — ${m}`); process.exit(1); };
const read = (p) => fs.readFileSync(p, 'utf8');
const need = (src, re, m) => { if (!re.test(src)) fail(m); };
const no = (src, re, m) => { if (re.test(src)) fail(m); };

const main = read('electron/main.ts');
const cost = read('src/lib/cost.ts');
const types = read('src/types.ts');
const chat = read('src/components/ChatPane.tsx');
const meter = read('src/components/chat/ContextMeter.tsx');
const portal = read('electron/mobilePortal.ts');
const app = read('mobile-portal/web/app.js');
const relay = read('mobile-portal/relay/src/bridge.ts');

                                                                                    
need(main, /let turnEntryContext = 0;/, 'main must declare turnEntryContext (durable round-1 baseline)');
need(main, /if \(!turnEntryContext && rIn \+ rCR \+ rCC > 0\) turnEntryContext = rIn \+ rCR \+ rCC;/,
  'main must capture the FIRST round prompt (input+cache_read+cache_creation, no output) once');
need(main, /context_entry: turnEntryContext \|\| undefined,/, 'cumulativeUsageEmit must forward context_entry');
need(main, /let lastContextEntry = 0;/, 'main must track lastContextEntry for the turn-end push');
no(main, /turnEntryContext = .*\+ rOut/, 'context_entry must NOT include output (that would re-introduce the mid-turn spike)');

                                                                     
need(main, /const stableSystemBreakIdx = systemBlocks\.length - 1;/,
  'main must mark the end of the STABLE system prefix for a 2nd cache breakpoint');
need(main, /if \(stableSystemBreakIdx >= 0 && stableSystemBreakIdx < sys\.length - 1\) \{[\s\S]{0,160}cache_control: EPHEMERAL/,
  'main must apply a 2nd cache_control on the stable system block when volatile blocks were appended');

                                                                                  
need(main, /notifySessionUpdated\(turnPayload\.sessionId, \{ streaming: true, turnId: turnPayload\.requestId \}\)/,
  'turn-start mobile update must stamp turnId');

                                  
need(cost, /export function entryContextFromUsage\(usage: Message\['usage'\], model\?: string\): number/,
  'cost.ts must export entryContextFromUsage');
need(cost, /const raw = cleanTokenCount\(usage\.context_entry\);[\s\S]{0,120}return b\.contextUsed;/,
  'entryContextFromUsage must read context_entry and fall back to peak contextUsed for legacy messages');

                
need(types, /context_entry\?: number/, 'src/types.ts Message.usage must declare context_entry');

                                                         
need(chat, /import \{ contextTokensFromUsage, entryContextFromUsage \} from '\.\.\/lib\/cost';/,
  'ChatPane must import both context helpers');
need(chat, /function contextUsageForSession\(session: Session \| undefined\)[\s\S]{0,1400}totalTokens = entryContextFromUsage\(message\.usage, session\?\.model\)/,
  'shared ChatPane/headless headline (totalTokens) must use entryContextFromUsage (durable)');
need(chat, /let peakTokens = 0;[\s\S]{0,500}peakTokens = contextTokensFromUsage\(message\.usage, session\?\.model\)/,
  'shared ChatPane/headless calculator must compute peakTokens separately');
                                                                               
                                                                                 
                                                                                  
                                                                                 
                                      
need(chat, /const durableRatio = usage\.totalTokens \/ cap;/, 'auto-compaction must compute durableRatio from each session durable entry context');
need(chat, /const shouldFire = durableRatio >= threshold \|\| peakRatio >= 0\.97;/, 'auto-compaction must fire on the durable ratio (peak only as a >=0.97 backstop)');
need(chat, /peakTokens=\{peakTokens\}/, 'ChatPane must pass peakTokens to the ContextMeter');

                                              
need(meter, /peakTokens\?: number/, 'ContextMeter must accept an optional peakTokens prop');
need(meter, /peakTokens > tokens/, 'ContextMeter must show "peak this turn" only when it exceeds the durable headline');

                                                                                                              
need(portal, /private liveTurn = new Map<string, string>\(\);/, 'mobilePortal must track liveTurn per session');
need(portal, /const turnId = turnIdArg \|\| this\.liveTurn\.get\(sessionId\);/,
  'forwardDelta must resolve turnId from the explicit requestId (or liveTurn fallback)');
                                                                                       
                                                                                              
need(portal, /let payload: Frame = \{[\s\S]{0,220}?t: 'delta',[\s\S]{0,220}?\.\.\.\(turnId \? \{ turnId \} : \{\}\),[\s\S]{0,80}?\.\.\.\(msgId \? \{ msgId \} : \{\}\),[\s\S]{0,40}?\};/,
  'forwardDelta must stamp every delta frame with turnId AND msgId (the canonical assistant id)');
need(portal, /forwardDelta\(sessionId: string \| undefined, kind: string, data: unknown, turnIdArg\?: string, msgIdArg\?: string\)/,
  'forwardDelta must accept explicit turnId + msgId args so done + trailing deltas are always stamped with both');
need(main, /const mobileAssistantId = currentAssistantId\.get\(payload\.requestId\);[\s\S]{0,900}?forwardDelta\(payload\.sessionId, kind, portalData, payload\.requestId, mobileAssistantId\)/,
  'main must resolve the canonical assistant id from requestId and pass both identities through the mobile relay projection');
need(portal, /if \(entry\) payload\.contextEntry =/, 'forwardDelta usage must forward contextEntry (durable headline) to the phone');
need(portal, /const bytes = Buffer\.byteLength\(json, 'utf8'\);[\s\S]{0,120}if \(bytes > 990_000\) \{[\s\S]{0,260}return;/,
  'send() must DROP an over-ceiling frame by UTF-8 BYTE length (not UTF-16 code units; a CJK/emoji frame must not slip past and let the relay close the socket)');
need(portal, /const liveTurnId = this\.liveTurn\.get\(sid\);/,
  'session.open must resolve the authoritative live turn before constructing history metadata');
need(portal, /const meta = \{[\s\S]{0,300}streaming: !!liveTurnId, turnId: liveTurnId,/,
  'session.open reply meta must carry the live streaming state + turnId so reopening mid-turn restores the spinner');
                                                                                      
                                                                                       
                                                                                   
need(portal, /const partial = h\.partial === true \|\| \(h\.partial !== false && \(!wantFull \|\| h\.complete === false\)\);/,
  'session.open must derive a partial (lossy-snapshot) flag from the host complete/partial + wantFull');
need(portal, /const meta = \{[\s\S]{0,180}partial,/,
  'session.open meta must include the partial/lossy-snapshot flag');
need(portal, /\.\.\.\(lastFinished\?\.turnId \? \{ lastTurnId: lastFinished\.turnId \} : \{\}\),/,
  'session.open meta must include lastTurnId (the canonical finished-turn identity)');
need(portal, /\.\.\.\(lastFinished\?\.assistantId \? \{ lastAssistantId: lastFinished\.assistantId \} : \{\}\),/,
  'session.open meta must include lastAssistantId (the canonical finished-assistant identity)');

                                                               
need(app, /state\.lastFinalizedTurnId/, 'phone must track lastFinalizedTurnId (sticky finality)');
need(app, /markTurnFinalized/, 'phone must finalize a turn id so stale-turn deltas cannot revive "responding"');
need(app, /contextEntry/, 'phone must consume contextEntry for the durable headline meter');

                                                                      
no(relay, /ws\.close\(1009, "message too big"\)/, 'relay must NOT close the socket on an oversized frame (drop it instead)');
need(relay, /if \(size > MAX_MSG_BYTES\) \{[\s\S]{0,900}return;/, 'relay must drop (return) on an oversized frame');

                                                                                        
                                                                                       
                                                                                      
                                                                                          
                                                                                         
                                                                                        
                                                                                     
                                                                                      
                                                          
                                                                                        

                                                                                               
need(main, /const currentAssistantId = new Map<string, string>\(\);/,
  'main must keep currentAssistantId (requestId -> the stable assistant message id this turn streams into)');
need(main, /if \(turnPayload\.assistantMessageId\) currentAssistantId\.set\(turnPayload\.requestId, turnPayload\.assistantMessageId\);/,
  'beginLiveSessionRequest must register the assistant message id under the requestId');
need(main, /ipcMain\.handle\('claude:setAssistantId',[\s\S]{0,400}currentAssistantId\.set\(requestId, id\);/,
  'a claude:setAssistantId IPC must re-point the canonical assistant id (the steer new-segment case)');
need(main, /if \(!currentAssistantId\.has\(requestId\)\) return false;/,
  'claude:setAssistantId must only update an already-live request (no stale leaks)');
need(main, /currentAssistantId\.delete\(payload\.requestId\);/,
  'main must clear currentAssistantId at turn end (the finally backstop, after `done` carried msgId)');

                                                                                                                    
need(main, /const sessionLastFinished = new Map<string, \{ turnId: string; assistantId\?: string \}>\(\);/,
  'main must track sessionLastFinished per session (the last finished turn + its canonical assistant id)');
need(main, /sessionLastFinished\.set\(turnPayload\.sessionId, \{ turnId: turnPayload\.requestId, assistantId: finishedAssistantId \}\);/,
  'finishLiveSessionRequest must record the finished turn id + its canonical assistant id');

                                                                                                  
no(main, /id: `m\$\{i\}`/,
  'disk-fallback history must NOT use a slice-relative id (`m${i}` breaks the phone dedup across fetches)');
need(main, /const stableId = \(m: \{[\s\S]{0,300}, absIdx: number\): string => \{[\s\S]{0,260}if \(m\.id\) return String\(m\.id\);/,
  'disk-fallback history must derive a STABLE id (prefer durable m.id, else deterministic role+ABSOLUTE-index+ts+content hash — absIdx prevents collisions across two idless messages)');
need(main, /id: stableId\(m, absIdx\),/,
  'disk-fallback history rows must use the stable id (so a streamed bubble matches its persisted copy)');

                                                                                                  
need(chat, /assistantMessageId: assistantId,/,
  'ChatPane must pass assistantMessageId (the persisted assistant Message id) into the claude.chat payload');
need(chat, /window\.api\.claude\.setAssistantId\(reqId, nextId\)/,
  'ChatPane must re-point main\'s canonical assistant id on a mid-turn steer (new segment)');
need(chat, /assistantId = nextId;/,
  'ChatPane must retarget its stream handlers at the new segment id on steer (kept in sync with setAssistantId)');
need(types, /setAssistantId: \(requestId: string, assistantMessageId: string\) => Promise<boolean>;/,
  'src/types.ts must expose the claude.setAssistantId bridge');

                                                                                     
need(app, /function ensureAssistant\(\) \{[\s\S]{0,200}if \(f\.msgId != null\) \{[\s\S]{0,120}assistantMessageById\(f\.msgId\)/,
  'phone applyDelta/ensureAssistant must route a delta to the bubble matching f.msgId (no duplicate shells)');
need(app, /const markSnapshotSettled = \(snap, keepOpenIds\) => \{/,
  'phone reconcile must define markSnapshotSettled (mark settled-snapshot assistants _closed except the active turn)');
need(app, /if \(!keepOpen\) m\._closed = true;/,
  'markSnapshotSettled must close every settled assistant except the kept-open (live) turn');

                                                                                  
need(app, /const isPartial = !!f\.partial;/,
  'phone session.history must read the partial flag');
need(app, /if \(!isPartial\) \{[\s\S]{0,700}replaceMessages\(reconcileHistory\(/,
  'phone must only reconcile/replace the transcript on a NON-partial (full) snapshot (partial is meta-only)');

                                                                                          
                                                                                          
                                                                                    
                                                                                       
need(app, /const sameChat = state\.openId != null && state\.openId === id;/,
  'openChat must detect a same-session reopen (leave -> return)');
need(app, /if \(!sameChat\) \{[\s\S]{0,500}state\.lastFinalizedTurnId = null;/,
  'openChat must reset the current-chat live-turn pointers when switching to a DIFFERENT session');
no(app, /if \(!sameChat\) \{[\s\S]{0,600}state\.finalizedTurnIds\.clear\(\)/,
  'openChat must NOT clear finalizedTurnIds on switch (finality persists across chats; ids globally unique)');

                                                                                  
                                                                                    
const relayHelperStart = app.indexOf('const RELAY_MAX_FRAME_BYTES');
const relayClientStart = app.indexOf('const clientInstanceId', relayHelperStart);
const relayEncodeStart = app.indexOf('function encodeRelayFrame(', relayClientStart);
const relayObjectStart = app.indexOf('const relay =', relayEncodeStart);
if (relayHelperStart < 0 || relayClientStart < 0 || relayEncodeStart < 0 || relayObjectStart < 0) {
  fail('phone shared encodeRelayFrame helper is not extractable');
}
const evaluateRelayEncoder = (source) => {
  const start = source.indexOf('const RELAY_MAX_FRAME_BYTES');
  const client = source.indexOf('const clientInstanceId', start);
  const encodeStart = source.indexOf('function encodeRelayFrame(', client);
  const relayStart = source.indexOf('const relay =', encodeStart);
  const context = { TextEncoder, globalThis: {} };
  context.globalThis = context;
  vm.createContext(context);
  new vm.Script(`${source.slice(start, client)}
    ${source.slice(encodeStart, relayStart)}
    globalThis.__encodeRelayFrame = encodeRelayFrame;
  `).runInContext(context);
  return context.__encodeRelayFrame;
};
try {
  const encodeRelayFrame = evaluateRelayEncoder(app);
  const unicode = encodeRelayFrame({ text: 'é'.repeat(600 * 1024) });
  const small = encodeRelayFrame({ text: 'é' });
  if (unicode.ok !== false || unicode.bytes <= 990 * 1024) {
    fail('phone shared frame guard must reject by UTF-8 bytes, not JavaScript characters');
  }
  if (!small.ok || small.bytes <= small.json.length) {
    fail('phone shared frame guard must expose the real UTF-8 byte count');
  }
  const charCountMutant = app.replace('relayFrameEncoder.encode(json).length', 'json.length');
  if (charCountMutant === app || evaluateRelayEncoder(charCountMutant)({ text: 'é'.repeat(600 * 1024) }).ok !== true) {
    fail('negative self-test: UTF-16 character-count mutant did not demonstrate the byte-cap distinction');
  }
} catch (error) {
  fail(`phone shared encodeRelayFrame runtime failed: ${error instanceof Error ? error.message : String(error)}`);
}
need(app, /send\(t, payload = \{\}, withId = false\)[\s\S]{0,500}encodeRelayFrame\(frame\)/,
  'relay.send must use the shared encodeRelayFrame path');
need(app, /_queueOutbound\(frame\)[\s\S]{0,180}encodeRelayFrame\(frame\)/,
  'the durable queue must use the same shared frame encoder');
need(app, /_flushOutbound\(\)[\s\S]{0,500}encodeRelayFrame\(frame\)/,
  'reconnect flush must re-run the same shared frame encoder');

console.log('check-context-entry-meter: OK — durable entry headline + peak-for-compaction + stable cache breakpoint + turnId/msgId streaming arbitration + canonical assistant-identity chain + partial-non-replacing + relay drop-not-close');
