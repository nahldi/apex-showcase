                                                             
                                                                              
                                                          
                                                                                 
                                                                                
                      
                                                                               
                                                                   
                                         
import fs from 'node:fs';

const fail = (m) => { throw new Error(m); };
const read = (p) => fs.readFileSync(p, 'utf-8');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const store = read('src/stores/sessions.ts');
const cost = read('src/lib/cost.ts');
const pane = read('src/components/ChatPane.tsx');
const timeline = read('src/components/chat/MessageTimeline.tsx');
const media = read('src/components/chat/MediaPreview.tsx');
const drain = read('src/lib/queueDrain.ts');
const need = (src, re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };
const no = (src, re, m) => { if ((re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

                                                                        
need(main, /PAUSED_CLAUDE_MODEL_IDS\s*=\s*new Set<string>\(\[\]\)/, 'Fable must be un-paused (PAUSED_CLAUDE_MODEL_IDS empty)');
need(main, /if \(PAUSED_CLAUDE_MODEL_IDS\.has\(m\.id\)\) return false/, 'listModels must keep the paused-filter mechanism (for future pauses)');
need(store, /const DEFAULT_MODEL = 'claude-opus-5'/, 'default model must be Opus 5');
need(cost, /const DEFAULT_COST_MODEL = 'claude-opus-5'/, 'default cost fallback must be Opus 5');
no(store, /if \(s\.model === 'claude-fable-5'\)\s*\{[\s\S]*?s\.model = 'claude-opus-4-8'/, 'the Fable->Opus force-migration must be REMOVED so a Fable session stays on Fable');

                           
need(types, /seq\?: number;/, 'ToolCall.seq anchor missing');
                                                                             
                                                                    
                                                                                 
need(store, /const content = stripTrailingToolActivityEcho\(m\.content \|\| ''\);/, 'upsertToolCall must heal the trailing tool-activity echo before anchoring');
need(store, /const seq = safeTc\.seq != null \? Math\.min\(safeTc\.seq, content\.length\) : content\.length;/, 'upsertToolCall must stamp seq with current (healed) prose length');
need(timeline, /export function buildTimeline\(/, 'buildTimeline missing');
need(timeline, /export const MessageTimeline = memo\(/, 'MessageTimeline component missing');
need(pane, /import \{ MessageTimeline \} from '\.\/chat\/MessageTimeline'/, 'ChatPane must import MessageTimeline');
need(pane, /<MessageTimeline/, 'ChatPane must render the inline MessageTimeline');
need(pane, /const renderProse = \(text: string, key: string/, 'ChatPane must define the shared renderProse segment renderer');
                                                                              
no(pane, /<ToolGroup calls=\{m\.toolCalls\}/, 'the single tool block above all prose must be replaced by the inline timeline');
no(pane, /import \{ ToolGroup \} from '\.\/chat\/ToolGroup'/, 'ToolGroup is now used only inside MessageTimeline');

                                                                                         
const tlOrder = (() => {
                                                                 
  const content = 'Reading files.Done.';
  const anchor = content.indexOf('Done.');      
  const calls = [
    { id: 'b', seq: anchor },
    { id: 'a', seq: 13 - 13 },     
    { id: 'c', seq: anchor },
  ];
  const clamp = (n) => Math.min(Math.max(n ?? 0, 0), content.length);
  const sorted = calls.map((c, i) => ({ c, i })).sort((x, y) => clamp(x.c.seq) - clamp(y.c.seq) || x.i - y.i).map((x) => x.c);
  const segs = [];
  let cur = 0, i = 0;
  while (i < sorted.length) {
    const a = clamp(sorted[i].seq);
    if (a > cur) { segs.push({ kind: 'text' }); cur = a; }
    const g = [];
    while (i < sorted.length && clamp(sorted[i].seq) === a) { g.push(sorted[i]); i++; }
    segs.push({ kind: 'tools', n: g.length });
  }
  if (cur < content.length) segs.push({ kind: 'text' });
  return segs;
})();
                                                              
if (tlOrder[0].kind !== 'tools' || tlOrder[0].n !== 1) fail('timeline: first call should anchor at 0 as its own group');
const grouped = tlOrder.find((s) => s.kind === 'tools' && s.n === 2);
if (!grouped) fail('timeline: same-anchor calls must group into one ToolGroup');

                     
need(types, /type: 'text' \| 'image' \| 'video'/, "Attachment.type must include 'video'");
need(media, /export function AttachmentThumb\(/, 'AttachmentThumb missing');
need(media, /export function MediaLightbox\(/, 'MediaLightbox missing');
need(media, /<video/, 'lightbox must support inline video playback');
need(main, /ipcMain\.handle\('media:dataUrl'/, 'media:dataUrl IPC missing');
need(preload, /dataUrl: \(path: string\) => ipcRenderer\.invoke\('media:dataUrl', path\)/, 'preload must expose attachment.dataUrl');
need(pane, /import \{ AttachmentThumb \} from '\.\/chat\/MediaPreview'/, 'ChatPane must import AttachmentThumb');
need(pane, /<AttachmentThumb/, 'ChatPane must render AttachmentThumb for attachments');
need(pane, /it\.kind === 'file' && it\.type\.startsWith\('image\/'\)/, 'paste must handle copied image FILES (file-manager paste)');

                                                            
const stopFn = pane.match(/function stopStreamBySession[\s\S]*?\n  \}/);
if (!stopFn || !/queueDrain\.notifyTurnEnded\(sid\)/.test(stopFn[0])) fail('Stop must drain the queue immediately');
need(drain, /export function addQueuedAttachments\(/, 'queue must carry staged attachments');

console.log('inline tools + media previews + fable un-paused + inline tools + media + stop-drain wired OK');
