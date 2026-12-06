                                                                       
                                                                             
                                                                     
                                                                           
                                                                                
                                                                            
                                                               
                                                                              
                                                                           
import fs from 'node:fs';
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
let failures = 0;
const assert = (c, m) => { if (!c) { console.error(`FAIL: ${m}`); failures += 1; } };

const main = read('electron/main.ts');
const chat = read('src/components/ChatPane.tsx');

                                                                               
assert(/const TOOL_WALLCLOCK_MS = 10 \* 60_000;/.test(main), 'TOOL_WALLCLOCK_MS (10 min) must exist');
assert(/const TOOL_TIMEOUT_EXEMPT = new Set<string>\(/.test(main), 'TOOL_TIMEOUT_EXEMPT set must exist');
                                                                                     
                                                                                     
                                                                                 
                                                                           
{
  const setStart = main.indexOf('const TOOL_TIMEOUT_EXEMPT');
  const setEnd = main.indexOf(']);', setStart);
  const exemptSet = main.slice(setStart, setEnd >= 0 ? setEnd : setStart + 1800);
                                                                                   
                                                                                      
                                                                                  
                                                                                         
                                                                    
  for (const t of ['spawn_subagent', 'await_subagents', 'ask_user', 'browser_wait_for', 'mcp_call', 'message_subagent']) {
    assert(new RegExp(`'${t}'`).test(exemptSet), `${t} must be exempt from the per-tool timeout`);
  }
  for (const t of ['bash', 'shell_exec', 'process_start', 'process_logs']) {
    assert(!new RegExp(`'${t}'`).test(exemptSet), `${t} must use the common finite tool wall clock`);
  }
}
const rtIdx = main.indexOf('async function runTool(');
const rtEnd = main.indexOf('async function runToolInner(', rtIdx);
const rtBody = main.slice(rtIdx, rtEnd > rtIdx ? rtEnd : rtIdx + 12000);
                                                                                      
                                                                                           
assert(/const isExempt = TOOL_TIMEOUT_EXEMPT\.has\(name\)/.test(rtBody) && /isExempt \|\| signal\?\.aborted/.test(rtBody), 'runTool must skip the timeout for exempt tools + already-aborted calls');
assert(/Promise\.race\(\[inner, guard\]\)/.test(rtBody), 'runTool must race the tool against the wall-clock guard');

                                                                               
assert(/oc\.format = \{ type: 'json_schema', schema: respFmt\.schema \}/.test(main), 'structured outputs must set output_config.format = { type: json_schema, schema }');
assert(/responseFormat\?: \{ schema\?: unknown \}/.test(main), 'callClaudeStream must read an opt-in payload.responseFormat');
                                                                                            
assert(/body\.output_config && typeof body\.output_config === 'object'/.test(main), 'output_config.format must MERGE into the existing output_config (preserve effort)');
assert(!/body\.response_format/.test(main), 'must NOT use OpenAI-style response_format on the Anthropic wire');

                                                                               
assert(/api\.anthropic\.com\/v1\/models\?limit=100/.test(main), 'must fetch GET /v1/models for live Claude catalog');
assert(/max_input_tokens/.test(main), 'live hydration must read max_input_tokens for the real context window');
assert(/function getCachedClaudeModels\(\)/.test(main) && /stale-while-revalidate/.test(main), 'catalog hydration must be stale-while-revalidate (never blocks the picker)');
assert(/refreshLiveClaudeModels\(\)/.test(main), 'a background refreshLiveClaudeModels() must exist');
                                                                         
const lmIdx = main.indexOf("ipcMain.handle('claude:listModels'");
const lmBody = main.slice(lmIdx, lmIdx + 1500);
assert(/getCachedClaudeModels\(\)/.test(lmBody), 'claude:listModels must hydrate via getCachedClaudeModels()');
assert(/CLAUDE_MODELS_MAIN\.map/.test(lmBody), 'claude:listModels must keep CLAUDE_MODELS_MAIN as the static base');

                                                                               
assert(/function attachAsContext\(m: Message\)/.test(chat), 'attachAsContext(m) must exist');
assert(/appendAttachments\(\[\{\s*type: 'text'/.test(chat.slice(chat.indexOf('function attachAsContext'), chat.indexOf('function attachAsContext') + 700)), 'attachAsContext must append a real type:text Attachment');
                                                                                 
                                                                                     
                                                     
assert(/'Attach as context', onClick: \(\) => (?:attachAsContext|handlers\.attachAsContext)\(m\)/.test(chat), "the 'Attach as context' menu item must call attachAsContext");
                                                                              
assert(/onQuote=\{\(\) => (?:quoteInComposer|handlers\.quoteInComposer)\(m\)\}/.test(chat), 'the bubble Reply-to quote must remain on quoteInComposer (distinct affordance)');

                                                                              
                                                                              
                                                                                
                                                                              
assert(/async function extractVideoFramesFromPath\(/.test(main), 'shared extractVideoFramesFromPath() (used by both video handlers) must exist');
assert(/ipcMain\.handle\('media:videoFramesFromData'/.test(main), 'media:videoFramesFromData (phone bytes → frames) IPC must exist');
assert(/mediaType\.startsWith\('video\/'\)/.test(chat), 'portalAttachmentsToAttachments must route video/* to a real video attachment (not note-only)');
assert(/videoFramesFromData\(a\.data, ext, 6\)/.test(chat), 'the send loop must extract frames from phone video bytes via videoFramesFromData');

                                                                               
                                                                               
assert(/outputSchema\?: unknown/.test(main), 'Codex consult must accept an optional outputSchema');
assert(/validateCodexOutputSchema\(options\.outputSchema\)/.test(main), 'Codex consult must strictly validate its output schema');
assert(/\.\.\.\(outputSchema \? \{ outputSchema \} : \{\}\)/.test(main), 'Codex turn/start must receive the validated camelCase outputSchema');
assert(/output_schema: \{ type: 'object'/.test(main), 'ask_codex tool must expose an output_schema param');
assert(/codexBridge\.consult\(\{[\s\S]{0,500}outputSchema: schema/.test(main), 'ask_codex must forward output_schema to the persistent bridge consult');
assert(!/async function runCodex\(/.test(main), 'the retired one-shot Codex CLI consultation path must stay removed');

                                                                              
                                                                               
                                                       
{
  const ann = (() => { try { return read('src/components/chat/AttachmentAnnotator.tsx'); } catch { return ''; } })();
  assert(/export function AttachmentAnnotator\(/.test(ann), 'AttachmentAnnotator component must exist');
  assert(/canvas\.toDataURL\('image\/png'\)/.test(ann), 'AttachmentAnnotator must flatten the canvas to a PNG');
  const mp = read('src/components/chat/MediaPreview.tsx');
  assert(/onAnnotated\?: \(pngBase64: string\) => void/.test(mp), 'AttachmentThumb must accept onAnnotated');
  assert(/<AttachmentAnnotator/.test(mp), 'AttachmentThumb must render the AttachmentAnnotator');
                                                                       
                                                                                
                                                                               
                                                                               
  assert(/function annotateAttachment\(target: Attachment, pngBase64: string\)/.test(chat), 'ChatPane must replace the attachment with the marked-up PNG (annotateAttachment), targeted by attachment identity');
  assert(/onAnnotated=\{\(b64\) => annotateAttachment\(a, b64\)\}/.test(chat), 'composer thumb must wire onAnnotated → annotateAttachment with the attachment itself, not its index');
  assert(/key=\{attachmentKey\(a\)\}/.test(chat), 'composer attachment row must be keyed by stable attachment identity, never by array index');
}

if (failures) { console.error(`\ncheck:iceboxed-features FAILED (${failures})`); process.exit(1); }
console.log('iceboxed feature batch (timeout + structured outputs + live catalog + attach-context) OK');
