                                                                                 
                                                                            
                                                                                  
                                                   
                                                                                   
                                   
                                                                                     
                                                                           
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:drag-drop-polish FAIL: ' + m); process.exit(1); };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

                                                      
const cp = read('src/components/ChatPane.tsx');
if (!/Array\.prototype\.includes\.call\(types, 'Files'\)/.test(cp)) fail('ChatPane onDragOver must gate the attach overlay on a real Files drag (ignore session-tab drags)');
if (!/const isFiles =[\s\S]{0,80}if \(!isFiles\) return;/.test(cp)) fail('ChatPane must early-return when the drag is not files (no "Drop files to attach" on a session drag)');
if (!/onDragLeave=\{\(e\) => \{[\s\S]{0,220}!cur\.contains\(to\)[\s\S]{0,40}setDragOver\(false\)/.test(cp)) fail('ChatPane onDragLeave must use relatedTarget containment (no flicker on child crossing)');

                                                          
const sb = read('src/components/SessionsBar.tsx');
if (!/onDragLeave=\{\(e\) => \{[\s\S]{0,420}!cur\.contains\(to\)[\s\S]{0,40}setDragOver\(null\)/.test(sb)) fail('SessionsBar tab onDragLeave must use relatedTarget containment (the reorder ring was twitchy)');

                                               
const sz = read('src/components/SplitDropZones.tsx');
if (!/const outer = \(v: number\) => v < 0\.28 \|\| v > 0\.72;/.test(sz)) fail('SplitDropZones must define an OUTER band (past 28/72%) to leave center');
if (!/const innerBoth = cx > 0\.4 && cx < 0\.6 && cy > 0\.4 && cy < 0\.6;/.test(sz)) fail('SplitDropZones must define an INNER band (40-60% both axes) to re-enter center');
if (!/if \(lastEdgeRef\.current === null\) \{[\s\S]{0,160}if \(!\(outer\(cx\) \|\| outer\(cy\)\)\) return null;/.test(sz)) fail('SplitDropZones: while resting in center it must stay until the cursor passes the outer band (hysteresis)');
if (!/\} else if \(innerBoth\) \{[\s\S]{0,120}lastEdgeRef\.current = null;[\s\S]{0,40}return null;/.test(sz)) fail('SplitDropZones: while on an edge it must return to center only when deep inside the inner band (hysteresis)');
                                                        
if (/const inX = x > r\.width \* 0\.3 && x < r\.width \* 0\.7;/.test(sz)) fail('SplitDropZones still uses the old symmetric 30-70 dead-zone (no hysteresis = the label flip)');

const DASH_RE = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH_RE.test(read('scripts/check-drag-drop-polish.mjs'))) fail('this guard contains an em/en dash');

console.log('check:drag-drop-polish OK');
