                            
                                                                              
                                                                           
                                                                               
                                                                       
                                                                      
                                                                                
                                                                    
                                                                           
                                                           
  
                                                                           
                                                                                
                                                           
  
                                                                               
                                                                                 
                                                                                
                                                                                  
                                                                             
                                                                               
  
                                                                            
                                                                                
                                                                              
                                                                              
                                                                 
                                                                              
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-chatwire-'));
let failures = 0;
const ok = (m) => console.log('  \u2713 ' + m);
const fail = (m) => { failures++; console.log('  \u2717 ' + m); };

try {

async function bundle(rel, mutate) {
  let contents = readFileSync(join(root, rel), 'utf8');
  if (mutate) contents = mutate(contents);
  const outfile = join(tmp, rel.replace(/[\\/]/g, '_') + (mutate ? '.mut' : '') + '.mjs');
  await build({
    stdin: { contents, resolveDir: join(root, dirname(rel)), sourcefile: rel, loader: 'ts' },
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

const fixtureMutation = process.argv.includes('--mutate-drop-woken-voice')
  ? 'drop-woken-voice'
  : (process.env.APEX_CHATROOM_WIRING_MUTATION || '');

async function loadLibs({ mutateLoop, mutateParts } = {}) {
  const loop = await bundle('src/lib/chatroomLoop.ts', mutateLoop);
  const parts = await bundle('src/lib/participants.ts', (mutateParts || fixtureMutation === 'drop-woken-voice')
    ? (source) => {
        let next = mutateParts ? mutateParts(source) : source;
        if (fixtureMutation === 'drop-woken-voice') {
          next = next.replace(
            /export function wokenVoicePreamble\(fromName: string\): string \{[\s\S]*?\n\}/,
            "export function wokenVoicePreamble(_fromName: string): string { return ''; }",
          );
        }
        return next;
      }
    : undefined);
  return {
    planNextWake: loop.planNextWake,
    initialWakeState: loop.initialWakeState,
    wakeUserMarker: loop.wakeUserMarker,
    clampMaxHops: loop.clampMaxHops,
    resolveTurnTargets: parts.resolveTurnTargets,
    PRIMARY_ID: parts.PRIMARY_ID,
    participantHandle: parts.participantHandle,
    projectHistoryFor: parts.projectHistoryFor,
    chatroomPreamble: parts.chatroomPreamble,
    wokenVoicePreamble: parts.wokenVoicePreamble,
  };
}

let nid = 0;
const nanoid = () => `m${nid++}`;

                                                                               
                                                                            
                                                              
function finishedTurnTextModel(messages, finishedAssistantId, finishedAuthorId, PRIMARY_ID) {
  const idx = messages.findIndex((m) => m.id === finishedAssistantId);
  if (idx < 0) return '';
  const byFinished = (m) => m.role === 'assistant' &&
    (finishedAuthorId === PRIMARY_ID ? (!m.authorId || m.authorId === PRIMARY_ID) : m.authorId === finishedAuthorId);
  let start = idx;
  for (let i = idx - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'user') { if (m.steered) continue; break; }
    if (!byFinished(m)) break;
    start = i;
  }
  return messages.slice(start, idx + 1).filter(byFinished).map((m) => m.content || '').join('\n');
}

                                                               
                                                                                   
                                                                                  
                                                                                  
                                                                                   
                                                                                 
                                                                                
function makeRoom(libs, { chainCreation = 'fixed', safetyCap = 400, finishedTextMode = 'turn' } = {}) {
  const { planNextWake, initialWakeState, wakeUserMarker, resolveTurnTargets, PRIMARY_ID, participantHandle } = libs;

  return function run({ session, humanText, scripts, interrupt = 'none', stopAfterTurn = null }) {
    const store = { getState: () => state };
    const state = { sessions: [session] };
    session.messages = session.messages || [];
    const chatroomChains = new Map();
    const woken = [];
    const transcript = [];
    let turns = 0;

    const scriptIdx = {};
    const nextLine = (authorId) => {
      const arr = scripts[authorId] || [];
      const i = scriptIdx[authorId] || 0; scriptIdx[authorId] = i + 1;
      return arr[i] !== undefined ? arr[i] : '';
    };
    const syntheticPrimary = (m, p, e, name) => ({
      id: PRIMARY_ID, name: name || 'primary', handle: participantHandle(name || 'primary'),
      provider: p || 'claude', model: m, effort: e || 'high', color: '#8b8b8b', active: true, isPrimary: true,
    });
    const addMessage = (sid, msg) => { session.messages.push(msg); };
    const stopChatroomChain = (sid) => { chatroomChains.delete(sid); };

    function fireChatroomTurn(sid, chain, entry, roster) {
      chain.liveTargetId = entry.targetId;
      const nameOf = (id) => (id === PRIMARY_ID
        ? (store.getState().sessions.find((x) => x.id === sid)?.primaryName || 'primary')
        : (roster.find((p) => p.id === id)?.name || 'agent'));
      if (entry.wake) {
        const marker = wakeUserMarker(nameOf(entry.wake.fromId), nameOf(entry.wake.toId));
        addMessage(sid, { id: nanoid(), role: 'user', content: marker, agentWake: entry.wake });
      }
      dispatchTurn(sid, entry.targetId);
    }

                                                               
    function advanceChatroomChain(sid, finishedAuthorId, finishedAssistantId) {
      const live = store.getState().sessions.find((x) => x.id === sid);
      const roster = live?.participants || [];
      if (!live || !roster.length) { stopChatroomChain(sid); return; }
      const chain = chatroomChains.get(sid);
      if (!chain || chain.stopped) { stopChatroomChain(sid); return; }
      const finishedText = finishedTextMode === 'last-message'
        ? (live.messages.find((m) => m.id === finishedAssistantId)?.content || '')
        : finishedTurnTextModel(live.messages, finishedAssistantId, finishedAuthorId, PRIMARY_ID);
      const plan = planNextWake({
        finishedAuthorId, finishedText,
        participants: [syntheticPrimary(live.model, live.provider, live.effort, live.primaryName), ...roster],
        chatMode: live.chatMode || 'mention', state: chain.wake, maxHops: live.chatMaxHops,
      });
      chain.wake = plan.nextState;
      if (!plan.stop) {
        const queued = new Set(chain.queue.map((q) => q.targetId));
        const hop = plan.nextState.hop;
        for (const id of plan.targets || []) {
          if (id === finishedAuthorId || queued.has(id)) continue;
          queued.add(id);
          chain.queue.push({ targetId: id, wake: { fromId: finishedAuthorId, toId: id, hop } });
        }
      }
      for (let next = chain.queue.shift(); next; next = chain.queue.shift()) {
        const okTarget = next.targetId === PRIMARY_ID || roster.some((p) => p.id === next.targetId && p.active);
        if (!okTarget) continue;
        fireChatroomTurn(sid, chain, next, roster);
        return;
      }
      stopChatroomChain(sid);
    }

    function dispatchTurn(sid, authorId) {
      if (turns++ > safetyCap) return;                                           
      woken.push(authorId);
                                                                                   
                                                                                   
                                                                          
                                                                        
      const line = nextLine(authorId);
      const segs = Array.isArray(line) ? line : [line];
      let assistantId = null;
      const finalize = () => {
        segs.forEach((seg, k) => {
          if (k > 0) addMessage(sid, { id: nanoid(), role: 'user', content: '[steer]', steered: true });
          assistantId = nanoid();
          addMessage(sid, { id: assistantId, role: 'assistant', content: seg, authorId: authorId === PRIMARY_ID ? undefined : authorId });
        });
        transcript.push({ authorId, content: segs.join(' / ') });
      };
                                                                               
                                                                              
                                                                                  
      if (stopAfterTurn === turns) {
        if (interrupt === 'no-finalize') { stopChatroomChain(sid); return; }
        if (interrupt === 'finalize-after-stop') { stopChatroomChain(sid); finalize(); advanceChatroomChain(sid, authorId, assistantId); return; }
      }
      finalize();
      advanceChatroomChain(sid, authorId, assistantId);
    }

                                                                      
    const s = session; const sid = s.id; const text = humanText;
    addMessage(sid, { id: nanoid(), role: 'user', content: text });
    const roster = s.participants || [];
    let turnParticipant = null;
    if (roster.length) {
      const routingRoster = [syntheticPrimary(s.model, s.provider, s.effort, s.primaryName), ...roster];
      const targets = Array.from(new Set(resolveTurnTargets(text, routingRoster, s.chatMode || 'mention')));
      const first = targets[0] || PRIMARY_ID;
      if (first !== PRIMARY_ID) turnParticipant = roster.find((p) => p.id === first) || null;
      const humanMentionsSomeone = first !== PRIMARY_ID || targets.length > 1;
      const create = chainCreation === 'fixed' || humanMentionsSomeone;
      if (create) {
        const wakeSeed = initialWakeState();
        wakeSeed.woken.push(...targets);
        chatroomChains.set(sid, { queue: targets.slice(1).map((targetId) => ({ targetId })), wake: wakeSeed, originText: text, liveTargetId: first });
      }
    }
    dispatchTurn(sid, turnParticipant ? turnParticipant.id : PRIMARY_ID);
    return { woken, chainLeft: chatroomChains.has(sid), transcript, turns };
  };
}

const P = (id, name, active = true) => ({ id, name, handle: '@' + name.toLowerCase().replace(/[^a-z0-9]+/g, ''), provider: 'claude', model: 'claude-fable-5', effort: 'high', color: '#888', active });
const sess = (patch) => ({ id: 's', model: 'claude-fable-5', provider: 'claude', effort: 'high', primaryName: 'Lux', chatMode: 'mention', participants: [], messages: [], ...patch });

console.log('check:chatroom-wiring');
const libs = await loadLibs();
const PRIMARY_ID = libs.PRIMARY_ID;
const run = makeRoom(libs);

                                                                                       
{
  const yara = P('yara', 'Yara');
  const r = run({ session: sess({ participants: [yara] }), humanText: 'hey lux what is the plan',
    scripts: { [PRIMARY_ID]: ['@yara looping you in on this'], yara: ['on it, lux'] } });
  r.woken.includes('yara')
    ? ok('WK-01 primary-from-PLAIN-message "@yara" WAKES yara (the reported bug)')
    : fail('WK-01 primary "@yara" from a plain send did NOT wake yara: ' + JSON.stringify(r.woken));
}
                                                                                      
{
  const yara = P('yara', 'Yara');
  const r = run({ session: sess({ participants: [yara] }), humanText: '@yara kick us off',
    scripts: { yara: ['@lux your move'], [PRIMARY_ID]: ['done'] } });
  r.woken.includes(PRIMARY_ID)
    ? ok('WK-02 participant "@lux" wakes the primary')
    : fail('WK-02 participant did not wake the primary: ' + JSON.stringify(r.woken));
}
                                        
{
  const yara = P('yara', 'Yara'); const zane = P('zane', 'Zane');
  const r = run({ session: sess({ participants: [yara, zane] }), humanText: '@yara start',
    scripts: { yara: ['@zane thoughts?'], zane: ['yep'] } });
  r.woken.includes('zane')
    ? ok('WK-03 participant "@zane" wakes another participant')
    : fail('WK-03 participant->participant failed: ' + JSON.stringify(r.woken));
}
                                                                            
{
  const yara = P('yara', 'Yara'); const zane = P('zane', 'Zane');
  const r = run({ session: sess({ participants: [yara, zane] }), humanText: 'team sync please',
    scripts: { [PRIMARY_ID]: ['@yara @zane thoughts?'], yara: ['a'], zane: ['b'] } });
  r.woken.includes('yara') && r.woken.includes('zane')
    ? ok('WK-04 primary fan-out "@yara @zane" from a plain send wakes BOTH')
    : fail('WK-04 fan-out from plain primary failed: ' + JSON.stringify(r.woken));
}
                                                                                      
{
  const yara = P('yara', 'Yara');
  const r = run({ session: sess({ participants: [yara], chatMaxHops: 3 }), humanText: 'go',
    scripts: { [PRIMARY_ID]: Array(30).fill('@yara again'), yara: Array(30).fill('@lux again') } });
  const wakeCount = r.woken.length - 1;                                  
  wakeCount <= 3 && !r.chainLeft
    ? ok(`WK-05 back-and-forth terminates at hop cap 3 (wakes=${wakeCount}, chain cleared)`)
    : fail(`WK-05 did not terminate at hop cap: wakes=${wakeCount} chainLeft=${r.chainLeft} woken=${JSON.stringify(r.woken)}`);
}
                                                                                 
                                                                               
                                                                                
{
  const yara = P('yara', 'Yara');
  const r = run({ session: sess({ participants: [yara], chatMaxHops: 0 }), humanText: 'talk it out',
    scripts: { [PRIMARY_ID]: Array(500).fill('@yara keep going'), yara: Array(500).fill('@lux keep going') } });
  r.turns > 50 && r.chainLeft
    ? ok(`WK-06 chatMaxHops=0 is INFINITE: ran ${r.turns} turns (>> default 6) without a ceiling`)
    : fail(`WK-06 infinite hops capped early: turns=${r.turns} chainLeft=${r.chainLeft}`);
                                                                                    
  const s = run({ session: sess({ participants: [yara], chatMaxHops: 0 }), humanText: 'talk it out',
    scripts: { [PRIMARY_ID]: Array(500).fill('@yara keep going'), yara: Array(500).fill('@lux keep going') },
    interrupt: 'no-finalize', stopAfterTurn: 8 });
  !s.chainLeft && s.turns === 8
    ? ok('WK-06 Stop cleanly halts an INFINITE chain (chain cleared at turn 8, no runaway)')
    : fail(`WK-06 Stop did not halt the infinite chain: turns=${s.turns} chainLeft=${s.chainLeft}`);
}
                                                                                              
{
  const yara = P('yara', 'Yara');
                                                                         
  const a = run({ session: sess({ participants: [yara] }), humanText: 'hey lux',
    scripts: { [PRIMARY_ID]: ['@yara looping you in'], yara: ['x'] }, interrupt: 'no-finalize', stopAfterTurn: 1 });
                                                                                            
  const b = run({ session: sess({ participants: [yara] }), humanText: 'hey lux',
    scripts: { [PRIMARY_ID]: ['@yara looping you in'], yara: ['x'] }, interrupt: 'finalize-after-stop', stopAfterTurn: 1 });
  (!a.woken.includes('yara') && !a.chainLeft && !b.woken.includes('yara') && !b.chainLeft)
    ? ok('WK-07 stopped-mid-stream: no wake fires and no dangling chain (both cancel paths)')
    : fail(`WK-07 stop leaked a wake/chain: a=${JSON.stringify(a.woken)}/${a.chainLeft} b=${JSON.stringify(b.woken)}/${b.chainLeft}`);
}
                                                                             
                                                                             
                      

{
  const yara = P('yara', 'Yara');
  const r = run({ session: sess({ participants: [yara] }), humanText: 'hey lux keep working',
    scripts: { [PRIMARY_ID]: [['@yara looping you in on this', 'ok, continuing after your steer']], yara: ['on it, lux'] } });
  r.woken.includes('yara')
    ? ok('WK-08 multi-segment turn: "@yara" in segment 1 (not the last message) still WAKES yara')
    : fail('WK-08 multi-segment "@yara" dropped — whole-turn parse missing: ' + JSON.stringify(r.woken));
}

                                                                                
                                                                                 
                                                                                
                                                                            
                                                                               
                                                                                
                                                                             
                                                                                
                                                                    
{
                                                                              
                                                                          
                                                                              
                                                                              
  const extractFn = (src, name) => {
    const sig = new RegExp('function ' + name + '\\s*\\(');
    const m = sig.exec(src);
    if (!m) throw new Error('extractFn: ' + name + ' not found');
    const open = src.indexOf('{', m.index);
    let depth = 0;
    for (let j = open; j < src.length; j++) {
      const ch = src[j];
      if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) return src.slice(m.index, j + 1);
    }
    throw new Error('extractFn: unbalanced braces for ' + name);
  };
  let fttSeq = 0;
  const bundleFinishedTurnText = async (mutate) => {
    const cp = readFileSync(join(root, 'src/components/ChatPane.tsx'), 'utf8');
    let fn = extractFn(cp, 'finishedTurnText');
    if (mutate) fn = mutate(fn);
    const contents = `const PRIMARY_ID = ${JSON.stringify(PRIMARY_ID)};\n${fn}\nexport { finishedTurnText };\n`;
    const outfile = join(tmp, `ftt_${fttSeq++}.mjs`);
    await build({ stdin: { contents, resolveDir: join(root, 'src/components'), sourcefile: 'ftt.ts', loader: 'ts' },
      outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
    return (await import(pathToFileURL(outfile).href)).finishedTurnText;
  };

  const primaryP = { id: PRIMARY_ID, name: 'Lux', handle: '@lux', provider: 'claude', model: 'claude-fable-5', effort: 'high', color: '#888', active: true, isPrimary: true };
  const yara = P('yara', 'Yara'); const zane = P('zane', 'Zane');
  const routing = [primaryP, yara, zane];
  const wakes = (ftt, msgs, finishedId, author) =>
    libs.planNextWake({ finishedAuthorId: author, finishedText: ftt(msgs, finishedId, author),
      participants: routing, chatMode: 'mention', state: libs.initialWakeState() }).targets || [];

                                                                            
                                                                      
  const p1 = [ { id: 'u0', role: 'user', content: 'hey lux' },
    { id: 'a1', role: 'assistant', content: 'working on it', frameId: 'frP1' },
    { id: 'info', role: 'assistant', content: '### Routine fired: deploy\n@yara ping now' },
    { id: 'a2', role: 'assistant', content: 'all done', frameId: 'frP1' } ];
  const p2 = [ { id: 'u0', role: 'user', content: 'hey lux' },
    { id: 'a1', role: 'assistant', content: '@yara looping you in', frameId: 'frP2' },
    { id: 'info', role: 'assistant', content: '### Routine fired: x' },
    { id: 'a2', role: 'assistant', content: 'continuing after steer', frameId: 'frP2' } ];
  const q1 = [ { id: 'u0', role: 'user', content: '@zane start' },
    { id: 'z1', role: 'assistant', authorId: 'zane', content: 'thinking', frameId: 'frQ1' },
    { id: 'info', role: 'assistant', content: '### Routine fired: y\n@yara ping now' },
    { id: 'z2', role: 'assistant', authorId: 'zane', content: 'no comment', frameId: 'frQ1' } ];
  const q2 = [ { id: 'u0', role: 'user', content: '@yara start' },
    { id: 'y1', role: 'assistant', authorId: 'yara', content: '@zane your thoughts?', frameId: 'frQ2' },
    { id: 'info', role: 'assistant', content: '### Routine fired: z' },
    { id: 'y2', role: 'assistant', authorId: 'yara', content: 'anyway continuing', frameId: 'frQ2' } ];

  const ftt = await bundleFinishedTurnText(null);
  const p1w = wakes(ftt, p1, 'a2', PRIMARY_ID);
  const p2w = wakes(ftt, p2, 'a2', PRIMARY_ID);
  const q1w = wakes(ftt, q1, 'z2', 'zane');
  const q2w = wakes(ftt, q2, 'y2', 'yara');
  !p1w.includes('yara')
    ? ok('WK-09a primary turn: interleaved frameless "@yara" info does NOT false-wake yara')
    : fail('WK-09a primary FALSE wake from frameless info: ' + JSON.stringify(p1w));
  p2w.includes('yara')
    ? ok('WK-09b primary turn: same-frame segment-1 "@yara" (info interleaved) still WAKES yara')
    : fail('WK-09b primary lost segment 1: ' + JSON.stringify(p2w));
  !q1w.includes('yara')
    ? ok('WK-09c participant turn: interleaved frameless "@yara" info does NOT false-wake yara')
    : fail('WK-09c participant FALSE wake from frameless info: ' + JSON.stringify(q1w));
  q2w.includes('zane')
    ? ok('WK-09d participant turn: same-frame segment-1 "@zane" (info interleaved) still WAKES zane')
    : fail('WK-09d participant lost segment 1: ' + JSON.stringify(q2w));

                                                                                 
                                                                               
                                                                            
  const cpSrc = readFileSync(join(root, 'src/components/ChatPane.tsx'), 'utf8');
  const anchorRe = /const frameId = messages\[idx\]\.frameId;/;
  if (!anchorRe.test(cpSrc)) {
    fail('WK-09 teeth: frame-anchor line not found in ChatPane.tsx — guard is stale, FIX IT');
  } else {
    const legacy = await bundleFinishedTurnText((fn) => fn.replace(anchorRe, 'const frameId = undefined;'));
    const tP1 = wakes(legacy, p1, 'a2', PRIMARY_ID);                                                    
    const tQ2 = wakes(legacy, q2, 'y2', 'yara');                                                             
    (tP1.includes('yara') && !tQ2.includes('zane'))
      ? ok('WK-09 teeth: non-frame walk FALSE-wakes yara (primary) AND loses zane (participant) — WK-09 bites')
      : fail(`WK-09 teeth FAILED: bugs not reproduced (falseWake=${tP1.includes('yara')} lostSegment=${!tQ2.includes('zane')})`);
  }
                                                                              
                                                                          
  /const frameId = messages\[idx\]\.frameId;[\s\S]{0,260}?m\.frameId === frameId && byFinished\(m\)/.test(cpSrc)
    ? ok('WK-09 static: finishedTurnText anchors collection to the finished frameId')
    : fail('WK-09 static: frame anchoring not found in finishedTurnText');
}

                                                                       
                                                                                  
                                                                                 
                                                                               
                                                                           
{
  const yara = P('yara', 'Yara');
  const wake = { fromId: 'yara', toId: PRIMARY_ID, hop: 1 };
  const marker = libs.wakeUserMarker('Yara', 'Lux');
  const voice = typeof libs.wokenVoicePreamble === 'function'
    ? libs.wokenVoicePreamble('Yara')
    : '';
  const wakeMessages = [
    { id: 'y-reply', role: 'assistant', authorId: 'yara', content: '@lux your take?' },
    { id: 'wake-lux', role: 'user', content: marker, agentWake: wake },
  ];
  const wakeProjection = libs.projectHistoryFor(PRIMARY_ID === wake.toId ? null : yara, wakeMessages, [yara], { handle: 'lux' });
  const luxVoice = typeof libs.wokenVoicePreamble === 'function'
    ? libs.wokenVoicePreamble('Lux')
    : '';
  const participantMarker = libs.wakeUserMarker('Lux', 'Yara');
  const participantProjection = libs.projectHistoryFor(yara, [
    { id: 'lux-reply', role: 'assistant', content: '@yara your take?' },
    { id: 'wake-yara', role: 'user', content: participantMarker, agentWake: { fromId: PRIMARY_ID, toId: 'yara', hop: 1 } },
  ], [yara], { handle: 'lux' });
  const operatorProjection = libs.projectHistoryFor(null, [
    ...wakeMessages,
    { id: 'human-next', role: 'user', content: 'Lux, now answer me directly.' },
  ], [yara], { handle: 'lux' });
  const projectedWake = wakeProjection.map((m) => m.content).join('\n');
  const projectedParticipantWake = participantProjection.map((m) => m.content).join('\n');
  const projectedOperator = operatorProjection.map((m) => m.content).join('\n');
  const wordCount = voice.trim().split(/\s+/).filter(Boolean).length;
  const shapeOk = /thinking:/i.test(voice)
    && /Yara/.test(voice)
    && /6 lines/i.test(voice)
    && /do not restate/i.test(voice)
    && wordCount > 0 && wordCount <= 120;

  marker.includes(voice) && projectedWake.includes(voice)
    && participantMarker.includes(luxVoice) && projectedParticipantWake.includes(luxVoice)
    && shapeOk
    ? ok(`WK-10a wake voice reaches Codex + Claude in both directions (${wordCount} words, names the waker)`)
    : fail(`WK-10a woken voice missing/malformed: marker=${marker.includes(voice)} primaryProjection=${projectedWake.includes(voice)} participantProjection=${projectedParticipantWake.includes(luxVoice)} words=${wordCount} voice=${JSON.stringify(voice)}`);
  voice && !projectedOperator.includes(voice)
    ? ok('WK-10b old wake does NOT inject woken voice into a later operator-addressed turn')
    : fail(`WK-10b woken voice leaked/missing on operator turn: voice=${JSON.stringify(voice)} projected=${JSON.stringify(projectedOperator)}`);
  !libs.chatroomPreamble(yara, [yara], 'claude-fable-5', 'mention', { name: 'Lux', handle: 'lux' }).includes(voice)
    ? ok('WK-10c always-on chatroom preamble stays voice-neutral (wake block is contextual only)')
    : fail('WK-10c woken voice leaked into the always-on chatroom preamble');
  const chatSource = readFileSync(join(root, 'src/components/ChatPane.tsx'), 'utf8');
  /↪<\/span>[\s\S]{0,350}?woke by @\{participantHandle\(wakeName\(m\.agentWake\.fromId\)\)\}/.test(chatSource)
    ? ok('WK-10d wake marker renders the subtle “↪ woke by @name” origin chip')
    : fail('WK-10d “↪ woke by @name” chip missing from the agentWake marker render');
}

                                                                              
                                                                            
                                                                              
                                                                             
                                                                              
                                                                               
{
  const buggyRun = makeRoom(libs, { chainCreation: 'buggy' });
  const yara = P('yara', 'Yara');
  const r = buggyRun({ session: sess({ participants: [yara] }), humanText: 'hey lux what is the plan',
    scripts: { [PRIMARY_ID]: ['@yara looping you in'], yara: ['on it'] } });
  !r.woken.includes('yara')
    ? ok('T1 teeth: buggy chain-creation (chain only on human @mention) DROPS the primary "@yara" — WK-01 has teeth')
    : fail('T1 teeth FAILED: buggy chain-creation still woke yara — WK-01 lacks teeth');
                                                                 
  const fixed = run({ session: sess({ participants: [yara] }), humanText: 'hey lux what is the plan',
    scripts: { [PRIMARY_ID]: ['@yara looping you in'], yara: ['on it'] } });
  fixed.woken.includes('yara') || fail('T1 control FAILED: fixed model did not wake yara for the plain-primary case');
}
                                                                                     
                                                                           
                                               
{
  const dedupeRe = /targets = candidates\.filter\(\(id\) => id !== finishedAuthorId\);/;
  const srcCheck = readFileSync(join(root, 'src/lib/chatroomLoop.ts'), 'utf8');
  if (!dedupeRe.test(srcCheck)) {
    fail('T2 could not locate the mention-mode filter to mutate — guard is stale, FIX IT');
  } else {
    const mutLibs = await loadLibs({ mutateLoop: (s) => s.replace(dedupeRe, 'targets = candidates.filter((id) => id !== finishedAuthorId && !woken.has(id));') });
    const mutRun = makeRoom(mutLibs);
    const yara = P('yara', 'Yara');
    const r = mutRun({ session: sess({ participants: [yara], chatMaxHops: 10 }), humanText: '@yara start',
      scripts: { yara: ['@lux 1', '@lux 2', '@lux 3'], [PRIMARY_ID]: ['@yara a', '@yara b', '@yara c'] } });
                                                                               
                                                         
    const wakeCount = r.woken.length - 1;
    wakeCount <= 2
      ? ok(`T2 teeth: re-added woken-dedupe kills back-and-forth after one round (wakes=${wakeCount}) — WK-05 has teeth`)
      : fail(`T2 teeth FAILED: dedupe mutation still sustained the exchange (wakes=${wakeCount})`);
  }
}
                                                                                   
                                                                              
                                                                               
                                                     
{
  const cp = readFileSync(join(root, 'src/components/ChatPane.tsx'), 'utf8');
                                                                               
                                                                               
                                                                         
  const branchM = cp.match(/else if \(!opts\?\.resumeMarker\)\s*\{([\s\S]{0,2000}?)chatroomChains\.set\(\s*s\.id\s*,/);
  const body = branchM ? branchM[1] : '';
  const gated = /\breturn\b|if\s*\([^)]*(mention|targets\.length|\.length\b)[^)]*\)\s*\{?\s*(return|continue|chatroomChains)/i.test(body);
  branchM && !gated
    ? ok('T3 static: ChatPane fresh-human-send branch creates a chain unconditionally (plain-primary sends get a chain)')
    : fail(`T3 static: chain-creation gated/absent (matched=${!!branchM}, gated=${gated}) — directional bug can recur`);
}
                                                                               
                                                                              
                                                                   
{
  const oldLookupRun = makeRoom(libs, { finishedTextMode: 'last-message' });
  const yara = P('yara', 'Yara');
  const r = oldLookupRun({ session: sess({ participants: [yara] }), humanText: 'hey lux keep working',
    scripts: { [PRIMARY_ID]: [['@yara looping you in on this', 'ok, continuing after your steer']], yara: ['on it'] } });
  !r.woken.includes('yara')
    ? ok('T4 teeth: OLD single-message lookup DROPS the segment-1 "@yara" — WK-08 has teeth')
    : fail('T4 teeth FAILED: single-message lookup still woke yara — WK-08 lacks teeth');
}
                                                                                
                                                                                   
                                                                                 
{
  const cp = readFileSync(join(root, 'src/components/ChatPane.tsx'), 'utf8');
  const usesWalk = /const finishedText = finishedTurnText\(\s*live\.messages\s*,\s*finishedAssistantId\s*,\s*finishedAuthorId\s*\)/.test(cp);
  const hasHelper = /function finishedTurnText\(messages[\s\S]{0,2600}?steered[\s\S]{0,600}?\.filter\(byFinished\)/.test(cp);
  const oldLookup = /const finishedText = live\.messages\.find\(\(m\) => m\.id === finishedAssistantId\)\?\.content/.test(cp);
  usesWalk && hasHelper && !oldLookup
    ? ok('T5 static: advanceChatroomChain parses the WHOLE turn via finishedTurnText (not the last message only)')
    : fail(`T5 static: finishedText not computed from the whole turn (usesWalk=${usesWalk}, hasHelper=${hasHelper}, oldLookup=${oldLookup})`);
}

console.log(failures ? `\nFAIL — ${failures} chatroom-wiring assertion(s) failed` : '\nOK — chatroom wiring verified end-to-end');
process.exitCode = failures ? 1 : 0;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
