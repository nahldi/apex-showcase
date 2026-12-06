                                                                        
                                                                             
                                                                
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { transform } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
const fails = [];
const must = (cond, msg) => { if (!cond) fails.push(msg); };

                                                                             
const main = read('electron/main.ts');
must(/enum: \['ask', 'confirm', 'choice', 'form'\]/.test(main), 'ask_user tool def missing ask/form kinds');
must(/kind === 'form'/.test(main) && /questions\b/.test(main), 'ask_user dispatch missing form/questions handling');
must(/kind === 'ask'/.test(main), 'ask_user dispatch missing ask kind');
                                                                                 
                                                                                  
                                                                                    
                                                                                    
must(/import \{ resolveBypassInteractivePrompt \} from '\.\/askUserBypass\.js';/.test(main), 'ask_user/show_diff: production bypass helper import missing');
must(/resolveBypassInteractivePrompt\(permissionMode, name, input\)/.test(main), 'ask_user/show_diff: dispatch must invoke the bypass helper');
const askBypassSource = read('electron/askUserBypass.ts');
try {
  const built = await transform(askBypassSource, { loader: 'ts', format: 'esm', target: 'es2022' });
  const helper = await import(`data:text/javascript;base64,${Buffer.from(built.code).toString('base64')}`);
  for (const permissionMode of ['bypassPermissions', 'dontAsk']) {
    const diff = helper.resolveBypassInteractivePrompt(permissionMode, 'show_diff', {});
    const confirm = helper.resolveBypassInteractivePrompt(permissionMode, 'ask_user', { kind: 'confirm' });
    const required = helper.resolveBypassInteractivePrompt(permissionMode, 'ask_user', { kind: 'confirm', human_required: true });
    must(diff.handled === true && diff.result?.approved === true, `show_diff must auto-approve under ${permissionMode}`);
    must(confirm.handled === true && confirm.result?.confirmed === true, `ask_user confirm must auto-confirm under ${permissionMode}`);
    must(required.handled === true && required.result?.error === 'human_required' && required.result?.confirmed !== true,
      `human_required must never fabricate approval under ${permissionMode}`);
  }
} catch (error) {
  must(false, `ask_user bypass helper fixture failed: ${error?.message || error}`);
}

const widgets = read('src/components/AgentWidgets.tsx');
must(/widget\.kind === 'ask'/.test(widgets), 'AgentWidgets missing ask render');
must(/widget\.kind === 'form'/.test(widgets), 'AgentWidgets missing form render');
must(/function FormField/.test(widgets), 'AgentWidgets missing FormField');
must(/onAsk/.test(widgets) && /onForm/.test(widgets), 'AgentWidgets missing onAsk/onForm responders');

                                                                              
                                                                              
                                                                            
must(/const isOpus5\s*=\s*\/\^claude-opus-5/.test(main), 'Fast mode: Opus 5 eligibility marker missing');
must(/const isOpus48\s*=\s*\/\^claude-opus-4-8/.test(main), 'Fast mode: Opus 4.8 eligibility marker missing');
must(/const speed = \(isOpus5 \|\| isOpus48\) && payload\.fast === true \? 'fast' : undefined;/.test(main),
  'Fast mode: eligibility must be exactly Opus 5 + Opus 4.8 and derive only from payload.fast');
must(/const claudeFastRequested = speed === 'fast';/.test(main),
  'Fast mode: Claude must derive official Fast from the exact supported-model speed gate');
const claudeFastRoute = main.slice(main.indexOf('const claudeFastRequested'), main.indexOf('// Per-session Fable->Opus', main.indexOf('const claudeFastRequested')));
must(!/payload\.fastMode/.test(claudeFastRoute), 'Fast mode: hidden OpenAI/xAI fastMode must never activate Claude Fast');
must(/fast-mode-2026-02-01/.test(main), 'Fast mode: missing official beta header');
must(/if \(claudeFastRequested\) body\.speed = speed/.test(main), 'Fast mode: missing official speed:"fast" request field');
must(!/service_tier\s*=\s*'priority'/.test(main), 'Fast mode must not masquerade as Priority Tier');
must(!/delete body\.speed/.test(main), 'Fast mode must not silently strip speed and retry as standard');
const types = read('src/types.ts');
must(/fast\?: boolean/.test(types), 'types.ts: Session.fast missing');
must(/fastMode\?: boolean/.test(types), 'types.ts: Session.fastMode missing');
must(/speed\?: string/.test(main), 'main usage type must preserve provider-reported speed');
must(/speed: typeof u\.speed === 'string' \? u\.speed : undefined/.test(main), 'cumulative usage must forward provider-reported speed');

const chat = read('src/components/ChatPane.tsx');
must(/normalizeSessionFastFlags/.test(chat), 'ChatPane: provider-normalized Fast flags must own the stream payload');
must(/fast=\{!!session\.fast\}/.test(chat), 'ChatPane: ThinkingSelector must receive Session.fast');
must(/e === 'fast'/.test(chat) && /setFast\(session\.id, true\)/.test(chat), 'ChatPane: Fast selection must preserve effort through the normalized store action');
must(/setFast\(session\.id, false\)[\s\S]{0,100}setEffort\(session\.id, e\)/.test(chat), 'ChatPane: non-Fast efforts must clear Session.fast then set effort');
must(/setFastMode\(session\.id, !fastModeOn\)/.test(chat), 'ChatPane: OpenAI/xAI Fast must use the provider-normalizing store action');
must(!/Toggle Fast mode/.test(chat), 'ChatPane: old separate Fast toggle must be removed');

                                                                             
const fileref = read('src/components/chat/FileRef.tsx');
must(/cab:agent-open-file/.test(fileref), 'FileRef: missing open-file dispatch');
must(/codeVisible:\s*true/.test(fileref) || /codeVisible: true/.test(fileref), 'FileRef: missing setLayout codeVisible reveal');

                                                                             
const think = read('src/components/chat/ThinkingSelector.tsx');
must(/apex-trigger-glow/.test(think), 'ThinkingSelector: cheap GPU glow missing');
must(/requestAnimationFrame/.test(think), 'ThinkingSelector: rAF drag throttle missing');
must(/fast\?: boolean/.test(think), 'ThinkingSelector: Fast must be a first-class virtual effort prop');
must(think.includes("const FAST_OPUS_RE = /^claude-opus-(?:5|4-8)(?:$|[-.])/;") && /id:\s*'fast'/.test(think), 'ThinkingSelector: Fast must be offered only for Opus 5/4.8, never 4.7');
must(/fast && fastEligible \? 'fast'/.test(think), 'ThinkingSelector: Fast active state must come from Session.fast');

const mobile = read('mobile-portal/web/app.js');
must(mobile.includes("const FAST_MODEL_RE = /^claude-opus-(?:5|4-8)(?:$|[-.])/;") && /opts\.unshift\(\{ id: 'fast'/.test(mobile), 'mobile: Fast must be selectable only for Opus 5/4.8, never 4.7');
must(/function setOpenFastMode\(fast, onApplied\)\s*\{[\s\S]{0,180}?requestOpenSessionField\('fast', !!fast,[\s\S]{0,220}?showToast\('ok',[\s\S]{0,120}?Confirmed by the desktop/.test(mobile), 'mobile: Claude Fast must change only through the acknowledged Session.fast authority');
must(/if \(id === 'fast'\) \{\s*setOpenFastMode\(true,\s*\(\) => rebuildEffort\(prov\)\)/.test(mobile), 'mobile: selecting Fast must toggle Session.fast through the shared authority and refresh after the desktop receipt');

                                                                            
                                                                           
                                                                     
const sessionStore = read('src/stores/sessions.ts');
const helperStart = sessionStore.indexOf('export function normalizeSessionFastFlags');
const helperEnd = sessionStore.indexOf('\nexport const useSessions', helperStart);
must(helperStart >= 0 && helperEnd > helperStart, 'sessions store must expose the pure provider Fast normalizer');
if (helperStart >= 0 && helperEnd > helperStart) {
  try {
    const built = await transform(sessionStore.slice(helperStart, helperEnd), { loader: 'ts', format: 'esm', target: 'es2022' });
    const helper = await import(`data:text/javascript;base64,${Buffer.from(built.code).toString('base64')}`);
    const claudeFromGpt = helper.normalizeSessionFastFlags('claude-opus-4-8', 'claude', false, true);
    must(claudeFromGpt.fast === false && claudeFromGpt.fastMode === false,
      'GPT fastMode -> Opus must keep Claude Fast OFF and clear hidden fastMode');
    const claudeOfficialFast = helper.normalizeSessionFastFlags('claude-opus-4-8', 'claude', true, true);
    must(claudeOfficialFast.fast === true && claudeOfficialFast.fastMode === false,
      'Claude Fast may be ON only from Session.fast and must clear fastMode');
    const openaiFast = helper.normalizeSessionFastFlags('gpt-5.6-sol', 'openai', true, true);
    must(openaiFast.fast === false && openaiFast.fastMode === true,
      'OpenAI must clear Claude fast while preserving its own fastMode');
    const xaiFast = helper.normalizeSessionFastFlags('grok-4.5', 'xai', true, true);
    must(xaiFast.fast === false && xaiFast.fastMode === true,
      'xAI must clear Claude fast while preserving its own fastMode');
  } catch (error) {
    must(false, `provider Fast normalizer fixture failed: ${error?.message || error}`);
  }
}

const portal = read('electron/mobilePortal.ts');
const app = read('src/App.tsx');
must(/fastMode\?: boolean/.test(portal), 'mobile portal session/history contracts must carry provider fastMode separately');
must(/SESSION_FIELD_WIRE = \{[\s\S]{0,180}?fast: \['session\.setFast', 'fast'\]/.test(mobile),
  'PWA Claude Fast must map to the authoritative session.setFast/fast field');
must(/ackTypes:\s*\['session\.field\.result'\]/.test(mobile),
  'PWA session fields must wait for the authoritative desktop receipt');
must(/case 'session\.setFast':[\s\S]{0,260}?f\.t === 'session\.setFast' \? 'fast'/.test(portal),
  'mobile portal must map session.setFast to Session.fast');
must(/this\.reply\(f, 'session\.field\.result', \{ ok: true, sessionId: sid, kind: field, \.\.\.authoritative \}\)/.test(portal),
  'mobile portal must acknowledge Fast with the persisted authoritative session');
must(/field === 'fast'\)[\s\S]{0,160}?store\.setFast\(sid, value\)/.test(app),
  'App must apply the phone Fast request through Session.fast');
must(/const persisted = await forcePersistNow\(field === 'delete' \? undefined : sid\)/.test(app),
  'App must persist Session.fast before returning the field receipt');
must(!/remoteSet|setSessionField/.test(read('electron/preload.ts')),
  'the removed preload remote-set bridge must stay absent');
must(/openFastMode/.test(mobile) && /session\.setFastMode/.test(mobile),
  'PWA must keep the separate OpenAI/xAI fastMode control without confusing Claude Fast');

function extractJsFunction(name) {
  const start = mobile.indexOf(`function ${name}(`);
  if (start < 0) return '';
  let depth = 0;
  const bodyStart = mobile.indexOf('{', start);
  for (let i = bodyStart; i < mobile.length; i++) {
    if (mobile[i] === '{') depth++;
    else if (mobile[i] === '}' && --depth === 0) return mobile.slice(start, i + 1);
  }
  return '';
}
const providerControlSource = extractJsFunction('providerFastControl');
must(!!providerControlSource, 'PWA must expose an executable providerFastControl truth helper');
if (providerControlSource) {
  try {
    const providerFastControl = new Function(`${providerControlSource}\nreturn providerFastControl;`)();
    const claude = providerFastControl('claude', false, true);
    const openai = providerFastControl('codex', true, true);
    const xai = providerFastControl('xai', true, true);
    must(claude.on === false && claude.fast === false && claude.fastMode === false && /official Claude Fast/i.test(claude.detail),
      'phone Claude fixture must ignore hidden fastMode and describe official Fast');
    must(openai.on === true && openai.fast === false && openai.fastMode === true && /no thinking/i.test(openai.detail),
      'phone OpenAI fixture must use fastMode and explain absent reasoning');
    must(xai.on === true && xai.fast === false && xai.fastMode === true && /low reasoning/i.test(xai.detail),
      'phone xAI fixture must use fastMode and explain low effort');
  } catch (error) {
    must(false, `PWA provider Fast fixture failed: ${error?.message || error}`);
  }
}

if (fails.length) {
  console.error('check-askuser-fast-filerefs FAILED:\n - ' + fails.join('\n - '));
  process.exit(1);
}
console.log('check-askuser-fast-filerefs OK');
