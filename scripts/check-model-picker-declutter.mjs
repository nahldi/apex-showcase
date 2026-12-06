                                                                                
                                                                             
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const models = readFileSync(path.join(root, 'src/lib/models.ts'), 'utf8');
const chat = readFileSync(path.join(root, 'src/components/ChatPane.tsx'), 'utf8');
const fail = (m) => { console.error(`check-model-picker-declutter: FAIL - ${m}`); process.exit(1); };

                             
if (!/export const FRONTIER_MODEL_IDS: ReadonlySet<string> = new Set\(\[/.test(models)) {
  fail('models.ts must export FRONTIER_MODEL_IDS');
}
for (const id of ['claude-opus-5', 'claude-opus-4-8', 'gpt-5.6-sol']) {
  if (!new RegExp(`'${id.replace(/[.\-]/g, '\\$&')}'`).test(models)) fail(`FRONTIER_MODEL_IDS must include ${id}`);
}
if (!/export function isFrontierModel\(/.test(models)) fail('models.ts must export isFrontierModel');

                                                                             
                                                           
if (!/const \[showAllModels, setShowAllModels\] = useState\(false\)/.test(chat)) {
  fail('ChatPane must have a showAllModels toggle (default collapsed)');
}
if (!/const visibleModels = useMemo\(\(\) => \{[\s\S]{0,260}isFrontierModel\(m\.id\) \|\| m\.id === effectiveSessionModelId/.test(chat)) {
  fail('visibleModels must filter to frontier models + the session EFFECTIVE (remapped) model when collapsed');
}

                                                                            
                                                                                 
                                                                               
if (!/const effectiveSessionModelId = useMemo\(\(\) => \{[\s\S]{0,220}migrateModelId\(session\?\.model\)/.test(chat)) {
  fail('ChatPane must compute effectiveSessionModelId via migrateModelId (B5 pill truth)');
}
if (!/effectiveSessionModelId = useMemo[\s\S]{0,700}claude-fable-5[\s\S]{0,220}claude-opus-5/.test(chat)) {
  fail('effectiveSessionModelId must mirror the Fable-retirement remap (live catalog non-empty + Fable absent -> Opus 5)');
}
const retiredMap = models.match(/export const RETIRED_MODEL_REMAP:[\s\S]*?\n\};/)?.[0] || '';
if (/'claude-opus-4-8'\s*:/.test(retiredMap)) {
  fail('explicit Opus 4.8 selections must remain selectable and must not be retired/remapped');
}
if (!/const effectiveModelId = effectiveSessionModelId \|\| session\.model;/.test(chat)) {
  fail('the pill effectiveModelId must derive from effectiveSessionModelId');
}
if (!/const active = m\.id === effectiveModelId;/.test(chat)) {
  fail('the picker active-row highlight must use effectiveModelId (not the raw session.model)');
}
                                                                          
                                                                              
                                                                             
                                                                              
if (!/const primaryModelId = migrateModelId\(fresh\.model \|\| s\.model\) \|\| fresh\.model \|\| s\.model;/.test(chat)
  || !/const payloadModel = [\s\S]{0,160}migrateModelId\(liveTurnPart\.model\)[\s\S]{0,60}: primaryModelId;/.test(chat)
  || !/model: payloadModel,/.test(chat)) {
  fail('the send payload must apply the same migrateModelId remap the pill displays (primary + participant branches)');
}

                                                                                 
                                                                            
                                                                                
                                                      
const mainSrc = readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
if (!/const sessionLiveModel = new Map<string, \{ model: string; provider: string \}>\(\);/.test(mainSrc)) {
  fail('main.ts must declare the sessionLiveModel registry');
}
if (!/isFableRetired\(\)\) \{\n    payload = \{ \.\.\.payload, model: 'claude-opus-5' \};\n  \}\n\n  \/\/ B5 MODEL TRUTH[\s\S]{0,700}sessionLiveModel\.set\(String\(payload\.sessionId\)/.test(mainSrc)) {
  fail('callClaudeStream must refresh sessionLiveModel at its entry, AFTER the Fable-to-Opus-5 retirement remap');
}
if (!/const liveTruth = activeSessionLiveModel\(sessionId\);[\s\S]{0,300}model = liveTruth\.model;/.test(mainSrc)) {
  fail('get_runtime must prefer the active live-loop model for the reported model');
}
if (!/const providerGroups = visibleModels\.reduce/.test(chat)) {
  fail('the picker must render from visibleModels (not the full models list)');
}
if (!/orderedModels = useMemo\(\(\) => \{[\s\S]{0,200}of visibleModels/.test(chat)) {
  fail('keyboard-nav orderedModels must follow the visible (filtered) list');
}
if (!/showAllModels \? 'Show fewer models' : `More models \(\$\{hiddenModelCount\}\)`/.test(chat)) {
  fail('the picker must offer a More-models / Show-fewer toggle with the hidden count');
}

console.log('check-model-picker-declutter: OK');
