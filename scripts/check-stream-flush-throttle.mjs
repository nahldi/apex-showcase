#!/usr/bin/env node
                                                                                
                                                                              
                                                                               
                                                                          
                                                                          
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chat = fs.readFileSync(path.join(root, 'src/components/ChatPane.tsx'), 'utf8').replace(/\r\n/g, '\n');

let fail = 0;
const need = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); fail++; } };

                                                                       
need(/STREAM_FLUSH_FG_MS\s*=\s*\d+/.test(chat), 'foreground flush interval constant missing');
need(/STREAM_FLUSH_BG_MS\s*=\s*\d+/.test(chat), 'background flush interval constant missing');
need(/STREAM_FLUSH_HIDDEN_MS\s*=\s*\d+/.test(chat), 'hidden-window flush interval constant missing');

                                                                                         
const fg = Number((chat.match(/STREAM_FLUSH_FG_MS\s*=\s*(\d+)/) || [])[1] || 0);
const bg = Number((chat.match(/STREAM_FLUSH_BG_MS\s*=\s*(\d+)/) || [])[1] || 0);
const hid = Number((chat.match(/STREAM_FLUSH_HIDDEN_MS\s*=\s*(\d+)/) || [])[1] || 0);
need(fg > 0 && bg > fg, `background interval (${bg}) must be slower than foreground (${fg})`);
need(hid >= bg, `hidden interval (${hid}) must be >= background (${bg})`);

                                                                               
need(/document\.visibilityState === 'hidden'/.test(chat), 'scheduler must detect a hidden window');
need(/sId !== useSessions\.getState\(\)\.activeId/.test(chat), 'scheduler must treat non-active sessions as background');

                                                                                       
need(/flushTimer = setTimeout\(flushChunkBuffer/.test(chat), 'a trailing flush timer must drain the buffer');
need(!/requestAnimationFrame\(flushChunkBuffer\)/.test(chat), 'coalescer must not flush every chunk via raw requestAnimationFrame');

                                                                            
need(/clearFlushTimer\(\)/.test(chat) && /function clearFlushTimer/.test(chat), 'cleanup must clear the flush timer');

if (fail) { console.error(`check-stream-flush-throttle: FAIL (${fail})`); process.exit(1); }
console.log('check-stream-flush-throttle: PASS (adaptive fg/bg/hidden flush, lossless drain)');
