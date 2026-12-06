                                                                                           
                                                                                          
                                                                                              
                                                         
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const main = rd('electron/main.ts');
const chat = rd('src/components/ChatPane.tsx');
const term = rd('src/components/TerminalModal.tsx');
const bg = rd('src/components/BackgroundTasksModal.tsx');
const code = rd('src/components/CodeEditorPane.tsx');
const sessions = rd('src/stores/sessions.ts');
const fails = [];
let mutationsProven = 0;
const need = (c, m) => { if (!c) fails.push(m); };

function section(src, startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  if (start < 0) return '';
  const end = src.indexOf(endMarker, start + startMarker.length);
  return src.slice(start, end < 0 ? src.length : end);
}

function mutateSection(src, startMarker, endMarker, mutate) {
  const start = src.indexOf(startMarker);
  if (start < 0) return src;
  const end = src.indexOf(endMarker, start + startMarker.length);
  const stop = end < 0 ? src.length : end;
  return src.slice(0, start) + mutate(src.slice(start, stop)) + src.slice(stop);
}

function proveMutation(label, src, mutate, assertion) {
  const mutant = mutate(src);
  if (mutant === src) fails.push(`${label}: mutation was a no-op`);
  else if (assertion(mutant)) fails.push(`${label}: mutation did not trip the assertion`);
  else mutationsProven++;
}

                           
need(/ipcMain\.handle\('clipboard:readText'/.test(main), '#5: clipboard:readText IPC for terminal Paste');
need(/onContextMenu=\{\([A-Za-z_$][\w$]*\) => \{\s*try \{ setMenuSel\(termRef\.current\?\.getSelection\(\)/.test(term), '#5: terminal mount captures selection on right-click');
need(/label: 'Copy'/.test(term) && /label: 'Paste'/.test(term) && /label: 'Attach selection to chat'/.test(term), '#5: Copy/Paste/Attach menu items');
need(/cab:attach-text-to-chat/.test(term) && /cab:attach-text-to-chat/.test(chat), '#5: attach-text-to-chat event dispatched + handled');
need(/onAttachText[\s\S]{0,400}appendAttachments\(\[\{ type: 'text'/.test(chat), '#5: ChatPane attaches the terminal text as a text attachment (active session only)');

                                  
need(/port\?: number; url\?: string/.test(main), '#6: BgProcess carries a detected url');
need(/if \(!bp\.url\) \{ const p = detectPort\(s\); if \(p\) \{ bp\.port = p; bp\.url = `http:\/\/localhost:\$\{p\}`/.test(main), '#6: bg output detects the dev-server URL');
need(/url: p\.url,/.test(main), '#6: processes:list returns url');
need(/function openInBrowser\(url: string\)/.test(bg) && /cab:navigate-browser/.test(bg), '#6: modal Open button navigates the browser pane');
need(/selected\.url && \(/.test(bg), '#6: Open button shown only when a url was detected');

                             
need(/function mediaKindFor\(/.test(code) && /function isMediaPath\(/.test(code), '#4: media path helpers');
need(/function MediaFileView\(/.test(code), '#4: MediaFileView component');
need(/if \(media\) \{ inFlightRef\.current\.delete\(p\); return; \}/.test(code), '#4: openFile skips the text read for media');
need(/activeTab && isMediaPath\(activeTab\) \?/.test(code), '#4: render branch shows the media preview');
need(/window\.api\.attachment\s*\n?\s*\.dataUrl\(path\)|window\.api\.attachment\.dataUrl\(path\)/.test(code), '#4: streams bytes via attachment.dataUrl');
need(/if \(isMediaPath\(info\.path\)\) \{ setMediaVersions/.test(code), '#4: agent edit bumps the media cache-bust version');

                                      
need(/function moveAttachment\(from: number, to: number\)/.test(chat), '#9: moveAttachment mutator');
need(/dragAttIdxRef = useRef<number \| null>\(null\)/.test(chat), '#9: drag index ref');
need(/onDrop=\{\(e\) => \{ e\.preventDefault\(\); const from = dragAttIdxRef\.current; if \(from !== null && from !== i\) moveAttachment\(from, i\)/.test(chat), '#9: drop reorders the attachment array');

                         
need(/const unavailable = modelProvider === 'claude' && !auth\.signedIn && !apiKey;/.test(chat), '#10A: accurate unavailable = claude with no auth');
need(/disabled=\{unavailable\}/.test(chat) && /if \(unavailable\) return;/.test(chat), '#10A: unavailable rows are disabled + non-clickable');
const setModelPersistsGlobalPair = (src) => {
  const body = section(src, '  setModel(id, model, provider) {', '\n  setEffort(');
  const persistenceCalls = body.match(/persistSetting\(/g) || [];
  return (
    body.includes('(window as any).__cab_lastModel = model;')
    && body.includes('(window as any).__cab_lastEffort = selectedEffort;')
    && /void persistSetting\(\{\s*lastModel:\s*model,\s*lastEffort:\s*selectedEffort\s*\}\);/.test(body)
    && persistenceCalls.length === 1
  );
};
need(setModelPersistsGlobalPair(sessions), '#10B: setModel persists the global last-model and normalized effort atomically');
proveMutation(
  '#10B global last-model mirror',
  sessions,
  (src) => mutateSection(
    src,
    '  setModel(id, model, provider) {',
    '\n  setEffort(',
    (body) => body.replace('(window as any).__cab_lastModel = model;', ''),
  ),
  setModelPersistsGlobalPair,
);
proveMutation(
  '#10B atomic last-model persistence',
  sessions,
  (src) => mutateSection(
    src,
    '  setModel(id, model, provider) {',
    '\n  setEffort(',
    (body) => body.replace('lastModel: model, lastEffort: selectedEffort', 'lastEffort: selectedEffort'),
  ),
  setModelPersistsGlobalPair,
);
proveMutation(
  '#10B matched last-effort persistence',
  sessions,
  (src) => mutateSection(
    src,
    '  setModel(id, model, provider) {',
    '\n  setEffort(',
    (body) => body.replace('lastEffort: selectedEffort', "lastEffort: 'ultracode'"),
  ),
  setModelPersistsGlobalPair,
);
need(/migrateModelId\(cached\.defaultModel\) \|\| lastModel \|\| model/.test(sessions), '#10B: newSession prefers last-model when Customize does not pin one');

if (fails.length) {
  console.error('check-parity-wave1: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log(`check-parity-wave1: OK (${mutationsProven} mutation self-tests)`);
