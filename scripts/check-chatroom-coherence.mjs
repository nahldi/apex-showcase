#!/usr/bin/env node
                                                                                 
                                                                                
                                                                                
                                                                    
  
                                                                               
                                                                                
                                                                           
                                                                         
                                                   
                                                                             
                                                                             
                                                                                
                                                                    
                                                                               
                                                                
                                                                               
                                            

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-cr-coherence-'));
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);
const read = (p) => readFileSync(join(root, p), 'utf8');

async function load(rel) {
  const outfile = join(tmp, rel.replace(/[\\/]/g, '_') + '.mjs');
  await build({
    entryPoints: [join(root, rel)],
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

try {
  const { participantHandle, chatroomPreamble, projectHistoryFor, PRIMARY_ID } =
    await load('src/lib/participants.ts');
  const { planNextWake, clampMaxHops, MAX_AGENT_HOPS, MAX_CONFIGURABLE_HOPS } =
    await load('src/lib/chatroomLoop.ts');

  const P = (id, name, extra = {}) => ({
    id, name, handle: participantHandle(name), provider: 'xai', model: 'grok-4.5',
    effort: 'high', color: '#e0745c', active: true, ...extra,
  });
  const echo = P('e1', 'Echo');
  const roster = [echo];
  const primary = { name: 'Orion', handle: 'orion', model: 'claude-opus-4-8' };

                                                                                     
  const echoPre = chatroomPreamble(echo, roster, 'claude-opus-4-8', 'mention', primary);
  echoPre.includes('Orion') && echoPre.includes('@orion') && !echoPre.includes('@primary')
    ? ok('CC-01 agent preamble shows the primary by name (Orion / @orion), not @primary')
    : fail('CC-01 primary not named in agent preamble: ' + JSON.stringify(echoPre.slice(0, 400)));
                                                      
  const primPre = chatroomPreamble(null, roster, 'claude-opus-4-8', 'mention', primary);
  primPre.includes('Orion') && /You are Orion/.test(primPre)
    ? ok('CC-01b primary is told its own name (You are Orion)')
    : fail('CC-01b primary self-identity missing: ' + JSON.stringify(primPre.slice(0, 300)));

                                                          
  /READ|read the (whole|entire|full)/i.test(echoPre) && /mention/i.test(echoPre)
    ? ok('CC-02 preamble states agents can READ the whole room even in @-mention mode')
    : fail('CC-02 read-all clarity missing from mention-mode preamble');

                                                                               
  const msgs = [
    { role: 'assistant', authorId: PRIMARY_ID, content: 'primary speaking' },
    { role: 'assistant', authorId: 'e1', content: 'echo speaking' },
  ];
  const proj = projectHistoryFor(echo, msgs, roster, { handle: primary.handle });
  const joined = proj.map((m) => m.content).join('\n');
  joined.includes('@orion') && !joined.includes('@primary')
    ? ok('CC-03 projection attributes the primary turn as @orion (threaded handle)')
    : fail('CC-03 primary attributed as @primary (handle not threaded): ' + JSON.stringify(joined));

                                                                         
  const two = P('a2', 'Ash');
  const bigRoster = [echo, two];
  const spent = planNextWake({
    finishedAuthorId: 'e1', finishedText: 'hey @ash', participants: bigRoster,
    chatMode: 'mention', state: { hop: 2, woken: [] }, maxHops: 2,
  });
  spent.stop && /budget exhausted \(2\)/.test(spent.reason)
    ? ok('CC-04 planNextWake stops at the operator maxHops (2), not the default 6')
    : fail('CC-04 custom maxHops ignored: ' + JSON.stringify(spent));
                                                                                                
  clampMaxHops(0) === Infinity && clampMaxHops(-5) === Infinity
    && clampMaxHops(9999) === MAX_CONFIGURABLE_HOPS && clampMaxHops(1) === 1
    && clampMaxHops(undefined) === MAX_AGENT_HOPS && clampMaxHops(NaN) === MAX_AGENT_HOPS
    ? ok(`CC-04b clampMaxHops: 0 => ∞, else [1, ${MAX_CONFIGURABLE_HOPS}], default ${MAX_AGENT_HOPS}`)
    : fail('CC-04b clampMaxHops wrong: ' + [clampMaxHops(0), clampMaxHops(-5), clampMaxHops(9999), clampMaxHops(1), clampMaxHops(undefined), clampMaxHops(NaN)].join(','));
                                                                                        
  const infinitePlan = planNextWake({
    finishedAuthorId: 'e1', finishedText: 'hey @ash', participants: bigRoster,
    chatMode: 'mention', state: { hop: 9999, woken: [] }, maxHops: Infinity,
  });
  !infinitePlan.stop && (infinitePlan.targets || []).includes('a2')
    ? ok('CC-04c maxHops=Infinity: hop 9999 still wakes @ash (no ceiling)')
    : fail('CC-04c infinite hops stopped unexpectedly: ' + JSON.stringify(infinitePlan));

                                                                              
  const chat = read('src/components/ChatPane.tsx');
  /primaryName \|\| 'Primary'/.test(chat) && /participantHandle\(pName\)/.test(chat)
    ? ok('CC-05 ChatPane derives the primary name/handle')
    : fail('CC-05 ChatPane primary name/handle derivation missing');
  /chatroomPreamble\([\s\S]{0,200}\{ name: pName, handle: pHandle \}/.test(chat)
    && /projectHistoryFor\([\s\S]{0,200}\{ handle: pHandle \}/.test(chat)
    ? ok('CC-05b ChatPane threads the primary descriptor into both helpers')
    : fail('CC-05b ChatPane does not thread the primary descriptor into both call sites');
  /planNextWake\(\{[\s\S]{0,400}maxHops: live\.chatMaxHops/.test(chat)
    ? ok('CC-05c ChatPane passes the per-session maxHops into planNextWake')
    : fail('CC-05c ChatPane does not pass live.chatMaxHops into planNextWake');

                                                             
  const bar = read('src/components/ParticipantBar.tsx');
  /chatMaxHops/.test(bar) && /Auto-reply hops/i.test(bar)
    ? ok('CC-06 ParticipantBar exposes the Auto-reply hops stepper (chatMaxHops)')
    : fail('CC-06 ParticipantBar hops stepper missing');
  /chatMaxHops\?: number/.test(read('src/types.ts'))
    ? ok('CC-06b Session type carries chatMaxHops')
    : fail('CC-06b Session.chatMaxHops missing from types');

  if (failures) { console.error(`\ncheck-chatroom-coherence: ${failures} FAILED`); process.exit(1); }
  console.log('\ncheck-chatroom-coherence: all checks passed');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
