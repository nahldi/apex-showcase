                                                                                
                                                                                  
                                                                                
                                                                           
                                                                                  
                                                             
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => {
  const p = path.join(root, rel);
  if (!existsSync(p)) fail(`missing file ${rel}`);
  return readFileSync(p, 'utf8');
};
const fail = (msg) => {
  console.error(`check-grok-integration: FAIL - ${msg}`);
  process.exit(1);
};
const must = (cond, msg) => { if (!cond) fail(msg); };
const has = (src, re, msg) => must(re.test(src), msg);

                                                                              
const gm = read('src/lib/grokMedia.ts');
has(gm, /export function parseGrokMedia\(/, 'grokMedia must export parseGrokMedia');
has(gm, /export function isGrokMediaToolName\(/, 'grokMedia must export isGrokMediaToolName');
has(gm, /GROK_MEDIA_TOOLS\s*=\s*new Set/, 'grokMedia must define GROK_MEDIA_TOOLS set');
has(gm, /generate_grok_image/, 'GROK_MEDIA_TOOLS must include generate_grok_image');
has(gm, /poll_grok_video/, 'GROK_MEDIA_TOOLS must include poll_grok_video');
has(gm, /synthesize_speech/, 'GROK_MEDIA_TOOLS must include synthesize_speech');
                                                                            
has(gm, /\[it\.path,\s*it\.url\]\.filter\(Boolean\)/, 'parseGrokMedia push must key on BOTH path and url to dedupe artifact+url pairs');

                                                                              
const main = read('electron/main.ts');
has(main, /function ensureGrokMcpSeeded\(\)/, 'main.ts must define ensureGrokMcpSeeded');
                                                                         
const seedIdx = main.indexOf('ensureGrokMcpSeeded();');
const scanIdx = main.indexOf('Auto-start configured MCP servers');
must(seedIdx > -1 && scanIdx > -1 && seedIdx < scanIdx, 'ensureGrokMcpSeeded() must be called before the MCP autostart scan');
has(main, /audioMt\s*:\s*Record<string, string>/, 'media:dataUrl must define an audioMt map (audio playback support)');
has(main, /imageMt\[ext\]\s*\|\|\s*audioMt\[ext\]\s*\|\|/, 'media:dataUrl must serve audio mime types');
has(main, /GROK \(mcp__grok-mcp__\*\):/, 'host notice must tell the agent about grok (media + X search)');
has(main, /save_artifacts/, 'host notice must tell the agent to save grok media artifacts');
                                                                              
                                                                            
has(main, /GROK_AGENT_TOOL_ALLOWLIST\s*=\s*new Set/, 'collectMcpToolDefs must curate grok tools via GROK_AGENT_TOOL_ALLOWLIST');
has(main, /function mcpAgentToolAllowlist\(/, 'per-server curation must route through mcpAgentToolAllowlist');
has(main, /const curated\s*=\s*mcpAgentToolAllowlist\(s\)[\s\S]{0,200}!curated\.has\(t\.name\)/, 'collectMcpToolDefs must skip tools not in a curated server allowlist');
has(main, /'generate_grok_image'[\s\S]{0,320}'ask_grok'/, 'grok allowlist must include the media/voice tools + ask_grok');
                                                                              
                                                                              
has(main, /'search_x_posts'[\s\S]{0,140}'search_web'[\s\S]{0,40}'research_with_grok'/, "grok allowlist must KEEP grok's native X search + research_with_grok");
has(main, /PREFER these over loading x\.com/, 'host notice must tell the agent to prefer grok X search over browsing x.com');
has(main, /GMAIL_AGENT_TOOL_ALLOWLIST\s*=\s*new Set/, 'gmail must be curated to its read/send/triage subset');

                                                                              
has(main, /ipcMain\.handle\('grok:realtime:start'/, 'main.ts must handle grok:realtime:start');
has(main, /ipcMain\.on\('grok:realtime:audio'/, 'main.ts must handle grok:realtime:audio');
has(main, /ipcMain\.handle\('grok:realtime:stop'/, 'main.ts must handle grok:realtime:stop');
has(main, /create_realtime_voice_session/, 'realtime start must mint a session via create_realtime_voice_session');
has(main, /xai-client-secret\.\$\{secret\}/, 'realtime ws must auth via the xai-client-secret subprotocol');
has(main, /input_audio_buffer\.append/, 'realtime audio must forward as input_audio_buffer.append');
has(main, /response\.output_audio\.delta/, 'realtime must handle output audio delta events');
has(main, /grok:realtime:event/, 'realtime must emit events to the renderer on grok:realtime:event');
                                                                               
                                                                                 
                                                                         
has(main, /data\.value\s*\|\|/, 'realtime must read the secret from data.value (xAI OpenAI-style client secret)');
has(main, /let grokRealtimeGen\s*=\s*0/, 'realtime must use a generation token to guard the start await-race');
has(main, /grokRealtimeGen !== myGen/, 'realtime start must abandon if superseded during the mint');
has(main, /GROK_MCP_NAME_RE\s*=\s*\/\^grok/, 'grok-mcp matching must be canonical (^grok[-_]?mcp$), not a broad /grok/');
has(main, /pcmBase64\.length\s*>\s*262_144/, 'realtime audio IPC must bound chunk size');
const bq = main.indexOf("app.on('before-quit'");
must(bq > -1 && main.indexOf('grokRealtimeTeardown();', bq) > bq, 'before-quit must tear down the realtime voice session');

                                                                              
const preload = read('electron/preload.ts');
has(preload, /grok:\s*\{/, 'preload must expose a grok namespace');
has(preload, /realtimeStart:/, 'preload grok.realtimeStart');
has(preload, /realtimeSendAudio:/, 'preload grok.realtimeSendAudio');
has(preload, /onRealtimeEvent:/, 'preload grok.onRealtimeEvent');
const types = read('src/types.ts');
has(types, /type:\s*'text'\s*\|\s*'image'\s*\|\s*'video'\s*\|\s*'audio'/, "Attachment.type must include 'audio'");
has(types, /export interface GrokRealtimeEvent/, 'types must export GrokRealtimeEvent');
has(types, /grok:\s*\{[\s\S]{0,400}realtimeStart/, 'types window.api must declare the grok namespace');

                                                                              
for (const f of [
  'src/components/grok/GrokStudioModal.tsx',
  'src/components/grok/VoiceCallModal.tsx',
  'src/lib/grokRealtime.ts',
]) must(existsSync(path.join(root, f)), `missing renderer file ${f}`);

                                                                              
const app = read('src/App.tsx');
has(app, /<GrokStudioModal\b/, 'App must mount GrokStudioModal');
has(app, /<VoiceCallModal\b/, 'App must mount VoiceCallModal');
has(app, /onStartLiveCall=\{/, 'GrokStudioModal must be wired to open the voice call');
has(app, /'grok-create':\s*\(\)\s*=>\s*setGrokStudioOpen\(true\)/, "openModal map must route the media studio (grok-create)");
has(app, /create:\s*\(\)\s*=>\s*setGrokStudioOpen\(true\)/, "openModal map must route 'create'");
has(app, /onOpenGrokCreate=\{/, 'App must wire the SessionsBar Create pill');

                                                                              
const sb = read('src/components/SessionsBar.tsx');
has(sb, /onOpenGrokCreate\?:\s*\(\)\s*=>\s*void/, 'SessionsBar must declare onOpenGrokCreate prop');
has(sb, /aria-label="Open Grok"/, 'SessionsBar must render the Grok pill');

                                                                              
const tcb = read('src/components/chat/ToolCallBlock.tsx');
has(tcb, /isGrokMediaToolName/, 'ToolCallBlock must detect grok media tools');
has(tcb, /parseGrokMedia/, 'ToolCallBlock must parse grok media results for inline render');

                                                                              
const slash = read('src/lib/slashCommands.ts');
has(slash, /\/create|\/grok/, 'slashCommands must expose /create or /grok');

                                                                                    
                                                                                 
                                                                               
const videoTab = read('src/components/grok/VideoTab.tsx');
has(videoTab, /IMAGE-TO-VIDEO ONLY/, 'VideoTab must note grok-imagine-video-1.5 is image-to-video only');
has(videoTab, /generate_grok_image[\s\S]{0,90}grok-imagine-image/, 'VideoTab must auto-seed an image (generate_grok_image) for the 1.5 model');
has(main, /grok-imagine-video-1\.5 is IMAGE-TO-VIDEO ONLY/, 'generateGrokMedia must seed-for-1.5 on the relay/phone path too');
has(main, /seed = resolveGrokArtifacts\(await callTool\('generate_grok_image'/, 'generateGrokMedia video branch must seed an image for 1.5');

                                                                                   
const mv = read('src/components/grok/MediaView.tsx');
has(mv, /onSendToChat\?:\s*\(\)\s*=>\s*void/, 'MediaLightbox must accept onSendToChat');
has(mv, /Send to chat/, 'MediaLightbox must render a Send to chat action');
has(mv, /const dataUrlCache = new Map/, 'MediaView must memoize resolved data URLs (perf)');
const gsm = read('src/components/grok/GrokStudioModal.tsx');
has(gsm, /onSendToChat=\{\(\)\s*=>\s*handleSendToChat\(lightbox\)\}/, 'GrokStudioModal must wire the lightbox send-to-chat');
const appTsx = read('src/App.tsx');
has(appTsx, /item\?\.path\s*\|\|\s*item\?\.url/, 'grok send-to-chat must fall back to url so URL-only items are not silently dropped');

                                                                                  
const voiceTab = read('src/components/grok/VoiceTab.tsx');
has(voiceTab, /selVoice\?\.language[\s\S]{0,140}multilingual/, 'VoiceTab must pass the voice language (skip the generic multilingual) to synthesize_speech');

                                                                                    
                                                                                   
                                                                                   
                                                                                
has(main, /win\.webContents\.session\.setPermissionRequestHandler[\s\S]{0,260}permission === 'media'[\s\S]{0,120}callback\(!types\.includes\('video'\)\)/, 'main window must GRANT the mic (media, not camera) so the Grok voice call can capture audio');
has(main, /setPermissionCheckHandler[\s\S]{0,160}permission === 'media'/, 'main window must allow the media permission CHECK (getUserMedia checks before requesting)');
const gr = read('src/lib/grokRealtime.ts');
has(gr, /inputDeviceId\?:\s*string/, 'grokRealtime start options must accept an input device');
has(gr, /outputDeviceId\?:\s*string/, 'grokRealtime start options must accept an output device');
has(gr, /export async function listAudioDevices\(/, 'grokRealtime must export listAudioDevices for the picker');
has(gr, /deviceId:\s*\{\s*exact:\s*this\.inputDeviceId\s*\}/, 'openMic must capture from the chosen input device');
has(gr, /setSink\(/, 'playback must route output via setSinkId (chosen speaker)');
const adp = read('src/components/AudioDevicePicker.tsx');
has(adp, /listAudioDevices\(\)/, 'AudioDevicePicker must enumerate devices');
has(adp, /settings\.set\(\{\s*\[AUDIO_INPUT_KEY\]/, 'AudioDevicePicker must persist the mic choice to settings');
const vcm = read('src/components/grok/VoiceCallModal.tsx');
has(vcm, /call\.start\(\{\s*inputDeviceId,\s*outputDeviceId/, 'VoiceCallModal must start the call with the chosen devices (voice/persona may follow)');
has(vcm, /<AudioDevicePicker/, 'VoiceCallModal must render the device picker');
const settingsPage = read('src/components/SettingsPage.tsx');
has(settingsPage, /<AudioDevicePicker/, 'Settings must expose the audio device picker too');

                                                                               
                                                                                   
const gap = read('src/components/grok/agentPrompt.ts');
has(gap, /GROK_AGENT_SYSTEM_PROMPT\s*=/, 'must define the Grok agent charter');
has(gap, /<grok_agent>/, 'charter must carry the grok_agent marker');
has(gap, /search_x_posts|analyze_x_user/, 'charter must give the agent grok native X tools');
has(gap, /ask_codex[\s\S]{0,80}spawn_subagents/, 'charter must let it talk to Codex + spawn Opus workers');
has(app, /const ensureGrokSession = useCallback/, 'App must define ensureGrokSession');
has(app, /startsWith\(GROK_AGENT_MARKER\)/, 'ensureGrokSession must find/reuse a Grok session by its charter marker');
has(app, /onOpenGrokCreate=\{\(\)\s*=>\s*setGrokStudioOpen\(true\)\}/, 'the Grok pill must open the Grok Create studio POPUP (image/video/voice), not switch to a chat session (operator ask)');
has(app, /grok:\s*\(\)\s*=>\s*ensureGrokSession\(\)/, "the /grok command still opens the talk-to-Grok chat session");
has(app, /create:\s*\(\)\s*=>\s*setGrokStudioOpen\(true\)/, '/create must still open the media studio');

console.log('check-grok-integration: OK');
