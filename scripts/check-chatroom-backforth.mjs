#!/usr/bin/env node
                                                                             
                                                                        
                                                                   
                                                                           
                                                                           
                                                            
                                                                                
                                                                                  
                                                                                  
                       
                                                                              
                                                                    
                                                                               
                                                             
                                                                            
                                                                              
                                                                                 
                                                                        
                                                                          
                                                                              
                                                                               
                                                                             
                                                                         
                                                                                 
                                                                               
                                                                                
                                                                                   
                                                                               
                                                                           

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const libDir = join(root, 'src', 'lib');
const tmp = mkdtempSync(join(tmpdir(), 'apex-backforth-'));
let seq = 0;
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const PRIMARY_ID = '__primary__';
const P = (id, name, active = true) => ({
  id, name, handle: '@' + name.toLowerCase().replace(/[^a-z0-9]+/g, ''),
  provider: 'claude', model: 'claude-fable-5', effort: 'high', color: '#888', active,
});

async function bundleReal(rel) {
  const outfile = join(tmp, `real_${seq++}.mjs`);
  await build({ entryPoints: [join(root, rel)], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}
                                                                                
                                                                         
async function bundleLoop(transform) {
  let src = readFileSync(join(libDir, 'chatroomLoop.ts'), 'utf8');
  if (transform) src = transform(src);
  const outfile = join(tmp, `loop_${seq++}.mjs`);
  await build({
    stdin: { contents: src, resolveDir: libDir, sourcefile: 'chatroomLoop.ts', loader: 'ts' },
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

                                                                                                                                                                                            
                                                                             
                                                                                 
                                               
function runRoom({ planNextWake, initialWakeState, resolveTurnTargets, maxHops, humanText }) {
  const synthPrimary = { ...P(PRIMARY_ID, 'Lux'), isPrimary: true };
  const yara = P('yara-1', 'Yara');
  const roster = [yara];
  const routingRoster = [synthPrimary, ...roster];
  const chatMode = 'mention';
  const reply = (authorId) => (authorId === PRIMARY_ID ? '@yara your move' : '@lux your move');

  const messages = [];
  const transcript = [];
  let mseq = 0;
  const targets = Array.from(new Set(resolveTurnTargets(humanText, routingRoster, chatMode)));
  const first = targets[0] || PRIMARY_ID;
  const wake = initialWakeState();
  wake.woken.push(...targets);
  const chain = { queue: targets.slice(1).map((t) => ({ targetId: t })), wake, liveTargetId: first, stopped: false };

  function fireTurn(entry) {
    chain.liveTargetId = entry.targetId;
    const id = 'm' + mseq++;
    messages.push({ id, authorId: entry.targetId, content: reply(entry.targetId) });
    transcript.push({ speaker: entry.targetId, wake: entry.wake || null });
    advance(entry.targetId, id);
  }
  function stop() { chain.stopped = true; }
  function advance(finishedAuthorId, finishedAssistantId) {
    if (chain.stopped) return;
    for (let next = chain.queue.shift(); next; next = chain.queue.shift()) {
      const okTarget = next.targetId === PRIMARY_ID || roster.some((p) => p.id === next.targetId && p.active);
      if (!okTarget) continue;
      fireTurn(next); return;
    }
    const finishedText = messages.find((m) => m.id === finishedAssistantId)?.content || '';
    const plan = planNextWake({ finishedAuthorId, finishedText, participants: routingRoster, chatMode, state: chain.wake, maxHops });
    chain.wake = plan.nextState;
    const t2 = (plan.targets || []).filter((id) => id !== finishedAuthorId);
    if (plan.stop || !t2.length) { stop(); return; }
    const hop = plan.nextState.hop;
    for (const id of t2) chain.queue.push({ targetId: id, wake: { fromId: finishedAuthorId, toId: id, hop } });
    const head = chain.queue.shift();
    if (head) fireTurn(head); else stop();
  }

  fireTurn({ targetId: first });
  const wakes = transcript.filter((t) => t.wake).map((t) => t.wake);
  return { transcript, wakes, roster: { yara: yara.id, lux: PRIMARY_ID } };
}

                                                                          
                                                                               
                                                                         
                                                                              
                                                                               
                                      
function simulateRoom({ order, roster, routingRoster, chatMode, maxHops, humanTargets, replyOf, planNextWake, initialWakeState, phantomFix = true }) {
  const messages = [];
  const transcript = [];
  let mseq = 0;
  const isActive = (id) => id === PRIMARY_ID || roster.some((p) => p.id === id && p.active);
  const first = humanTargets[0];
  const wake = initialWakeState();
  wake.woken.push(...humanTargets);
  const chain = { queue: humanTargets.slice(1).map((t) => ({ targetId: t })), wake, stopped: false };

  function fireTurn(entry) {
    const id = 'm' + mseq++;
    messages.push({ id, authorId: entry.targetId, content: replyOf(entry.targetId, transcript) });
    transcript.push({ speaker: entry.targetId, wake: entry.wake || null });
    advance(entry.targetId, id);
  }
  function planFinisher(finishedAuthorId, finishedAssistantId) {
    const finishedText = messages.find((m) => m.id === finishedAssistantId)?.content || '';
                                                                                
                                                                                 
                                                                                
                                                                               
    const queuedIds = chain.queue.map((q) => q.targetId);
    const plan = planNextWake({ finishedAuthorId, finishedText, participants: routingRoster, chatMode, state: chain.wake, maxHops, ...(phantomFix ? { alreadyQueued: queuedIds } : {}) });
    chain.wake = plan.nextState;
    if (plan.stop) return;
    const queued = new Set(queuedIds);
    const hop = plan.nextState.hop;
    for (const id of plan.targets || []) {
      if (id === finishedAuthorId || queued.has(id)) continue;
      queued.add(id);
      chain.queue.push({ targetId: id, wake: { fromId: finishedAuthorId, toId: id, hop } });
    }
  }
  function drain() {
    for (let next = chain.queue.shift(); next; next = chain.queue.shift()) {
      if (!isActive(next.targetId)) continue;
      fireTurn(next); return true;
    }
    return false;
  }
  function advance(finishedAuthorId, finishedAssistantId) {
    if (chain.stopped) return;
    if (order === 'drain-first') {
      if (drain()) return;                                                              
      planFinisher(finishedAuthorId, finishedAssistantId);
      if (!drain()) chain.stopped = true;
    } else {
      planFinisher(finishedAuthorId, finishedAssistantId);                           
      if (!drain()) chain.stopped = true;
    }
  }

  fireTurn({ targetId: first });
  const wakes = transcript.filter((t) => t.wake).map((t) => t.wake);
  return { transcript, wakes };
}

try {
  const { resolveTurnTargets } = await bundleReal(join('src', 'lib', 'participants.ts'));
  const loop = await bundleLoop(null);
  const { planNextWake, initialWakeState, MAX_AGENT_HOPS } = loop;
  const maxHops = MAX_AGENT_HOPS;

  const synthPrimary = { ...P(PRIMARY_ID, 'Lux'), isPrimary: true };
  const yara = P('yara-1', 'Yara');
  const routingRoster = [synthPrimary, yara];

                                                             
  {
    const p2y = planNextWake({ finishedAuthorId: PRIMARY_ID, finishedText: 'ok @yara go', participants: routingRoster, chatMode: 'mention', state: initialWakeState(), maxHops });
    (!p2y.stop && p2y.targets.length === 1 && p2y.targets[0] === yara.id)
      ? ok('BF-01 primary finishing "@yara" wakes the participant [yara]') : fail(`BF-01 primary->participant expected ['yara-1'], got ${JSON.stringify(p2y)}`);
    const p2pName = planNextWake({ finishedAuthorId: yara.id, finishedText: 'back to you @lux', participants: routingRoster, chatMode: 'mention', state: initialWakeState(), maxHops });
    (!p2pName.stop && p2pName.targets.length === 1 && p2pName.targets[0] === PRIMARY_ID)
      ? ok('BF-01 participant finishing "@lux" wakes the primary') : fail(`BF-01 participant->primary (@lux) expected primary, got ${JSON.stringify(p2pName)}`);
                                                                                
                                                                             
    const unnamedRoster = [{ ...P(PRIMARY_ID, 'primary'), isPrimary: true }, yara];
    const p2pWord = planNextWake({ finishedAuthorId: yara.id, finishedText: 'thoughts @primary?', participants: unnamedRoster, chatMode: 'mention', state: initialWakeState(), maxHops });
    (!p2pWord.stop && p2pWord.targets[0] === PRIMARY_ID)
      ? ok('BF-01 participant finishing "@primary" wakes an unnamed primary') : fail(`BF-01 participant->primary (@primary) expected primary, got ${JSON.stringify(p2pWord)}`);
  }

                                                                
  const run = runRoom({ planNextWake, initialWakeState, resolveTurnTargets, maxHops, humanText: '@yara kick it off' });
  const yaraWokeLux = run.wakes.some((w) => w.fromId === run.roster.yara && w.toId === run.roster.lux);
  const luxWokeYara = run.wakes.some((w) => w.fromId === run.roster.lux && w.toId === run.roster.yara);
  const selfWake = run.wakes.some((w) => w.fromId === w.toId);
  const maxObservedHop = run.wakes.reduce((m, w) => Math.max(m, w.hop), 0);

  (yaraWokeLux && luxWokeYara)
    ? ok('BF-02 back-and-forth sustains — BOTH yara->lux AND lux->yara fire') : fail(`BF-02 one direction missing: yara->lux=${yaraWokeLux} lux->yara=${luxWokeYara}`);
  (run.wakes.length > 1)
    ? ok(`BF-02 conversation ran multiple hops (${run.wakes.length}), not a single exchange`) : fail(`BF-02 died after ${run.wakes.length} wake(s)`);

  (run.wakes.length === maxHops && maxObservedHop === maxHops)
    ? ok(`BF-03 terminates at EXACTLY maxHops (${maxHops}) wakes; hop never exceeds budget`) : fail(`BF-03 expected ${maxHops} wakes/maxhop, got wakes=${run.wakes.length} maxHop=${maxObservedHop}`);
  (run.transcript.length === 1 + maxHops && run.wakes.every((w) => w.hop >= 1 && w.hop <= maxHops))
    ? ok(`BF-03 total turns = 1 + maxHops (${1 + maxHops}); every hop within [1,${maxHops}]`) : fail(`BF-03 turns=${run.transcript.length} or hop out of range`);

  (!selfWake)
    ? ok('BF-04 no self-wake anywhere in the chain (author never targets itself)') : fail('BF-04 a self-wake occurred');
  {
    const selfOnly = planNextWake({ finishedAuthorId: yara.id, finishedText: 'just me @yara musing', participants: routingRoster, chatMode: 'mention', state: initialWakeState(), maxHops });
    (selfOnly.stop && selfOnly.targets.length === 0)
      ? ok('BF-04 an author mentioning ONLY itself wakes no one (stops)') : fail(`BF-04 self-only should stop, got ${JSON.stringify(selfOnly)}`);
  }

                                                                                
                                                                             
                                                                               
  {
    const A = PRIMARY_ID;                                                
    const bob = P('bob-1', 'Bob');
    const carol = P('carol-1', 'Carol');
    const room = { roster: [bob, carol], routingRoster: [{ ...P(A, 'Lux'), isPrimary: true }, bob, carol], chatMode: 'mention', maxHops, humanTargets: [A] };
                                                                                
    const replyOf = (id, transcript) => {
      const spoke = transcript.filter((t) => t.speaker === id).length;
      if (id === A) return spoke === 0 ? '@bob @carol take it' : 'ok done';
      if (id === bob.id) return '@lux your call';
      return 'no comment';                    
    };

    const fixed = simulateRoom({ order: 'plan-first', ...room, replyOf, planNextWake, initialWakeState });
    const spoke = (id) => fixed.transcript.some((t) => t.speaker === id);
    const bobWokeLux = fixed.wakes.some((w) => w.fromId === bob.id && w.toId === A);
    const aFanned = fixed.wakes.some((w) => w.fromId === A && w.toId === bob.id) && fixed.wakes.some((w) => w.fromId === A && w.toId === carol.id);
    const maxHop = fixed.wakes.reduce((m, w) => Math.max(m, w.hop), 0);
    (aFanned && spoke(bob.id) && spoke(carol.id))
      ? ok('BF-06 A "@bob @carol" fans out — BOTH bob and carol queue and speak') : fail(`BF-06 fan-out failed: aFanned=${aFanned} bob=${spoke(bob.id)} carol=${spoke(carol.id)}`);
    (bobWokeLux)
      ? ok('BF-06 bob finishing "@lux" WITH carol queued still wakes the primary (not discarded)') : fail(`BF-06 A never woke from bob; wakes=${JSON.stringify(fixed.wakes)}`);
                                                                                 
                                                       
    const turnCap = 1 + maxHops * (room.roster.length + 1);
    (maxHop <= maxHops && fixed.transcript.length <= turnCap)
      ? ok(`BF-06 chain terminates (turns=${fixed.transcript.length} <= ${turnCap}, maxHop=${maxHop} <= ${maxHops})`) : fail(`BF-06 did not terminate cleanly: turns=${fixed.transcript.length} maxHop=${maxHop}`);

                                                                            
                                                                               
    const buggy = simulateRoom({ order: 'drain-first', ...room, replyOf, planNextWake, initialWakeState });
    const buggyBobWokeLux = buggy.wakes.some((w) => w.fromId === bob.id && w.toId === A);
    (!buggyBobWokeLux)
      ? ok('BF-06 teeth: OLD drain-first order discards bob\'s "@lux" — primary never wakes') : fail('BF-06 teeth: drain-first unexpectedly woke the primary; assertion lacks teeth');
  }

                                                                                    
                                                                               
                                                                             
                                                                               
                                                                               
                                                                            
                                                                            
                                                                                   
                                                  
  {
    const A = PRIMARY_ID;
    const bob = P('bob-1', 'Bob');
    const carol = P('carol-1', 'Carol');
    const room = { roster: [bob, carol], routingRoster: [{ ...P(A, 'Lux'), isPrimary: true }, bob, carol], chatMode: 'mention', maxHops: 2, humanTargets: [A] };
    const replyOf = (id, transcript) => {
      const spoke = transcript.filter((t) => t.speaker === id).length;
      if (id === A) return spoke === 0 ? '@bob @carol kick off' : 'wrapping up';
      if (id === bob.id) return '@carol what do you think';                                      
      return '@lux final call';                                                 
    };

    const fixed = simulateRoom({ order: 'plan-first', phantomFix: true, ...room, replyOf, planNextWake, initialWakeState });
    const bobPhantom = fixed.wakes.some((w) => w.fromId === bob.id && w.toId === carol.id);
    const carolWokePrimary = fixed.wakes.some((w) => w.fromId === carol.id && w.toId === A);
    const maxHop = fixed.wakes.reduce((m, w) => Math.max(m, w.hop), 0);
    (!bobPhantom && carolWokePrimary && maxHop === 2)
      ? ok('BF-07 bob mentioning the queued carol burns NO phantom hop — carol still wakes the primary (maxHop=2)')
      : fail(`BF-07 phantom hop not prevented: bobPhantom=${bobPhantom} carolWokePrimary=${carolWokePrimary} maxHop=${maxHop} wakes=${JSON.stringify(fixed.wakes)}`);

                                                                               
                                                                                
    const buggy = simulateRoom({ order: 'plan-first', phantomFix: false, ...room, replyOf, planNextWake, initialWakeState });
    const buggyCarolWokePrimary = buggy.wakes.some((w) => w.fromId === carol.id && w.toId === A);
    (!buggyCarolWokePrimary)
      ? ok('BF-07 teeth: without alreadyQueued the phantom hop blocks carol\'s "@lux" — primary never wakes')
      : fail(`BF-07 teeth: phantom-hop path unexpectedly woke the primary; wakes=${JSON.stringify(buggy.wakes)}`);

                                                                                  
                                                                                 
                                                               
    const bf06 = simulateRoom({ order: 'plan-first', phantomFix: true, roster: [bob, carol],
      routingRoster: room.routingRoster, chatMode: 'mention', maxHops: MAX_AGENT_HOPS, humanTargets: [A],
      replyOf: (id, transcript) => {
        const spoke = transcript.filter((t) => t.speaker === id).length;
        if (id === A) return spoke === 0 ? '@bob @carol take it' : 'ok done';
        if (id === bob.id) return '@lux your call';
        return 'no comment';
      }, planNextWake, initialWakeState });
    bf06.wakes.some((w) => w.fromId === bob.id && w.toId === A)
      ? ok('BF-07 co-check: BF-06 fan-out still holds (bob\'s real "@lux" wakes the primary)')
      : fail('BF-07 co-check: BF-06 fan-out regressed under the alreadyQueued change');
  }

                                                                                   
                                                 
  {
    const dedupeRe = /targets = candidates\.filter\(\(id\) => id !== finishedAuthorId\);/;
    const src = readFileSync(join(libDir, 'chatroomLoop.ts'), 'utf8');
    if (!dedupeRe.test(src)) {
      fail('BF-05 could not locate the mention-mode filter to mutate — guard is stale, FIX IT');
    } else {
      const mutated = await bundleLoop((s) => s.replace(dedupeRe, 'targets = candidates.filter((id) => id !== finishedAuthorId && !woken.has(id));'));
      const mrun = runRoom({ planNextWake: mutated.planNextWake, initialWakeState: mutated.initialWakeState, resolveTurnTargets, maxHops: mutated.MAX_AGENT_HOPS, humanText: '@yara kick it off' });
      const mLuxWokeYara = mrun.wakes.some((w) => w.fromId === mrun.roster.lux && w.toId === mrun.roster.yara);
                                                                                  
                                                                       
      (!mLuxWokeYara && mrun.wakes.length === 1)
        ? ok('BF-05 mutation (re-added dedupe) DIES after one exchange — BF-02 has teeth') : fail(`BF-05 mutation not caught: wakes=${mrun.wakes.length} luxWokeYara=${mLuxWokeYara}`);
    }
  }
} catch (e) {
  fail(`guard crashed: ${e?.stack || e}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check:chatroom-backforth FAILED (${failures})`);
  process.exit(1);
}
console.log('check:chatroom-backforth PASS');
