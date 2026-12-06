                                                                                  
                                                                                  
                                                                               
                                                                                    
                                                                               
                                                                                     
                                                                     
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const ownedStateHygiene = readFileSync(path.join(root, 'electron/apexOwnedStateHygiene.ts'), 'utf8');
const fail = (m) => { console.error(`check-watch-screen-hygiene: FAIL - ${m}`); process.exit(1); };

                                                                  
                                                                                  
                                                                                   
const ws = main.match(/name === 'watch_screen'\)[\s\S]{0,16000}?imageToolResult\(/);
if (!ws) fail('could not find the watch_screen handler');
const body = ws[0];

                                                                             
if (!/let browserWc: Electron\.WebContents \| null = null;[\s\S]{0,260}getOrCreateSessionWebContents\(sessionId\)/.test(body)) {
  fail('watch_screen must resolve the browser webContents ONCE before the capture loop');
}
if (/const wc = await getOrCreateSessionWebContents\(sessionId\);/.test(body)) {
  fail('watch_screen must NOT re-resolve the webContents inside grab() (per-frame latency)');
}
                                                                            
if (!/const nextAt = start \+ Math\.round\(\(\(i \+ 1\) \* totalMs\)/.test(body)) {
  fail('watch_screen fallback must pace frames by wall clock (drift-corrected), not a fixed sleep');
}

                                                                                   
if (!/const HARD_MAX = 64;/.test(body)) {
  fail('watch_screen must cap the returned frames at a 64-frame hard max');
}
if (!/Math\.min\(48, Math\.max\(6, Math\.round\(seconds \* 8\)\)\)/.test(body)) {
  fail('watch_screen default frame count must scale to ~48 (8 fps) so motion reads smooth');
}
if (!/Math\.min\(HARD_MAX, reqFrames\)/.test(body)) {
  fail('watch_screen must clamp the requested frame count to the 64 hard max');
}
if (!/Number\(input\.width\) \|\| 1280/.test(body) || !/Number\(input\.quality\) \|\| 85/.test(body)) {
  fail('watch_screen must default width 1280 + quality 85 for legible detail');
}
if (!/Math\.min\(1600, Math\.round\(Number\(input\.width\)/.test(body)) {
  fail('watch_screen must allow width up to 1600');
}
                                                                                   
                                                                             
                                                               
if (!/wasClamped/.test(body)) {
  fail('watch_screen must compute wasClamped when a request exceeds the hard max');
}
if (!/clamped to the \$\{HARD_MAX\}-frame max/.test(main)) {
  fail('watch_screen must note in the returned text when frames were clamped to the hard max');
}

                                                                             
                                                                         
if (!/fps="\$\{\(frames\.length \/ realSpan\)/.test(main)) {
  fail('the motion_capture envelope must report the real fps so the model reads the timeline correctly');
}
if (!/selection="\$\{selection\}"/.test(main)) {
  fail('the motion_capture envelope must report the selection method (motion-aware vs even)');
}

                                                                                    
if (!/const stamps: number\[\] = \[\];/.test(body)) {
  fail('watch_screen must track a per-frame relative timestamp (stamps[])');
}
if (!/timestamps_ms="\$\{tsList\}"/.test(main)) {
  fail('the motion_capture envelope must include per-frame relative timestamps (timestamps_ms)');
}
                                                                                    
                                            
if (!/rawAt\[idx\] - \(rawAt\[0\] \?\? start\)/.test(body)) {
  fail('the browser path must timestamp each kept frame from its real buffered arrival time');
}

                                                                          
                                                                                   
                                    
if (!/target === 'browser' && browserWc[\s\S]{0,4000}?beginFrameSubscription\(false,/.test(body)) {
  fail('watch_screen must use beginFrameSubscription for the browser target (native-rate frames)');
}
if (!/beginFrameSubscription\(false,[\s\S]{0,900}?raw\.push\(jpeg\)[\s\S]{0,220}?rawAt\.push\(capturedAt\)/.test(body)) {
  fail('watch_screen browser capture must retain compressed subscription frames with their arrival times');
}
if (!/endFrameSubscription\(\)/.test(body)) {
  fail('watch_screen must endFrameSubscription() after buffering the frames');
}

                                                                                 
                                                                               
                                                       
if (!/\.resize\(\{ width: TINY, height: TINY \}\)\.toBitmap\(\)/.test(body)) {
  fail('watch_screen must build tiny 32x32 bitmaps (resize+toBitmap) for change scoring');
}
if (!/const changeScore = \(a: Buffer, b: Buffer\): number =>/.test(body)) {
  fail('watch_screen must compute a per-frame change score from the tiny bitmaps');
}
if (!/sum \/ \(n \* 255\)/.test(body)) {
  fail('the change score must be a mean absolute per-channel delta normalized to 0..1');
}
                                                        
if (!/const anchorCount = Math\.max\(2, Math\.round\(budget \* 0\.4\)\)/.test(body)) {
  fail('watch_screen selection must include ~40% evenly-spaced time anchors');
}
                                                                     
if (!/motion\.sort\(\(a, b\) => b\.score - a\.score\)/.test(body)) {
  fail('watch_screen selection must rank keyframes by motion (highest change first)');
}
                                         
if (!/keep\.add\(0\);/.test(body) || !/keep\.add\(raw\.length - 1\);/.test(body)) {
  fail('watch_screen selection must always keep the first + last buffered frame');
}
                                                                               
if (!/const DEDUPE =/.test(body) || !/changeScore\(tiny\[idx\], tiny\[lastKept\]\) >= DEDUPE/.test(body)) {
  fail('watch_screen selection must drop near-duplicate frames (dedupe vs last kept)');
}
if (!/selection = 'motion-aware';/.test(body)) {
  fail('watch_screen must mark the browser selection as motion-aware when it ran');
}

                                                                                
if (!/if \(!usedFrameSub\) \{[\s\S]{0,400}?const f = await grab\(\);/.test(body)) {
  fail('watch_screen must keep the capturePage wall-clock loop as a fallback (gated on !usedFrameSub)');
}

                       
if (!/function cleanupTransientArtifacts\(\)/.test(main)) fail('cleanupTransientArtifacts() must exist');
const jan = main.match(/function cleanupTransientArtifacts\(\)[\s\S]{0,16000}?\n\}/);
if (!jan) fail('could not read cleanupTransientArtifacts body');
if (!/subagent-output/.test(jan[0])) fail('janitor must bound subagent-output');
if (!/MAX_KEEP/.test(jan[0]) || !/MAX_BYTES/.test(jan[0]) || !/TTL/.test(jan[0])) {
  fail('subagent-output must be bounded by age + count + bytes');
}
if (!/apex-embed-shot-|apex-vframes-|apex-gif-/.test(ownedStateHygiene)
    || !/writeApexTransientOwnershipManifest/.test(main)) {
  fail('ownership-aware janitor must reap crash-leaked OS temp artifacts');
}
                                                                                  
                                                                                    
                                            
if (!/exports', 'screenshots'/.test(jan[0])) fail('janitor must sweep exports/screenshots');
if (!/\.\(png\|jpg\|jpeg\|webp\)/.test(jan[0])) fail('screenshot sweep must cap all agent image shots (not just observe-*)');
                                                                             
                                                                              
if (!/apex-mobile-optic-/.test(ownedStateHygiene) || !/legacy:\s*true/.test(ownedStateHygiene)) {
  fail('temp sweep must reclaim exact legacy mobile-optic profiles');
}
if (!/apex-.*-ud/.test(ownedStateHygiene)) fail('temp sweep must recognize owned apex-*-ud sandbox dirs');
                                                                           
if (!/cleanupTransientArtifacts\(\);[\s\S]{0,200}setInterval\(\(\) => \{ try \{ cleanupTransientArtifacts\(\)[\s\S]{0,80}\.unref\(\)/.test(main)) {
  fail('cleanupTransientArtifacts must run at boot + on a periodic .unref() interval');
}

console.log('check-watch-screen-hygiene: OK');
