import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1))), '..');
const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.ts'), 'utf8');

function check(src) {
  if (!/interface EmbedEntry[\s\S]*?ownerPid: number/.test(src)) throw new Error('embed must retain actual window owner pid');
  if ((src.match(/registerChildPid\(ownerPid, 'bg'\)/g) || []).length < 2) throw new Error('both embed launch paths must register the handoff window owner');
  if (!/function teardownEmbed[\s\S]*?treeKillPid\(e\.ownerPid\)/.test(src)) throw new Error('teardown must kill the actual embedded window owner');
  if (!/for \(const \[id\] of Array\.from\(embeds\.entries\(\)\)\) \{ try \{ teardownEmbed\(id, true\)/.test(src)) throw new Error('before-quit must kill every embedded app');
  if (!/for \(const id of Array\.from\(embeds\.keys\(\)\)\)[\s\S]*?teardownEmbed\(id, true\)/.test(src)) throw new Error('gone-session reaper must kill its embedded apps');
}

check(source);
const mutations = [
  ['ownerPid: number', 'ownerPid_REMOVED: number'],
  ["registerChildPid(ownerPid, 'bg')", 'void ownerPid', true],
  ['treeKillPid(e.ownerPid)', 'void e.ownerPid'],
  ['teardownEmbed(id, true); } catch {} }', 'teardownEmbed(id, false); } catch {} }'],
];
let caught = 0;
for (const [from, to, replaceAll] of mutations) {
  const changed = replaceAll ? source.split(from).join(to) : source.replace(from, to);
  if (changed === source) throw new Error('useless mutation anchor: ' + from);
  try { check(changed); } catch { caught++; }
}
if (caught !== mutations.length) throw new Error('mutation teeth failed: ' + caught + '/' + mutations.length);
console.log('check-embed-owned-lifecycle: PASS (' + caught + ' mutations caught)');
