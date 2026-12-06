import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const disk = {
  app: read('src/App.tsx'),
  chat: read('src/components/ChatPane.tsx'),
  audio: read('src/components/AudioDevicePicker.tsx'),
  browser: read('src/components/BrowserPane.tsx'),
  activity: read('src/components/ActivityPanel.tsx'),
  launcher: read('src/components/AppLauncherModal.tsx'),
  collab: read('src/components/CollabSessionModal.tsx'),
  elxr: read('src/components/elxr/ElxrView.tsx'),
  elxrControl: read('src/components/ElxrControlPanel.tsx'),
};

function verify(src) {
  const failures = [];
  const must = (key, re, label) => { if (!re.test(src[key])) failures.push(label); };

  must('audio', /await window\.api\.settings\.set\(\{ \[AUDIO_INPUT_KEY\]: id \}\);[\s\S]{0,140}setInputId\(id\)/, 'microphone state may change only after durable settings write');
  must('audio', /await window\.api\.settings\.set\(\{ \[AUDIO_OUTPUT_KEY\]: id \}\);[\s\S]{0,140}setOutputId\(id\)/, 'speaker state may change only after durable settings write');
  must('audio', /disabled=\{needPerm \|\| saving !== null\}/g, 'both audio pickers must lock while a write is pending');
  if ((src.audio.match(/disabled=\{needPerm \|\| saving !== null\}/g) || []).length !== 2) failures.push('both audio pickers need the pending lock');
  must('audio', /role="alert"[\s\S]{0,100}\{error\}/, 'audio persistence failures must be visible');

  must('browser', /if \(workspacePickerPendingRef\.current\) return null;[\s\S]{0,180}window\.api\.workspace\.pickFileOrFolder\(\)/, 'browser picker must be single-flight');
  if ((src.browser.match(/window\.api\.workspace\.pickFileOrFolder\(\)/g) || []).length !== 1) failures.push('browser picker calls must go through one guarded helper');
  must('browser', /const removeBookmark[\s\S]{0,220}?try \{\s*await window\.api\.bookmarks\.delete\(id\);\s*window\.dispatchEvent[\s\S]{0,120}?\} catch/, 'bookmark UI may update only after delete succeeds');
  must('browser', /Bookmark was not removed:/, 'bookmark delete failure must be visible');

  must('activity', /await clear\(\);\s*await refreshErrors\(\);[\s\S]{0,180}setClearError\(/, 'error-log clear must refresh only on success and show failure');
  must('activity', /disabled=\{clearingErrors\}/, 'error-log clear must lock while pending');
  must('activity', /role="alert"[\s\S]{0,100}\{clearError\}/, 'error-log clear failure must be visible');

  must('launcher', /if \(pickerPendingRef\.current\) return null;[\s\S]{0,180}window\.api\.workspace\.pick\(\)/, 'app launcher folder picker must be single-flight');
  if ((src.launcher.match(/window\.api\.workspace\.pick\(\)/g) || []).length !== 1) failures.push('launcher picker calls must go through one guarded helper');
  must('launcher', /disabled=\{pickerPending\}/, 'launcher picker controls must lock while pending');

  must('chat', /startingSessionRef\.current[\s\S]{0,240}const created = newSession\(\);[\s\S]{0,120}forcePersistNow\(created\.id\)/, 'empty session creation must be single-flight and durably persisted');
  must('chat', /disabled=\{startingSession\}/, 'empty session button must lock while pending');

  must('app', /catch \(cause\) \{\s*rendererCancelError =/, 'failed renderer cancellation must preserve an error receipt');
  must('app', /if \(rendererCancelError\) \{\s*data = \{ ok: false, stopped: false, error:/, 'failed cancellation may not report success');
  must('app', /Could not load the complete desktop transcript:/, 'mobile full-history hydration failure must be surfaced');
  must('app', /Export stopped because the complete transcript could not be loaded:/, 'export hydration failure must be surfaced');
  must('app', /data = \{ ok: false, error: e instanceof Error \? e\.message : String\(e\) \};/, 'every portal request exception must return a typed error');

  must('collab', /try \{[\s\S]{0,100}await window\.api\.clipboard\.writeText\(share\.url\);[\s\S]{0,140}catch \(e\)/, 'invite clipboard failure must be visible');
  must('elxr', /<Badge variant="neutral" title=\{workspacePath \|\| undefined\}>\{workspaceName\}<\/Badge>/, 'ELXR workspace basename must expose the full path');
  must('elxrControl', /title=\{data\.workspaceDir\}/, 'ELXR control workspace path must expose its full value');

  return failures;
}

const failures = verify(disk);
if (failures.length) {
  console.error('check-honesty-pending FAIL:');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}

const mutants = [
  ['audio write order', { ...disk, audio: disk.audio.replace('await window.api.settings.set({ [AUDIO_INPUT_KEY]: id });\n      setInputId(id);', 'setInputId(id);\n      await window.api.settings.set({ [AUDIO_INPUT_KEY]: id });') }],
  ['browser picker gate', { ...disk, browser: disk.browser.replace('if (workspacePickerPendingRef.current) return null;', 'if (false) return null;') }],
  ['bookmark honest delete', { ...disk, browser: disk.browser.replace('await window.api.bookmarks.delete(id);\n      window.dispatchEvent', 'window.dispatchEvent') }],
  ['activity clear receipt', { ...disk, activity: disk.activity.replace('await clear();\n      await refreshErrors();', 'void clear();\n      await refreshErrors();') }],
  ['launcher picker gate', { ...disk, launcher: disk.launcher.replace('if (pickerPendingRef.current) return null;', 'if (false) return null;') }],
  ['empty session durability', { ...disk, chat: disk.chat.replace('if (!await forcePersistNow(created.id))', 'if (false)') }],
  ['cancel failure honesty', { ...disk, app: disk.app.replace('data = { ok: false, stopped: false, error:', 'data = { ok: true, stopped: true, error:') }],
  ['portal typed exception', { ...disk, app: disk.app.replace('data = { ok: false, error: e instanceof Error ? e.message : String(e) };', 'data = null;') }],
  ['invite copy receipt', { ...disk, collab: disk.collab.replace('} catch (e) {\n      setMsg(e instanceof Error ? e.message : \'Failed to copy link\');', '} catch {}') }],
  ['ELXR full path title', { ...disk, elxrControl: disk.elxrControl.replace('title={data.workspaceDir}', 'data-path={data.workspaceDir}') }],
];

for (const [name, mutant] of mutants) {
  if (verify(mutant).length === 0) {
    console.error('check-honesty-pending MUTATION SURVIVED: ' + name);
    process.exit(1);
  }
}

console.log(`check-honesty-pending OK (${mutants.length}/${mutants.length} mutation teeth)`);
