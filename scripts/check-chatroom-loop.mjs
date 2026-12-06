#!/usr/bin/env node
                                                                               
                                                                              
                         
                                                                   
                                                                         
                                                                                 
                                                                              
                                                                                  
                                                                      
                                                     
                                                                               

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-chatloop-'));
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

async function load() {
  const outfile = join(tmp, 'mod.mjs');
  await build({
    entryPoints: [join(root, 'src', 'lib', 'chatroomLoop.ts')],
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

const P = (id, name, active = true) => ({
  id, name,
  handle: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  provider: 'claude', model: 'claude-fable-5', effort: 'high',
  color: '#888', active,
});

try {
  const { planNextWake, initialWakeState, wakeUserMarker, MAX_AGENT_HOPS } = await load();

  const alice = P('a1', 'Alice');
  const bob = P('b1', 'Bob');
  const carol = P('c1', 'Carol');
  const muted = P('m1', 'Mutey', false);
  const roster = [alice, bob, carol, muted];

                                                                  
  {
    const p = planNextWake({
      finishedAuthorId: 'a1', finishedText: 'I think @bob should take this.',
      participants: roster, chatMode: 'mention', state: initialWakeState(),
    });
    (!p.stop && p.targets.length === 1 && p.targets[0] === 'b1')
      ? ok('CL-01 @bob wakes exactly Bob') : fail(`CL-01 expected ['b1'], got ${JSON.stringify(p)}`);
                                           
    const self = planNextWake({
      finishedAuthorId: 'a1', finishedText: 'as @alice I already said so',
      participants: roster, chatMode: 'mention', state: initialWakeState(),
    });
    (self.stop && self.targets.length === 0 && /no new mentions/.test(self.reason))
      ? ok('CL-01 self-mention/no-mention stops with "no new mentions"') : fail(`CL-01 self-mention should stop, got ${JSON.stringify(self)}`);
  }

                                                                                
                                                                                  
                                                                 
  {
    const s1 = initialWakeState();
    const p1 = planNextWake({
      finishedAuthorId: 'a1', finishedText: 'over to @bob',
      participants: roster, chatMode: 'mention', state: s1,
    });
                                                                                
                                                                                  
    const p2 = planNextWake({
      finishedAuthorId: 'c1', finishedText: 'good point @bob, what do you think?',
      participants: roster, chatMode: 'mention', state: p1.nextState,
    });
    (!p2.stop && p2.targets.length === 1 && p2.targets[0] === 'b1')
      ? ok('CL-02 already-woken Bob is RE-WOKEN when mentioned again') : fail(`CL-02 expected re-wake ['b1'], got ${JSON.stringify(p2)}`);
                                                                                
                                                                               
    const p3 = planNextWake({
      finishedAuthorId: 'b1', finishedText: '@bob thinking out loud, but really @alice',
      participants: roster, chatMode: 'mention', state: p2.nextState,
    });
    (!p3.stop && p3.targets.length === 1 && p3.targets[0] === 'a1' && !p3.targets.includes('b1'))
      ? ok('CL-02 self-mention excluded even in re-wake mode; only Alice wakes') : fail(`CL-02 expected ['a1'], got ${JSON.stringify(p3.targets)}`);
  }

                                                                      
  {
    const state = { hop: MAX_AGENT_HOPS, woken: [] };
    const p = planNextWake({
      finishedAuthorId: 'a1', finishedText: 'urgent @bob @carol',
      participants: roster, chatMode: 'mention', state,
    });
    (p.stop && p.targets.length === 0 && p.reason.includes(String(MAX_AGENT_HOPS)))
      ? ok(`CL-03 stops at hop budget (${MAX_AGENT_HOPS}) despite mentions`) : fail(`CL-03 expected budget stop, got ${JSON.stringify(p)}`);
    (Number.isInteger(MAX_AGENT_HOPS) && MAX_AGENT_HOPS > 0 && MAX_AGENT_HOPS <= 20)
      ? ok('CL-03 MAX_AGENT_HOPS is a sane positive bound') : fail(`CL-03 bad MAX_AGENT_HOPS: ${MAX_AGENT_HOPS}`);
  }

                                                                       
  {
    const p1 = planNextWake({
      finishedAuthorId: 'a1', finishedText: 'my answer (no mentions)',
      participants: roster, chatMode: 'all', state: initialWakeState(),
    });
    const set1 = [...p1.targets].sort().join(',');
    (!p1.stop && set1 === 'b1,c1')
      ? ok("CL-04 'all' wakes Bob + Carol (not author, not muted)") : fail(`CL-04 expected b1,c1 got ${JSON.stringify(p1.targets)}`);
    const p2 = planNextWake({
      finishedAuthorId: 'b1', finishedText: 'my follow-up',
      participants: roster, chatMode: 'all', state: p1.nextState,
    });
    (p2.stop && p2.targets.length === 0 && /all responded/.test(p2.reason))
      ? ok("CL-04 'all' stops with 'all responded' once everyone spoke") : fail(`CL-04 expected stop, got ${JSON.stringify(p2)}`);
  }

                                                                  
  {
    const pm = planNextWake({
      finishedAuthorId: 'a1', finishedText: 'hey @mutey and @everyone',
      participants: roster, chatMode: 'mention', state: initialWakeState(),
    });
    (!pm.targets.includes('m1'))
      ? ok('CL-05 muted agent never woken in mention mode (even via @everyone)') : fail(`CL-05 muted woken: ${JSON.stringify(pm.targets)}`);
    const pa = planNextWake({
      finishedAuthorId: 'a1', finishedText: 'anything',
      participants: roster, chatMode: 'all', state: initialWakeState(),
    });
    (!pa.targets.includes('m1'))
      ? ok("CL-05 muted agent never woken in 'all' mode") : fail(`CL-05 muted woken in all: ${JSON.stringify(pa.targets)}`);
  }

                                                                      
  {
    const state = { hop: 2, woken: ['b1'] };
    const frozen = JSON.stringify(state);
    const p = planNextWake({
      finishedAuthorId: 'a1', finishedText: 'go @carol',
      participants: roster, chatMode: 'mention', state,
    });
    (JSON.stringify(state) === frozen)
      ? ok('CL-06 input state not mutated') : fail(`CL-06 input state mutated: ${JSON.stringify(state)}`);
    (p.nextState.hop === 3 && p.nextState.woken.join(',') === 'b1,c1' && p.nextState.woken !== state.woken)
      ? ok('CL-06 nextState = hop+1, woken appended into a NEW array') : fail(`CL-06 bad nextState: ${JSON.stringify(p.nextState)}`);
  }

                                                           
  {
    const s = initialWakeState();
    (s.hop === 0 && Array.isArray(s.woken) && s.woken.length === 0)
      ? ok('initialWakeState is {hop:0, woken:[]}') : fail(`initialWakeState wrong: ${JSON.stringify(s)}`);
    const m = wakeUserMarker('Alice', 'Bob');
    const routingLine = m.split('\n', 1)[0];
    (typeof m === 'string' && routingLine.includes('Alice') && routingLine.startsWith('[') && routingLine.endsWith(']')
      && /thinking:/i.test(m) && /6 lines/i.test(m) && /do not restate/i.test(m))
      ? ok('wakeUserMarker has its bracketed routing line + tight woken-voice preamble') : fail(`wakeUserMarker wrong: ${m}`);
  }
} catch (e) {
  fail(`guard crashed: ${e?.stack || e}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check:chatroom-loop FAILED (${failures})`);
  process.exit(1);
}
console.log('check:chatroom-loop PASS');
