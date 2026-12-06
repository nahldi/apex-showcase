                                                                               
                                                                             
                                                                         
                                                              
                                                                        
                                                     
                                                                   
                                                                     
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
let failed = false;
function fail(m) { console.error(`check-ux-polish-wave: FAIL — ${m}`); failed = true; }
function read(p) { return fs.readFileSync(path.join(root, p), 'utf8'); }

                                                                            
const think = read('src/components/chat/ThinkingSelector.tsx');
if (!/position:\s*'fixed'/.test(think)) fail('ThinkingSelector panel must use position:fixed (was absolute → off-screen at right edge)');
if (!/triggerRef/.test(think)) fail('ThinkingSelector must anchor the panel to a triggerRef');
if (!/Math\.min\(.*window\.innerWidth/.test(think.replace(/\n/g, ' '))) fail('ThinkingSelector must clamp panel left into the viewport');
                                                                                     
                                                                                    
if (/bottom-full mb-2 left-1\/2/.test(think)) fail('ThinkingSelector must not use the old centered-absolute panel (clips off-screen)');

                                                         
const chat = read('src/components/ChatPane.tsx');
if (!/kbNavRef/.test(chat)) fail('model picker must gate scrollIntoView behind kbNavRef (hover must not scroll the list)');
if (!/if \(!el \|\| !kbNavRef\.current\) return;/.test(chat)) fail('kbModelRowRef must early-return when not keyboard nav');

                                          
                                                                                   
if (!/dist <= 8\) updateBottomFollow\(true\)/.test(chat)) fail('chat magnet must re-engage only at the very bottom (<=8px)');
if (!/top < lastTopRef\.current - 1\) updateBottomFollow\(false\)/.test(chat)) fail('chat magnet must release on ANY upward scroll (direction-based gate, supersedes the px threshold)');
if (!/function onWheel\(e: WheelEvent\)/.test(chat)) fail('chat must release the magnet on wheel scroll-up (intent capture)');
if (!/setAtBottom\(dist < 120\)/.test(chat)) fail('jump button must use the looser 120px threshold');

                                                 
const main = read('electron/main.ts');
if (!/win\.webContents\.on\('context-menu'/.test(main)) fail('main window must have a context-menu handler for spellcheck suggestions');
if (!/replaceMisspelling/.test(main)) fail('spellcheck menu must call replaceMisspelling');
if (!/params\.isEditable/.test(main)) fail('spellcheck menu must gate on params.isEditable (never collide with React menus)');

                                                  
if (!/media:videoFrames/.test(main)) fail('main must expose media:videoFrames IPC (ffmpeg frame extraction)');
if (!/videoFrames/.test(read('electron/preload.ts'))) fail('preload must bridge attachment.videoFrames');
if (!/a\.type === 'video' && a\.videoFrames\?\.length/.test(chat)) fail('Claude send path must emit video frames as image blocks');

                                                                  
if (!/let assistantId = nanoid\(\)/.test(chat)) fail('assistantId must be mutable (let) so a steer can split the segment');
if (!/retarget every stream handler at the new segment/.test(chat)) fail('steer-injected handler must start a fresh assistant segment');

                                          
if (!/subagent_operating_style/.test(main)) fail('sub-agents must get the operating-style (persona + tool discipline) directive');

if (failed) process.exit(1);
console.log('check-ux-polish-wave: OK (slider clamp · picker no-magnet · scroll thresholds · spellcheck · video frames · steer split · subagent style)');
