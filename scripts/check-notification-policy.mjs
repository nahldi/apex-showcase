import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n');
const snapshot = { main: read('electron/main.ts'), preload: read('electron/preload.ts'), types: read('src/types.ts') };

function inspect({ main, preload, types }) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  need(/type NotificationCategory\s*=\s*'worker'\s*\|\s*'update'\s*\|\s*'error'\s*\|\s*'mention'\s*\|\s*'system'/.test(types), 'typed notification categories missing');
  need(/interface AppNotification[\s\S]{0,500}?category:\s*NotificationCategory/.test(types), 'AppNotification.category missing');
  need(/interface NotificationPolicy[\s\S]{0,700}?mutedCategories[\s\S]{0,250}?mutedWorkspaces[\s\S]{0,250}?dnd[\s\S]{0,150}?dndUntil/.test(types), 'notification policy contract incomplete');
  need(main.includes('notification-log.jsonl'), 'durable notification JSONL missing');
  need(/NOTIFICATION_LOG_MAX_(?:BYTES|LINES)/.test(main) && /trimNotificationLog/.test(main), 'bounded notification log trimming missing');
  need(/const notifLog[^=]*=\s*readDurableNotificationLog\(\)/.test(main), 'notification log is not hydrated at boot');
  const pushStart = main.indexOf('function pushAppNotification');
  const pushEnd = main.indexOf("ipcMain.handle('notifications:list'", pushStart);
  const push = pushStart >= 0 && pushEnd > pushStart ? main.slice(pushStart, pushEnd) : '';
  const loggedAt = push.indexOf('persistAppNotification(entry)');
  const mutedAt = push.indexOf('notificationPolicyMutesNativeToast(entry)');
  const nativeAt = push.indexOf('new Notification(');
  need(loggedAt >= 0 && mutedAt > loggedAt && nativeAt > mutedAt, 'pushAppNotification must log, then check mute, before native Notification');
  need(/category\s*!==\s*'error'/.test(main), 'DND must not suppress error notifications');
  need(main.includes("ipcMain.handle('notifications:getPolicy'") && main.includes("ipcMain.handle('notifications:setPolicy'") && main.includes("ipcMain.handle('notifications:list'"), 'notification IPC handlers missing');
  need(/notifications:\s*\{[\s\S]{0,500}?getPolicy:[\s\S]{0,120}?notifications:getPolicy[\s\S]{0,300}?setPolicy:[\s\S]{0,120}?notifications:setPolicy[\s\S]{0,300}?list:[\s\S]{0,120}?notifications:list/.test(preload), 'notification preload contract missing');
  return failures;
}

const failures = inspect(snapshot);
if (failures.length) throw new Error(`check-notification-policy: ${failures.join('; ')}`);
const mutants = [
  ['mute-before-native', 'main', 'notificationPolicyMutesNativeToast(entry)', 'false'],
  ['durable-log', 'main', 'persistAppNotification(entry)', 'void entry'],
  ['category-type', 'types', "'worker' | 'update' | 'error' | 'mention' | 'system'", "'system'"],
];
for (const [label, file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error(`mutation anchor missing: ${label}`);
  const mutant = { ...snapshot, [file]: snapshot[file].replace(from, to) };
  if (inspect(mutant).length === 0) throw new Error(`mutation survived: ${label}`);
}
console.log(`check-notification-policy: PASS (${mutants.length} mutation teeth rejected)`);
