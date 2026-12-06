                                                                               
                                                                               
                                    
import { readFileSync } from 'node:fs';

const fail = (m) => { throw new Error(`check-effort-picker: ${m}`); };
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const need = (src, re, m) => { if (!re.test(src)) fail(m); };
const no = (src, re, m) => { if (re.test(src)) fail(m); };

const selector = read('src/components/chat/ThinkingSelector.tsx');
const effort = read('src/lib/effort.ts');
const sessions = read('src/stores/sessions.ts');
const customize = read('src/components/CustomizeModal.tsx');
const settings = read('src/components/SettingsPage.tsx');
const chat = read('src/components/ChatPane.tsx');
const main = read('electron/main.ts');
const pkg = read('package.json');

                                                                                                                                     
need(selector, /role="radiogroup"[\s\S]{0,80}aria-label="Thinking level"/, 'the picker must be a labelled radiogroup');
need(selector, /levels\.map\(\(lvl, i\)/, 'every row must come from the provider ladder (effortLevelsForModel)');
need(selector, /role="radio"[\s\S]{0,60}aria-checked=\{isActive\}/, 'each tier row must be a real radio with checked state');
need(selector, /tabIndex=\{isActive \? 0 : -1\}/, 'the radiogroup must rove focus (engaged row owns the tab stop)');
no(selector, /apex-reactor/, 'the reactor is gone by operator order — no stage, core, particles, or shockwaves');
no(selector, /role="slider"/, 'the aim-then-engage dial is gone; radios engage directly');

                                                                                                                                              
need(effort, /\{ id: 'xhigh', name: 'Extra'[\s\S]{0,120}tier: 'normal' \},\s*\{ id: 'max'/, 'the Claude ladder must offer Extra (xhigh) between High and Max');
need(main, /if \(isSonnet46 && eff === 'xhigh'\) eff = 'high';/, 'Sonnet 4.6 lacks xhigh and must clamp to high');

                                                                                                                                                                            
need(selector, /ultraEffort\?: Effort;/, 'the picker must accept the lead effort');
need(selector, /onUltraEffortChange\?: \(e: Effort\) => void;/, 'the picker must emit lead-effort changes');
need(selector, /\{isTeamTier && \(/, 'the lead control must render ONLY while a team tier is engaged');
need(selector, /aria-label="Lead thinking level"/, 'the lead control must be its own labelled radiogroup');
need(selector, /leadStopsFor\(baseLevels\)/, "the lead stops must be the provider's plain tiers, never the team tiers");
need(selector, /l\.tier === 'normal' \|\| l\.tier === 'max'/, 'leadStopsFor must filter out ultra/ascend');
need(chat, /ultraEffort=\{session\.ultraEffort\}\s*onUltraEffortChange=\{\(e\) => setUltraEffort\(session\.id, e\)\}/, 'ChatPane must wire the lead control to the session');
need(sessions, /setUltraEffort\(id, effort\) \{\s*get\(\)\.updateSession\(id, \{ ultraEffort: normalizeEffortAlias\(effort\) \|\| effort \}\);/, 'the store must persist the lead effort on the session');
need(chat, /ultraEffort: fresh\.ultraEffort \?\? s\.ultraEffort,/, 'the send payload must carry the lead effort');
need(main, /if \(eff === 'ultracode'\) eff = ultraLeadEffort\(payload\.ultraEffort, 'max'\);/, 'the Claude lead must honor the chosen effort with max as the unset default');
need(main, /if \(eff === 'ascend' \|\| eff === 'ascended'\) eff = ultraLeadEffort\(payload\.ultraEffort, 'xhigh'\);/, 'the Ascend lead must honor the chosen effort with xhigh as the unset default');
need(main, /\['low', 'medium', 'high', 'xhigh', 'max'\]\.includes\(id\) \? id : ceiling;/, 'ultraLeadEffort must only honor plain tiers and fall back to the ceiling');
need(main, /const lead = ultraLeadEffort\(payload\.ultraEffort, 'xhigh'\);/, 'the Codex lead must honor the chosen effort too');

                                                                                                                                                                                
need(selector, /e\.key === 'ArrowDown' \|\| e\.key === 'ArrowRight' \? 1 : e\.key === 'ArrowUp' \|\| e\.key === 'ArrowLeft' \? -1 : 0/, 'arrows must move in both axes (native radio convention)');
need(selector, /if \(e\.key === 'Home' \|\| e\.key === 'End'\)/, 'Home/End must jump the rails');
need(selector, /if \(e\.key === 'Escape'\) onOpenChange\(false\);/, 'Escape must close the panel');

                                                                                                                                                                                                           
no(selector, /#[0-9a-fA-F]{3,8}\b/, 'picker TSX must not hardcode hex colors (tokens only)');
need(selector, /--think-accent-rgb/, 'the picker must read the provider accent tokens');

                                                                                                                                                    
need(sessions, /effort: 'high' as Effort,/, 'newSession must default effort to high (max tiers are explicit, not silent)');
need(sessions, /capInheritedEffort\(normalizeEffortAlias\(cached\.defaultEffort\)\) \|\| \('high' as Effort\)/, 'the customize-cache fallback must be capped to high');
no(sessions, /effort: 'max' as Effort,/, 'the old max default must be gone from newSession');
need(customize, /defaultEffort: 'ultracode',/, 'Customize modal default effort must be ultracode');
need(settings, /useState\('ultracode'\)/, 'Settings default effort must initialize to ultracode');

                                                                                                                                                                                                             
const mutants = [
  ['lead control shown outside team tiers', (s) => s.replace('{isTeamTier && (', '{true && (')],
  ['lead stops include the team tiers', (s) => s.replace("l.tier === 'normal' || l.tier === 'max'", 'true')],
  ['Extra tier dropped from the Claude ladder', null, () => effort.replace(/\s*\/\/ The adaptive Claude API[\s\S]*?\{ id: 'xhigh', name: 'Extra'[^\n]*\n/, '\n')],
];
for (const [label, mutateSelector, mutateEffort] of mutants) {
  const mutated = mutateSelector ? mutateSelector(selector) : selector;
  const mutatedEffort = mutateEffort ? mutateEffort() : effort;
  if (mutateSelector && mutated === selector) fail(`mutation anchor missing: ${label}`);
  if (mutateEffort && mutatedEffort === effort) fail(`mutation anchor missing: ${label}`);
  const survived = (!mutateSelector || (/\{isTeamTier && \(/.test(mutated) && /l\.tier === 'normal' \|\| l\.tier === 'max'/.test(mutated)))
    && (!mutateEffort || /\{ id: 'xhigh', name: 'Extra'[\s\S]{0,120}tier: 'normal' \},\s*\{ id: 'max'/.test(mutatedEffort));
  if (survived) fail(`teeth: ${label} escaped`);
}

                                                                                                                                                                                                              
need(pkg, /"check:effort-picker": "node scripts\/check-effort-picker\.mjs"/, 'package.json must expose check:effort-picker');

console.log('check-effort-picker: OK (ladder radiogroup, Extra tier, lead-thinking control, governor defaults; 3 mutations killed)');
