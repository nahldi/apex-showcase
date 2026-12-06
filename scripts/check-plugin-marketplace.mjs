import fs from 'node:fs';

const main = fs.readFileSync('electron/main.ts', 'utf8');
const types = fs.readFileSync('src/types.ts', 'utf8');
const roadmap = fs.readFileSync('ROADMAP.md', 'utf8');
const done = fs.readFileSync('ROADMAP-DONE.md', 'utf8');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(main.includes('function mergeMarketplaceItems'), 'missing marketplace merge/dedupe helper');
assert(main.includes('async function findGithubPluginManifestUrl'), 'missing GitHub manifest probe helper');
assert(main.includes('async function fetchGithubMcpServerMarketplaceItems'), 'missing GitHub MCP marketplace fetch helper');
assert(main.includes('api.github.com/search/repositories'), 'missing GitHub repository search API');
assert(main.includes('mcp-server'), 'missing MCP server search term');
assert(main.includes('raw.githubusercontent.com'), 'missing raw manifest URL probing');
assert(main.includes('fetchTextCapped(candidate'), 'manifest probes must reuse capped safe fetch');
assert(main.includes('githubItems'), 'marketplace handler must merge GitHub items');
assert(main.includes("source: 'github'"), 'GitHub marketplace items must be source-tagged');
assert(types.includes("source?: 'bundled' | 'registry' | 'github'"), 'marketplace item type missing source');
assert(types.includes('stars?: number'), 'marketplace item type missing stars');

assert(!/Plugin marketplace fetch/.test(roadmap), 'marketplace fetch item still in live roadmap');
assert(/Plugin marketplace GitHub search/.test(done), 'done ledger missing marketplace entry');

console.log('plugin marketplace contract checks passed');
