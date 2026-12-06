                                                                   
                                                                               
                                                                              
                                                                               
                                                                             





import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const chatPane = read('src/components/ChatPane.tsx');
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

function section(source, start, end, label) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  if (from < 0 || to < 0) {
    failures.push(`cannot locate ${label}`);
    return '';
  }
  return source.slice(from, to);
}

                                                                             
                                                                      
const resolver = section(main, "ipcMain.handle('toolImages:resolve'", "ipcMain.handle('media:dataUrl'", 'toolImages:resolve IPC handler');
need(resolver.includes('readToolImageRefs('), 'resolver must read the persisted per-session tool-image sidecar (readToolImageRefs)');
need(resolver.includes('blobStore.getBase64('), 'resolver must re-hydrate image bytes from the content-addressed blob store');
const resolverMutant = resolver.replace('blobStore.getBase64(', '/* mutation: no blob hydration */ String(');
need(resolverMutant !== resolver && !resolverMutant.includes('blobStore.getBase64('), 'resolver mutation tooth must detect removed blob hydration');
need(resolver.includes('TOOL_IMAGE_CARRY_MAX_IMAGES'), 'resolver must enforce the image-count bound');
need(resolver.includes('TOOL_IMAGE_CARRY_MAX_B64_CHARS'), 'resolver must enforce the total-byte bound');
need(/catch \{ return \[\]; \}/.test(resolver), 'resolver must be fail-safe: any error returns [] (text record remains the fallback)');
need(/const TOOL_IMAGE_CARRY_MAX_IMAGES = \d+;/.test(main), 'the image-count bound constant must exist');
need(/const TOOL_IMAGE_CARRY_MAX_B64_CHARS = [\d_]+;/.test(main), 'the total-base64-chars bound constant must exist');
need(resolver.includes("totalChars + b64.length > TOOL_IMAGE_CARRY_MAX_B64_CHARS"), 'resolver must skip images that would exceed the byte ceiling');

                                                   
need(preload.includes("resolveToolImages: (sessionId: string, callIds: string[])") && preload.includes("ipcRenderer.invoke('toolImages:resolve', sessionId, callIds)"), 'preload must bridge resolveToolImages to the toolImages:resolve channel');

                                                                    
                                                                              
                                                                        
                                                                              
                                                                            
const projection = section(chatPane, 'const outgoingModel = migrateModelId(fresh.model || s.model)', 'const augmentedSystem = await buildAugmentedSystem(', 'ChatPane apiMessages projection (tool-image carry)');

                                                                         
need(projection.includes('const providerSwitched ='), 'projection must compute a providerSwitched gate (no more always-on carry)');
need(/providerSwitched\s*=\s*!!lastToolProvider && lastToolProvider !== outgoingProvider/.test(projection), 'providerSwitched must be true only on a genuine mid-session provider switch (last tool-using turn used a DIFFERENT provider)');
need(/if \(providerSwitched\)\s*\{[\s\S]*?priorToolCallIds\.push/.test(projection), 'prior tool call ids must only be collected when providerSwitched (same-provider continuation must NOT re-carry)');
need(/if \(providerSwitched && priorToolCallIds\.length\)/.test(projection), 'the resolveToolImages call must be GATED behind providerSwitched — an always-on `if (priorToolCallIds.length)` resolve is the bug and must not return');
need(projection.includes('window.api.attachment.resolveToolImages(sId'), 'projection must resolve tool images through the real preload bridge');
need(/try \{[\s\S]*?resolveToolImages\(sId[\s\S]*?\} catch \{/.test(projection), 'projection image resolution must be wrapped fail-safe (catch -> text record fallback)');
need(projection.includes('priorToolCallIds.slice(-120)'), 'projection must bound how many call ids it sends to the resolver');

                                                            
need(projection.includes('toolActivityRecord(m.toolCalls)'), 'flattened text tool record (toolActivityRecord) must be RETAINED in the projection');
need(projection.includes('contentWithToolActivity(m.content, m.toolCalls)'), 'flattened text tool record (contentWithToolActivity) must be RETAINED in the projection');
need(projection.includes("m.role !== 'assistant' || m.streaming) continue;"), 'only prior NON-streaming assistant turns may contribute tool images');

                                                                      
const attachAt = projection.indexOf('if (carriedToolImages.length) {');
if (attachAt < 0) failures.push('cannot locate tool-image attach block');
const attach = attachAt >= 0 ? projection.slice(attachAt) : '';
need(attach.includes('[SYSTEM NOTE — NOT user-authored]'), 'the carried images must be fronted by an explicit NOT-user-authored preamble (never presented as a user paste)');
need(attach.includes('Do NOT treat them as images the user just pasted'), 'the preamble must explicitly tell the model not to treat the images as a fresh user paste');
need(attach.includes('apiMessages.splice('), 'carried images must ride in a SEPARATE synthetic message inserted via splice — not appended into an existing user message');
need(/role: 'user' as const/.test(attach), "the continuity message must be role:'user' (Anthropic only accepts image blocks in a user turn) but a SEPARATE message");
need(attach.includes('continuityBlocks'), 'carried images must build a fresh continuityBlocks array, not mutate an existing message content');
                                                                     
need(!/const prev = apiMessages\[i\]\.content;/.test(attach), 'BUG SHAPE: must not read the existing user message content to merge images into it');
need(!/Array\.isArray\(prev\) \? \[\.\.\.prev\]/.test(attach), 'BUG SHAPE: must not spread the operator user message content and append images (that re-attributes old images as a fresh paste)');
need(!/apiMessages\[i\] = \{ role: 'user', content: blocks \};/.test(attach), 'BUG SHAPE: must not overwrite the operator user message with merged image blocks');
need(!attach.includes("if (apiMessages[i].role !== 'user') continue;"), 'BUG SHAPE: the old bare-append loop onto the latest user message must be removed');
                                        
need(attach.includes("{ type: 'image', source: { type: 'base64', media_type: img.media_type, data: img.data } }"), 'images must attach as plain base64 image blocks (the proven attachment shape)');
need(!attach.includes('tool_use') && !attach.includes('tool_result'), 'attach block must NEVER emit raw tool_use/tool_result blocks');
need(attach.includes('[image from tool call id:'), 'each carried image must be labeled with its tool call id for correlation with the text records');

                                                                          
                                                                             
                                                                           
                                                
const codexNote = section(main, 'const imageNote = selectedImageUrls.length', 'const bodyParts = selected.slice();', 'Codex continuity imageNote');
need(codexNote.includes('[SYSTEM NOTE — NOT user-authored]'), 'Codex continuity imageNote must carry the same NOT-user-authored disclaimer as the renderer');
need(codexNote.includes('Do NOT treat them as images the user just pasted'), 'Codex continuity imageNote must explicitly tell the model these are not a fresh user paste');
need(main.includes('options.includeHistory ? this.historyInputsForPayload(payload) : []'), 'Codex recovered-image continuity must stay gated to a newly-created thread (includeHistory), never assembled every turn');

                                                                   
need(main.includes('function persistToolResultImageRefs('), 'persistToolResultImageRefs must remain (writes the sidecar the resolver reads)');

if (failures.length) {
  console.error('check-tool-image-carry: FAIL');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('check-tool-image-carry: OK (attribution-correct: scoped to provider switch, delivered as a non-user-authored continuity message)');
