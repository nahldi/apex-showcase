#!/usr/bin/env node
                                                                                 
                                                                                 
                                         

import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-chatroom-ux-'));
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
                                                                                                                     
  const { PRIMARY_ID, participantHandle, messageTargets } = await load();
  if (typeof messageTargets !== 'function') {
    fail('UX-00 messageTargets() missing from participants.ts');
  } else {
    const P = (id, name, extra = {}) => ({
      id, name, handle: participantHandle(name), provider: 'xai', model: 'grok-4.5',
      effort: 'high', color: '#e0745c', active: true, ...extra,
    });
    const grok = P('g1', 'Grok');
    const yara = P('y1', 'Yara', { color: '#5c9de0' });
    const muted = P('m1', 'Kimi', { active: false });
    const roster = [grok, yara, muted];

    const t1 = messageTargets('hey @yara take it from here', roster, 'Nova', 'g1');
    t1.length === 1 && t1[0].id === 'y1' && t1[0].handle === 'yara' && t1[0].color === '#5c9de0'
      ? ok('UX-01 @yara -> one target with handle + palette color')
      : fail('UX-01 got ' + JSON.stringify(t1));

    const t2 = messageTargets('@nova your turn', roster, 'Nova', 'y1');
    t2.length === 1 && t2[0].id === PRIMARY_ID && t2[0].handle === 'nova' && t2[0].color === undefined
      ? ok('UX-02 primary mention -> PRIMARY_ID target, accent (no palette color)')
      : fail('UX-02 got ' + JSON.stringify(t2));

    const t3 = messageTargets('@grok thinking out loud', roster, 'Nova', 'g1');
    t3.length === 0
      ? ok('UX-03 author never targets itself')
      : fail('UX-03 self-mention leaked: ' + JSON.stringify(t3));

    const t4 = messageTargets('@everyone standup time', roster, 'Nova', 'g1').map((t) => t.id);
    JSON.stringify(t4) === JSON.stringify([PRIMARY_ID, 'y1'])
      ? ok('UX-04 @everyone -> primary + active roster, minus author + muted')
      : fail('UX-04 got ' + JSON.stringify(t4));

    const t5 = messageTargets('mail grok@example.com; @yara and @Yara again', roster, 'Nova', 'g1');
    t5.length === 1 && t5[0].id === 'y1'
      ? ok('UX-05 emails ignored + case-insensitive dedupe')
      : fail('UX-05 got ' + JSON.stringify(t5));

    const t6 = messageTargets('no mentions here', roster, 'Nova', undefined);
    t6.length === 0 ? ok('UX-06 mention-free text -> no targets') : fail('UX-06 got ' + JSON.stringify(t6));
  }

                                                                                                                                                                   
  const chat = readFileSync(join(root, 'src', 'components', 'ChatPane.tsx'), 'utf8');

                                                                    
  chat.includes('const inRoom = !!(participants && participants.length > 0);')
    ? ok('UX-10 inRoom gate defined as participants.length > 0')
    : fail('UX-10 inRoom gate definition missing/changed in ChatPane.tsx');

                                                                          
                                       
  const authorIdx = chat.indexOf('data-chatroom-author');
  if (authorIdx < 0) fail('UX-11 data-chatroom-author header marker missing');
  else {
    const before = chat.slice(Math.max(0, authorIdx - 1600), authorIdx);
    before.includes('{!isUser && inRoom && (() => {')
      ? ok('UX-11 author header gated on !isUser && inRoom')
      : fail('UX-11 author header not gated on !isUser && inRoom');
    const block = chat.slice(authorIdx, authorIdx + 2600);
    block.includes('{name}') && block.includes('@{handle}')
      ? ok('UX-12 author header renders name + @handle')
      : fail('UX-12 author header missing name/@handle render');
  }

                                                                             
                                              
  /authorName\?: string; authorHandle\?: string; authorColor\?: string;/.test(chat)
    ? ok('UX-13 AvatarWithCard has author identity props')
    : fail('UX-13 AvatarWithCard author props missing');
  chat.includes('authorName={aName}') && chat.includes('const aName = inRoom ?')
    ? ok('UX-14 message avatar receives author identity, derived behind inRoom')
    : fail('UX-14 avatar author identity pass-through missing/ungated');
  chat.includes('boxShadow: `0 0 0 1.5px ${authorColor}`')
    ? ok('UX-15 avatar identity ring (author color) present')
    : fail('UX-15 avatar author-color ring missing');

                                                                                
  const chipIdx = chat.indexOf('data-mention-chip');
  if (chipIdx < 0) fail('UX-16 data-mention-chip marker missing');
  else if (authorIdx >= 0 && chipIdx > authorIdx && chipIdx - authorIdx < 3000) ok('UX-16 mention chips live inside the gated author header');
  else fail('UX-16 mention chip not inside the gated author header block');
  chat.includes('messageTargets(m.content || \'\', participants!, primaryName')
    ? ok('UX-17 chips sourced from messageTargets(participants, primaryName)')
    : fail('UX-17 messageTargets call missing at chip render');

                                                                            
                                                                     
  const sentIdx = chat.indexOf('data-sent-to');
  if (sentIdx < 0) fail('UX-18 data-sent-to marker missing');
  else {
    const before = chat.slice(Math.max(0, sentIdx - 1200), sentIdx);
    before.includes('{isUser && inRoom && (() => {')
      ? ok('UX-18 user send attribution gated on isUser && inRoom')
      : fail('UX-18 send attribution not gated on isUser && inRoom');
    const block = chat.slice(sentIdx, sentIdx + 1800);
    block.includes("chatMode === 'all' ? 'everyone'")
      ? ok('UX-19 default-route fallback (everyone / primary) present')
      : fail('UX-19 default-route fallback missing');
  }

                                                                            
                                                                               
                                                                
  chat.includes('{!isUser && !inRoom && m.authorId && m.authorId !== PRIMARY_ID && (() => {')
    ? ok('UX-20 legacy orphan author label confined to !inRoom')
    : fail('UX-20 legacy orphan-author branch missing its !inRoom gate');

                                                                                                                 
  const bar = readFileSync(join(root, 'src', 'components', 'ParticipantBar.tsx'), 'utf8');

  const cardIdx = bar.indexOf('data-participant-hovercard');
  if (cardIdx < 0) fail('UX-30 roster hover card marker missing');
  else {
    const block = bar.slice(cardIdx, cardIdx + 2600);
    ['@{hoverP.handle}', 'shortModel(hoverP.model)', 'providerLabel(hoverP.provider)', 'effortLabel(hoverP.effort)']
      .every((s) => block.includes(s))
      ? ok('UX-30 hover card shows @handle + model + provider + effort')
      : fail('UX-30 hover card missing one of @handle/model/provider/effort');
    bar.includes('createPortal') && block.includes('pointer-events-none')
      ? ok('UX-31 hover card portaled + pointer-events-none')
      : fail('UX-31 hover card not portaled/pointer-safe');
  }

  bar.includes('isInfiniteHops')
    && bar.includes('0 = \\u221E (runs until you Stop)')
    && bar.includes('until you Stop')
    ? ok('UX-32 hop stepper labels 0 = \u221E (runs until you Stop)')
    : fail('UX-32 "0 = \u221E" infinite-hops labeling missing');
  /\{isInfiniteHops && \([\s\S]{0,400}until you Stop/.test(bar)
    ? ok('UX-33 \u221E badge shown while hops are infinite')
    : fail('UX-33 infinite-hops badge missing');
} catch (e) {
  fail('unhandled: ' + (e && e.stack || e));
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}

if (failures) {
  console.error(`check-chatroom-ux: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-chatroom-ux OK');
