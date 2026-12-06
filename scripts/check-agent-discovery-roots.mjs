import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1))), '..');
const source = fs.readFileSync(path.join(ROOT, 'electron', 'main.ts'), 'utf8');

function check(src) {
  if (!/function secondBrainExists\(/.test(src)) throw new Error('robust second-brain gate missing');
  if (!/for \(const marker of \['SCHEMA\.md', 'index\.md'\]\)/.test(src) || !/const wikiDir = path\.join\(brainDir, 'wiki'\)/.test(src) || !/wiki\.isDirectory\(\)/.test(src)) throw new Error('brain gate must recognize schema, index, or a wiki directory');
  if (!/secondBrainExists\(brainDir\)/.test(src)) throw new Error('subagent injection must use the robust brain gate');
  if (!/path\.join\(apexCodexHome, 'skills', '\.system'\)/.test(src)) throw new Error('Codex .system skill root missing');
  if (!/path\.join\(apexCodexHome, 'plugins', 'cache'\)/.test(src)) throw new Error('Codex plugin cache root missing');
  if (!/function scanCodexPluginCache\(/.test(src) || !/const namespacedName = `\$\{pluginName\}__\$\{entry\.name\}`/.test(src)) throw new Error('plugin skills must be discovered under a namespace');
  if (!/replace\(\/:\/g, '__'\)/.test(src)) throw new Error('plugin:skill alias normalization missing');
  if (!/SKILL_ORIGIN_PRECEDENCE[\s\S]*?\['project', 'user', 'bundled'\]/.test(src)) throw new Error('user precedence must remain above bundled/plugin fallback');
}

check(source);
const mutations = [
  ['secondBrainExists(brainDir)', 'fs.existsSync(path.join(brainDir, \'SCHEMA.md\'))'],
  ["const wikiDir = path.join(brainDir, 'wiki')", "const wikiDir = path.join(brainDir, 'missing')"],
  ["path.join(apexCodexHome, 'skills', '.system')", "path.join(apexCodexHome, 'skills', '.missing')"],
  ["path.join(apexCodexHome, 'plugins', 'cache')", "path.join(apexCodexHome, 'plugins', 'missing')"],
  ['const namespacedName = \x60\x24{pluginName}__\x24{entry.name}\x60;', 'const namespacedName = entry.name;'],
  ["replace(/:/g, '__')", "replace(/:/g, ':')"],
];
let caught = 0;
for (const [from, to] of mutations) {
  const changed = source.replace(from, to);
  if (changed === source) throw new Error('useless mutation anchor: ' + from);
  try { check(changed); } catch { caught++; }
}
if (caught !== mutations.length) throw new Error('mutation teeth failed: ' + caught + '/' + mutations.length);
console.log('check-agent-discovery-roots: PASS (' + caught + ' mutations caught)');
