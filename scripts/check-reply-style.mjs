#!/usr/bin/env node
                                                                           
                                                                             
                                                                             
import fs from 'node:fs';

const main = fs.readFileSync('electron/main.ts', 'utf8');
let failed = 0;
const ok = (m) => console.log('ok: ' + m);
const need = (cond, m) => { if (!cond) { console.error('FAIL: ' + m); failed++; } else ok(m); };

                                               
const defs = (main.match(/const CAB_REPLY_STYLE = `/g) || []).length;
need(defs === 1, `RS-01 CAB_REPLY_STYLE defined exactly once (found ${defs})`);

                                                                             
need(/<\/apex_host>\$\{CAB_REPLY_STYLE\}`;/.test(main),
  'RS-02 providerHostNotice() appends CAB_REPLY_STYLE (GPT/Grok/Kimi path)');

                                          
need(/CAB_HOST_NOTICE\) \+ CAB_REPLY_STYLE;/.test(main),
  'RS-03 Claude/Fable hostNotice appends CAB_REPLY_STYLE');

                                                                             
                                                     
const block = (main.match(/const CAB_REPLY_STYLE = `[\s\S]*?<\/reply_style>`/) || [''])[0];
need(/Lead with the answer/.test(block), 'RS-04a rule: answer-first');
need(/Banned openers/.test(block) && /Banned closers/.test(block), 'RS-04b rule: banned openers + closers');
need(/screen or less/.test(block), 'RS-04c rule: a screen or less');
need(/Cap any list at about 5/.test(block), 'RS-04d rule: cap lists ~5');
need(/Finish the whole request in THIS turn/.test(block), 'RS-04e rule: no deferring');
need(/vary sentence length/.test(block), 'RS-04f rule: human voice / vary length');

                                                                           
need(/never to code|Applies to prose replies, never to code/.test(block),
  'RS-05 scoped to prose, never code');

if (failed) { console.error(`\ncheck-reply-style: ${failed} FAILED`); process.exit(1); }
console.log('\ncheck-reply-style: all checks passed');
