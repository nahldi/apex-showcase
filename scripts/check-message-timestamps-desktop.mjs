#!/usr/bin/env node
                                                   
                                                          
                                                                                       
                                                                               
                                                                              
                                                                    
                                                                              
                                                                                
                                                                       
                                                                              
                                                                             
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
let failures = 0;
const fail = (msg) => { failures++; console.error(`FAIL: ${msg}`); };
const pass = (msg) => console.log(`ok: ${msg}`);

function readOrFail(rel) {
  const abs = resolve(root, rel);
  if (!existsSync(abs)) { fail(`${rel} missing`); return ''; }
  return readFileSync(abs, 'utf8');
}

                        
const mt = readOrFail('src/lib/messageTime.ts');
if (mt) {
  for (const fn of ['formatMessageTime', 'dayLabel', 'isSameCalendarDay']) {
    if (new RegExp(`export function ${fn}\\(`).test(mt)) pass(`messageTime exports ${fn}`);
    else fail(`messageTime.ts must export function ${fn}`);
  }
  if (/timeZone:\s*ZONE|timeZone:\s*['"]America\/Chicago['"]/.test(mt) && mt.includes("'America/Chicago'"))
    pass('messageTime pinned to America/Chicago');
  else fail("messageTime.ts must pin Intl formatters to timeZone 'America/Chicago'");
  if (/Intl\.DateTimeFormat/.test(mt)) pass('messageTime uses Intl.DateTimeFormat');
  else fail('messageTime.ts must use Intl.DateTimeFormat');
}

                          
const dd = readOrFail('src/components/chat/DayDivider.tsx');
if (dd) {
  if (/dayLabel/.test(dd)) pass('DayDivider renders dayLabel');
  else fail('DayDivider.tsx must use dayLabel from messageTime');
  if (/border-subtle/.test(dd) && /text-text-tertiary/.test(dd))
    pass('DayDivider on design tokens (border-subtle + text-tertiary)');
  else fail('DayDivider.tsx must use border-subtle hairline + text-text-tertiary label');
}

                     
const cp = readOrFail('src/components/ChatPane.tsx');
if (cp) {
  if (/import DayDivider from ['"]\.\/chat\/DayDivider['"]/.test(cp)) pass('ChatPane imports DayDivider');
  else fail('ChatPane must import DayDivider from ./chat/DayDivider');
  if (/import \{[^}]*formatMessageTime[^}]*\} from ['"]\.\.\/lib\/messageTime['"]/.test(cp))
    pass('ChatPane imports formatMessageTime');
  else fail('ChatPane must import formatMessageTime from ../lib/messageTime');
  if (/<DayDivider ts=\{m\.ts\}/.test(cp)) pass('ChatPane renders <DayDivider ts={m.ts}>');
  else fail('ChatPane must render <DayDivider ts={m.ts}> in the message map');
  if (/isSameCalendarDay\(prevTs, m\.ts\)/.test(cp)) pass('divider gated on isSameCalendarDay vs previous ts');
  else fail('ChatPane must gate the divider on isSameCalendarDay(prevTs, m.ts)');
  if (/formatMessageTime\(m\.ts\)/.test(cp)) pass('ChatPane derives per-message time from m.ts');
  else fail('ChatPane must call formatMessageTime(m.ts) for the footer time');
  const timeSpans = (cp.match(/\{msgTime\}/g) || []).length;
  if (timeSpans >= 2) pass(`footer renders msgTime for both roles (${timeSpans} render sites)`);
  else fail('ChatPane footer must render msgTime for user AND assistant rows');
}

if (failures) {
  console.error(`\ncheck:message-timestamps-desktop FAILED (${failures})`);
  process.exit(1);
}
console.log('\ncheck:message-timestamps-desktop green');
