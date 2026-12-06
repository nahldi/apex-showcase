                                                                             
                                                                                     
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(path.join(root, 'src/App.tsx'), 'utf8').replace(/\r\n/g, '\n');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                                                                                       
need(/\(x\.messages\?\.length \?\? 0\) === 0/.test(app), 'prune must require messages-empty (never delete a session with content)');
need(/x\.titleSource === 'auto'/.test(app), 'prune must require an auto title (never delete a manually named session)');
                                                                                     
need(/x\.id !== s2\.activeId/.test(app), 'prune must never remove the ACTIVE session');
need(/!x\.pinned/.test(app), 'prune must never remove a pinned session');
need(/EMPTY_PRUNE_GRACE_MS/.test(app) && /now - \(x\.lastActivityAt \|\| x\.createdAt \|\| 0\)\) > EMPTY_PRUNE_GRACE_MS/.test(app), 'prune must apply an idle grace window so a just-opened tab is not yanked');
                                             
need(/emptyUnused\.slice\(0, Math\.max\(0, liveCount - 1\)\)/.test(app), 'prune must keep at least one live session');
need(/s2\.deleteSession\(x\.id\)/.test(app), 'prune must delete the eligible empty tabs');

if (fails.length) {
  console.error('check-empty-session-prune: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-empty-session-prune: OK');
