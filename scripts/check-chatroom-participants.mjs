#!/usr/bin/env node
                                                                      
                                                            
                                                                     
                                                                        
                                                                             
                                                                     
                                                                                   
                                                                                 
                                                                       
                                                                  
                                                                               
                                                                               

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-chatroom-'));
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

async function load() {
  const outfile = join(tmp, 'mod.mjs');
  await build({
    entryPoints: [join(root, 'src', 'lib', 'participants.ts')],
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

try {
  const {
    PRIMARY_ID, parseMentions, resolveTurnTargets, defaultParticipantName,
    defaultName, participantColor, participantHandle, makeParticipant, projectHistoryFor,
    AGENT_NAMES, generateAgentName, primaryDisplayName,
  } = await load();

  const P = (id, name, extra = {}) => ({
    id, name, handle: participantHandle(name), provider: 'xai', model: 'grok-4.5',
    effort: 'high', color: '#e0745c', active: true, ...extra,
  });
  const grok = P('g1', 'Grok');
  const claude2 = P('c1', 'Claude 2');
  const muted = P('m1', 'Kimi', { active: false });
  const roster = [grok, claude2, muted];

                                                                               
  const m1 = parseMentions('hey @Grok what do you think?', roster).map((p) => p.id);
  m1.length === 1 && m1[0] === 'g1'
    ? ok('CP-01 finds @Grok -> [g1]') : fail('CP-01 got ' + JSON.stringify(m1));
  const m1b = parseMentions('ask @claude-2 and @claude2 too', roster).map((p) => p.id);
  m1b.length === 1 && m1b[0] === 'c1'
    ? ok('CP-01b handle + compact form both hit Claude 2 (deduped)') : fail('CP-01b got ' + JSON.stringify(m1b));

                                    
  const m2 = parseMentions('mail grok@grok.dev and bob@claude-2.com please', roster);
  m2.length === 0
    ? ok('CP-02 ignores emails') : fail('CP-02 email matched: ' + JSON.stringify(m2.map((p) => p.id)));

                                                           
  const m3 = parseMentions('@claude-2 then @grok then @claude-2 again', roster).map((p) => p.id);
  JSON.stringify(m3) === JSON.stringify(['c1', 'g1'])
    ? ok('CP-03 dedupes preserving order') : fail('CP-03 got ' + JSON.stringify(m3));
  const m3b = parseMentions('@everyone stand up', roster).map((p) => p.id);
  JSON.stringify(m3b) === JSON.stringify(['g1', 'c1'])
    ? ok('CP-03b @everyone = all ACTIVE (muted excluded)') : fail('CP-03b got ' + JSON.stringify(m3b));
  parseMentions('@kimi are you there', roster).length === 0
    ? ok('CP-03c inactive participant is never matched') : fail('CP-03c matched a muted participant');

                         
  const t1 = resolveTurnTargets('@grok take this', roster, 'mention');
  JSON.stringify(t1) === JSON.stringify(['g1'])
    ? ok('CP-04 mention mode -> mentioned ids') : fail('CP-04 got ' + JSON.stringify(t1));
  const t2 = resolveTurnTargets('no mentions here', roster, 'mention');
  JSON.stringify(t2) === JSON.stringify([PRIMARY_ID])
    ? ok('CP-04b no mention -> [primary] (legacy behavior)') : fail('CP-04b got ' + JSON.stringify(t2));
  const t3 = resolveTurnTargets('@grok ping', roster, 'mention', 'g1');
  JSON.stringify(t3) === JSON.stringify([PRIMARY_ID])
    ? ok('CP-04c self-mention excluded (author never re-targets itself)') : fail('CP-04c got ' + JSON.stringify(t3));

                     
  const t4 = resolveTurnTargets('hello all', roster, 'all');
  JSON.stringify(t4) === JSON.stringify([PRIMARY_ID, 'g1', 'c1'])
    ? ok('CP-05 all mode -> primary + active roster') : fail('CP-05 got ' + JSON.stringify(t4));
  const t5 = resolveTurnTargets('hello all', roster, 'all', 'g1');
  JSON.stringify(t5) === JSON.stringify([PRIMARY_ID, 'c1'])
    ? ok('CP-05b all mode excludes the author') : fail('CP-05b got ' + JSON.stringify(t5));

                                       
  const n1 = defaultParticipantName('xai', roster);
  n1 === 'Grok-2' ? ok("CP-06 'Grok' taken -> 'Grok-2'") : fail('CP-06 got ' + n1);
  defaultName('moonshot', []) === 'Kimi'
    ? ok("CP-06b fresh provider -> base name 'Kimi'") : fail('CP-06b got ' + defaultName('moonshot', []));

                                                                                 
                                                                         
  const made = makeParticipant({ provider: 'openai', model: 'gpt-5.6-sol', existing: roster });
  made.id && made.id.length >= 8 && AGENT_NAMES.includes(made.name)
    && made.handle === participantHandle(made.name)
    && made.active === true && made.color === participantColor(roster.length)
    ? ok('CP-07 makeParticipant: nanoid id, RANDOM pool name/handle/color, active:true')
    : fail('CP-07 got ' + JSON.stringify(made));
  const madeExplicit = makeParticipant({ provider: 'openai', model: 'gpt-5.6-sol', name: 'Zztop', existing: roster });
  madeExplicit.name === 'Zztop' && madeExplicit.handle === 'zztop'
    ? ok('CP-07b explicit input.name (rename) always wins over the pool')
    : fail('CP-07b got ' + JSON.stringify(madeExplicit));

                                                                                  
                                                        
  const gA = generateAgentName(['Nova', 'Echo']);
  AGENT_NAMES.includes(gA) && gA !== 'Nova' && gA !== 'Echo'
    ? ok('CP-09 generateAgentName returns a free pool name') : fail('CP-09 got ' + gA);
  generateAgentName([], 'sess-abc') === generateAgentName([], 'sess-abc')
    ? ok('CP-09b seeded pick is deterministic (stable primary name)') : fail('CP-09b seed not stable');
  const allTaken = generateAgentName(AGENT_NAMES);
  /-\d+$/.test(allTaken)
    ? ok('CP-09c exhausted pool -> numeric suffix') : fail('CP-09c got ' + allTaken);

                                                                                        
  primaryDisplayName({ primaryName: '  Vega ' }) === 'Vega' && primaryDisplayName({}) === ''
    ? ok('CP-10 primaryDisplayName: trimmed name, empty when unset') : fail('CP-10 wrong');

                                             
  const msgs = [
    { id: '1', role: 'user', content: 'plan this', ts: 1 },
    { id: '2', role: 'assistant', content: 'primary take', ts: 2 },
    { id: '3', role: 'user', content: '', ts: 3, wakeMarker: true, agentWake: { fromId: PRIMARY_ID, toId: 'g1', hop: 1 } },
    { id: '4', role: 'assistant', content: 'grok take', ts: 4, authorId: 'g1' },
    { id: '5', role: 'assistant', content: 'claude2 take', ts: 5, authorId: 'c1' },
  ];
  const proj = projectHistoryFor(grok, msgs, roster);
  const expected = [
    { role: 'user', content: 'plan this\n\n[@primary]: primary take\n\n[system] @primary handed the conversation to @grok.' },
    { role: 'assistant', content: 'grok take' },
    { role: 'user', content: '[@claude-2]: claude2 take' },
  ];
  JSON.stringify(proj) === JSON.stringify(expected)
    ? ok('CP-08 projection: other-author -> prefixed user, merge adjacent, agentWake -> [system]')
    : fail('CP-08 got ' + JSON.stringify(proj));
  const projPrimary = projectHistoryFor(null, msgs, roster);
  projPrimary[1].role === 'assistant' && projPrimary[1].content === 'primary take'
    && /\[@grok\]: grok take/.test(projPrimary[2].content)
    ? ok('CP-08b primary projection keeps its own turn as assistant, sees @grok as input')
    : fail('CP-08b got ' + JSON.stringify(projPrimary));

  if (failures === 0) console.log('check-chatroom-participants: all checks passed');
} catch (e) {
  fail('threw: ' + (e && e.stack || e));
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}
process.exit(failures === 0 ? 0 : 1);
