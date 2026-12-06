                                                                                   
                                                  
                                                                                    
                                                                                  
                                                                                  
                                                
                                                                                  
                                                                                 
                                                                                    
                                                                                
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (p) => readFileSync(join(process.cwd(), p), 'utf8');
const app = read('mobile-portal/web/app.js');
const css = read('mobile-portal/web/styles.css');

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert(start >= 0, `app.js missing helper: function ${name}(`);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unterminated helper: ${name}`);
}

                                                                    
const fmtSrc = extractFunction(app, 'fmtMsgTime');
const daySrc = extractFunction(app, 'dayLabel');
const sameSrc = extractFunction(app, 'sameDay');
const keySrc = extractFunction(app, 'msgDayKey');
assert(fmtSrc.includes("timeZone: 'America/Chicago'"), 'fmtMsgTime must pin America/Chicago');
assert(keySrc.includes("timeZone: 'America/Chicago'"), 'msgDayKey (sameDay/dayLabel backbone) must pin America/Chicago');
assert(daySrc.includes("timeZone: 'America/Chicago'"), 'dayLabel must pin America/Chicago for the formatted fallback');

const sandbox = { Intl, Date, Number, String };
vm.createContext(sandbox);
for (const src of [keySrc, fmtSrc, sameSrc, daySrc]) vm.runInContext(src, sandbox);

const norm = (s) => String(s).replace(/[\u202f\u00a0]/g, ' ');
                                                                
const fixed = Date.UTC(2026, 6, 21, 18, 5);
assert.equal(norm(vm.runInContext(`fmtMsgTime(${fixed})`, sandbox)), '1:05 PM',
  'fmtMsgTime must render h:MM AM/PM in Chicago time (no seconds)');
assert(!/\d:\d\d:\d\d/.test(norm(vm.runInContext(`fmtMsgTime(${fixed})`, sandbox))), 'no seconds');

                                                                                             
const beforeMidnight = Date.UTC(2026, 6, 21, 4, 59);
const afterMidnight = Date.UTC(2026, 6, 21, 5, 1);
assert.equal(vm.runInContext(`sameDay(${fixed}, ${fixed + 60000})`, sandbox), true, 'sameDay: mid-day minutes agree');
assert.equal(vm.runInContext(`sameDay(${beforeMidnight}, ${afterMidnight})`, sandbox), false,
  'sameDay must split on the CHICAGO midnight, not UTC');

                                                                                   
                                                  
assert.equal(vm.runInContext('dayLabel(Date.now())', sandbox), 'Today');
const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' })
  .formatToParts(new Date());
const get = (t) => Number(parts.find((p) => p.type === t).value);
const todayNoonUtc = Date.UTC(get('year'), get('month') - 1, get('day'), 18, 0);                   
assert.equal(vm.runInContext(`dayLabel(${todayNoonUtc - 86400000})`, sandbox), 'Yesterday');
const old = norm(vm.runInContext(`dayLabel(${Date.UTC(2026, 6, 21, 18, 0)})`, sandbox));
assert(old === 'Today' || old === 'Yesterday' || /^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}$/.test(old),
  `dayLabel older-day format must be 'Mon, Jul 21' style, got: ${old}`);

                                                              
const nodeSrc = extractFunction(app, 'messageNode');
assert(nodeSrc.includes("class: 'msg-time'"), 'messageNode must render a .msg-time element');
assert(nodeSrc.includes('fmtMsgTime(m.ts)') || /fmtMsgTime\(m\.ts/.test(nodeSrc),
  'messageNode must format m.ts via fmtMsgTime');
                                                                                 
                                                                               
                                                   
const userBranch = nodeSrc.slice(nodeSrc.indexOf("m.role === 'user'"), nodeSrc.indexOf("class: 'msg assistant'"));
assert(userBranch.includes('msg-time'), 'user bubble must get a tiny muted time');
const footPart = nodeSrc.slice(nodeSrc.indexOf("class: 'msg-foot'"));
assert(footPart.includes('msg-time'), 'assistant msg-foot must carry the time');

                                                                                   
const divSrc = extractFunction(app, 'dayDividerFor');
assert(divSrc.includes('sameDay(') && divSrc.includes('dayLabel('),
  'dayDividerFor must compare calendar days via sameDay and label via dayLabel');
assert(divSrc.includes("'day-divider'"), 'dayDividerFor must emit the .day-divider element');
assert(/state\.messages/.test(divSrc), 'dayDividerFor must compare against the previous message in state.messages');
assert(nodeSrc.includes('dayDividerFor(m)'),
  'messageNode must weave the divider into the rendered node (keeps the 1:1 reconciler child mapping)');

                                                            
const divCss = css.slice(css.indexOf('.day-divider'));
assert(css.includes('.day-divider'), 'styles.css must style .day-divider');
const divBlock = divCss.slice(0, divCss.indexOf('}') + 1);
assert(/var\(--tx-4\)|var\(--tx-3\)/.test(divBlock), 'day divider text must use a muted token');
assert(/::before|::after/.test(divCss.slice(0, 900)), 'day divider needs hairline rules (::before/::after)');
assert(!/animation/.test(divCss.slice(0, 900)), 'day divider must be static (no animation)');
assert(css.includes('.msg-time'), 'styles.css must style .msg-time');
const timeCss = css.slice(css.indexOf('.msg-time'), css.indexOf('.msg-time') + 400);
assert(/var\(--tx-4\)|var\(--tx-3\)/.test(timeCss), '.msg-time must be muted');

console.log('check:message-timestamps-mobile OK — Chicago-pinned helpers execute correctly; .msg-time in both branches; day-divider woven into messageNode; quiet CSS present.');
