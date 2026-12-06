                                                                            
                                                                             
                                                                               
                                                                         
                                                                              
                                                               
                                                         
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
let bad = 0;
const fail = (msg) => { bad++; console.error('FAIL check:embed-overlay-zorder - ' + msg); };
const need = (src, file, pat, msg) => {
  const ok = pat instanceof RegExp ? pat.test(src) : src.includes(pat);
  if (!ok) fail(file + ': ' + msg);
};

                                                                                 
const store = read('src/stores/embeds.ts');
need(store, 'embeds.ts', /pushOverlay:\s*\(\)\s*=>\s*set\(\(s\)\s*=>\s*\(\{\s*overlayDepth:\s*s\.overlayDepth\s*\+\s*1/, 'pushOverlay must increment overlayDepth');
need(store, 'embeds.ts', /popOverlay:\s*\(\)\s*=>\s*set\(\(s\)\s*=>\s*\(\{\s*overlayDepth:\s*Math\.max\(0,\s*s\.overlayDepth\s*-\s*1\)/, 'popOverlay must decrement overlayDepth clamped at 0');
need(store, 'embeds.ts', /export const selectOverlayOpen\s*=\s*\(s:\s*OverlayState\)\s*=>\s*s\.overlayDepth\s*>\s*0/, 'must export selectOverlayOpen = overlayDepth > 0');
need(store, 'embeds.ts', /export function useOverlayGuard\(active:\s*boolean\)/, 'must export the useOverlayGuard(active) hook');
need(store, 'embeds.ts', /if \(!active\) return;\s*\n\s*pushOverlay\(\);\s*\n\s*return \(\) => popOverlay\(\);/, 'useOverlayGuard must push while active and pop on cleanup');

                                                                              
                                                                              
const host = read('src/components/EmbedHost.tsx');
need(host, 'EmbedHost.tsx', /import \{[^}]*useOverlay[^}]*selectOverlayOpen[^}]*\} from '\.\.\/stores\/embeds'/, 'must import useOverlay + selectOverlayOpen from the embeds store');
need(host, 'EmbedHost.tsx', /const overlayOpen = useOverlay\(selectOverlayOpen\)/, 'must subscribe overlayOpen via selectOverlayOpen');
const hideBranch = host.match(/if \(overlayOpen\) \{[\s\S]*?\}/);
if (!hideBranch) {
  fail('EmbedHost.tsx: main effect must have an `if (overlayOpen) { ... }` branch');
} else {
  const body = hideBranch[0];
  if (!/window\.api\?\.embed\?\.hide\?\.\(activeIdForPane\)/.test(body)) fail('EmbedHost.tsx: overlayOpen branch must HIDE the active guest (embed.hide(activeIdForPane))');
  if (!/return;/.test(body)) fail('EmbedHost.tsx: overlayOpen branch must return early (never fall through to show)');
  if (/embed\?\.show/.test(body)) fail('EmbedHost.tsx: overlayOpen branch must NOT call embed.show');
}
                                                                                     
const hideIdx = host.indexOf('if (overlayOpen) {');
const showIdx = host.indexOf('window.api?.embed?.show?.(activeIdForPane)');
if (hideIdx < 0 || showIdx < 0 || hideIdx > showIdx) fail('EmbedHost.tsx: overlayOpen hide branch must precede the embed.show call');
need(host, 'EmbedHost.tsx', /\}, \[isActivePane, activeIdForPane, embeds, pushBounds, overlayOpen\]\);/, 'main effect deps must include overlayOpen');

                                                          
const wired = [
  ['src/components/Modal.tsx', /useOverlayGuard\(open \|\| visible\)/],
  ['src/components/PermissionPrompt.tsx', /useOverlayGuard\(!!cur\)/],
  ['src/components/BrowserPermissionPrompt.tsx', /useOverlayGuard\(!!current\)/],
  ['src/components/CommandPalette.tsx', /useOverlayGuard\(open\)/],
];
for (const [file, pat] of wired) {
  const src = read(file);
  need(src, file, /import \{[^}]*useOverlayGuard[^}]*\} from '\.\.\/stores\/embeds'/, 'must import useOverlayGuard');
  need(src, file, pat, 'must call useOverlayGuard with its open-state');
}

if (bad) {
  console.error('check:embed-overlay-zorder FAILED (' + bad + ' problem(s))');
  process.exit(1);
}
console.log('check:embed-overlay-zorder OK - overlay registry + EmbedHost hide-on-overlay + ' + wired.length + ' components wired');
