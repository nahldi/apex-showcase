                                                                     
                                                                                  
                             


import fs from 'node:fs';
const fail = (m) => { console.error('check-elxr-mobile-panel: FAIL - ' + m); process.exit(1); };
const app = fs.readFileSync('mobile-portal/web/app.js', 'utf8');
const m = app.match(/function openElxrPanel\(\)\s*\{[\s\S]*?\n\}/);
if (!m) fail('openElxrPanel not found');
const fn = m[0];
const sheetIdx = fn.indexOf('openSheetNode(');
const openIdx = fn.indexOf('state.elxrOpen = true');
const renderIdx = fn.indexOf('renderElxrPanelBody(');
if (sheetIdx < 0) fail('openElxrPanel must call openSheetNode()');
if (openIdx < 0) fail('openElxrPanel must set state.elxrOpen = true');
if (!(openIdx > sheetIdx)) fail('state.elxrOpen = true MUST be set AFTER openSheetNode() (closeSheet inside it resets it, else the panel renders blank)');
if (!(renderIdx > openIdx)) fail('renderElxrPanelBody() must run AFTER state.elxrOpen = true');
                                                                       
if (!/if \(state\.elxrOpen\) \{ state\.elxrOpen = false/.test(app)) fail('closeSheet must reset state.elxrOpen=false (the invariant this ordering protects)');
console.log('check-elxr-mobile-panel: PASS');
