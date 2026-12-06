                                                                                   
                                                                                 
                                                                                   
                                                                                    
                                                                          
  
                                                                                 
                                                                  
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const START = '<!-- APEX:CURRENT-HEAD START -->';
const END = '<!-- APEX:CURRENT-HEAD END -->';
const FILES = ['CLAUDE.md', 'AGENTS.md', 'CODEX.md'];

const fail = (message) => {
  console.error('check:memory-headers-fresh FAIL: ' + message);
  process.exit(1);
};

const pkgPath = path.join(root, 'package.json');
let pkg;
try {
  pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
} catch (error) {
  fail(`cannot read package.json (${error?.message || error})`);
}
const version = String(pkg.version || '');
if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`package.json version "${version}" is not X.Y.Z`);

const manifestPath = path.join(root, 'release', 'prod', 'latest-prod.json');
let publishedSourceCommit = null;
if (fs.existsSync(manifestPath)) {
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (String(manifest?.version || '') === version) {
      const candidate = String(manifest?.sourceCommit || '').toLowerCase();
      if (!/^[0-9a-f]{40}$/.test(candidate)) {
        fail(`latest-prod.json v${version} has invalid sourceCommit "${manifest?.sourceCommit || ''}"`);
      }
      publishedSourceCommit = candidate;
    }
  } catch (error) {
    fail(`cannot read latest-prod.json (${error?.message || error})`);
  }
}

for (const name of FILES) {
  const filePath = path.join(root, name);
  if (!fs.existsSync(filePath)) fail(`${name} is missing`);
  const text = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
  const startIdx = text.indexOf(START);
  const endIdx = text.indexOf(END);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    fail(`${name} is missing the APEX:CURRENT-HEAD marker block — run: node scripts/sync-memory-headers.mjs`);
  }
  const block = text.slice(startIdx, endIdx);
  const found = block.match(/CURRENT SHIPPED HEAD = v(\d+\.\d+\.\d+) @ ([0-9a-f]{7,40})/i);
  if (!found) fail(`${name} CURRENT-HEAD block has no "CURRENT SHIPPED HEAD = vX.Y.Z @ sourceCommit" line`);
  if (found[1] !== version) {
    fail(`${name} CURRENT SHIPPED HEAD = v${found[1]} but package.json is v${version} — run: node scripts/sync-memory-headers.mjs`);
  }
  if (publishedSourceCommit && found[2].toLowerCase() !== publishedSourceCommit) {
    fail(`${name} names ${found[2]} for v${version}, but latest-prod.json names release sourceCommit ${publishedSourceCommit}`);
  }
}

                                                                   
const publishSource = fs.readFileSync(path.join(root, 'scripts', 'publish-update.mjs'), 'utf8');
if (!/syncMemoryHeaders\s*\(/.test(publishSource) || !/sync-memory-headers\.mjs/.test(publishSource)) {
  fail('publish-update.mjs no longer imports/calls syncMemoryHeaders() — the header auto-sync hook was removed');
}
                                                                              
                                                                               
const manifestWriteIndex = publishSource.indexOf('promoteReleaseTransaction(releaseRoot');
const exactPostPublishSyncIndex = publishSource.indexOf('syncMemoryHeaders(root, version, releaseCommitSha)');
if (manifestWriteIndex < 0 || exactPostPublishSyncIndex <= manifestWriteIndex) {
  fail('publish-update.mjs must pin managed headers only after the release transaction atomically promotes the live manifest');
}
if (!/postPublishHeaderPaths[\s\S]*followupPaths/.test(publishSource)) {
  fail('post-publish sourceCommit headers are no longer included in the path-limited follow-up commit');
}
                                                                       
                                                                        
                                                                               
                                                                                
                                        
if (!/postPublishHeaderPaths\s*=\s*trackedExistingPaths\(root,\s*\[?\s*(?:\.\.\.)?MEMORY_STATUS_PATHS[\s\S]{0,320}isGitPathDirty/.test(publishSource)) {
  fail('post-publish follow-up must discover every tracked dirty status path, including paths pre-synced during packaging');
}

console.log(
  `check:memory-headers-fresh OK — CLAUDE/AGENTS/CODEX name v${version}` +
  (publishedSourceCommit ? ` @ ${publishedSourceCommit}` : ' (no same-version published manifest yet)'),
);
