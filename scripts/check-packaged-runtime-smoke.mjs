import assertStrict from 'node:assert/strict';
import fs from 'node:fs';
import {
  devArtifactMatchesCandidate,
} from './lib/dev-artifact-freshness.mjs';

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const pkg = read('package.json');
const smokePath = 'scripts/smoke-packaged-runtime.mjs';
const stressPath = 'scripts/check-packaged-runtime-stress.mjs';
const packagePath = 'scripts/package.mjs';
const pointerPath = 'scripts/dev-package-artifact.mjs';

assert(fs.existsSync(smokePath), 'packaged runtime smoke harness must exist');
assert(fs.existsSync(stressPath), 'packaged runtime stress harness must exist');

if (fs.existsSync(stressPath)) {
  const stress = read(stressPath);
  assert(/ensureCurrentDevArtifact/.test(stress)
    && /git[^\n]*rev-parse[^\n]*HEAD/.test(stress)
    && /captureDevArtifactSourceBinding/.test(stress)
    && /devArtifactMatchesCandidate/.test(stress)
    && /internal:package-dev/.test(stress),
  'packaged runtime stress must rebuild a Dev pointer that does not match the current commit and reviewed source binding');
  assert(/refreshed Dev artifact is still stale/.test(stress),
    'packaged runtime stress must re-assess the source binding after a rebuild');
  assert(/initialDiskGrowthBytes/.test(stress) && /steadyDiskGrowthBytes/.test(stress)
    && /final\.diskBytes\s*-\s*firstCycle\.diskBytes/.test(stress),
  'packaged runtime stress must separate one-time provider assets from bounded steady-state disk growth');
}

assert(/captureDevArtifactSourceBinding/.test(read(packagePath))
  && /sourceBinding:\s*devSourceBinding/.test(read(packagePath)),
'Dev packaging must bind the pointer to the source and reviewed index it packaged');
assert(/metadata\.sourceBinding/.test(read(pointerPath)), 'Dev pointer must persist its package source binding');
assert(read('scripts/lib/publish-inputs.mjs').includes("'scripts/lib/dev-artifact-freshness.mjs'"),
  'the source-binding helper itself must be part of the Dev package build-input digest');

{
  const commit = 'a'.repeat(40);
  const exact = {
    schemaVersion: 1,
    sourceTree: 'b'.repeat(64),
    reviewedIndexTree: 'c'.repeat(64),
    environmentDigest: '1'.repeat(64),
    runtimeDirtyDigest: 'd'.repeat(64),
    sourcePathCount: 20,
  };
  assertStrict.equal(devArtifactMatchesCandidate({ sourceCommit: commit, sourceBinding: exact }, exact), true,
    'an exact Dev source binding must be reusable');
  assertStrict.equal(devArtifactMatchesCandidate({
    sourceCommit: commit,
    sourceBinding: { ...exact, reviewedIndexTree: 'e'.repeat(64) },
  }, exact), false, 'same-HEAD staged runtime inputs must make the older Dev artifact stale');
  assertStrict.equal(devArtifactMatchesCandidate({
    sourceCommit: commit,
    sourceBinding: { ...exact, sourceTree: 'f'.repeat(64) },
  }, exact), false, 'same-index worktree runtime inputs must make the older Dev artifact stale');
  assertStrict.equal(devArtifactMatchesCandidate({
    sourceCommit: commit,
    sourceBinding: { ...exact, environmentDigest: '2'.repeat(64) },
  }, exact), false, 'same-source Vite environment changes must make the older Dev artifact stale');
  assertStrict.equal(devArtifactMatchesCandidate({ sourceCommit: commit }, exact), false,
    'a legacy commit-only Dev pointer must fail closed and rebuild once');
}

const freshnessSource = read('scripts/lib/dev-artifact-freshness.mjs');
assert(/viteEnvironmentPaths/.test(freshnessSource) && /startsWith\('VITE_'\)/.test(freshnessSource),
  'Dev source binding must include ignored Vite env files and VITE build variables');

if (fs.existsSync(smokePath)) {
  const smoke = read(smokePath);

  assert(/channelConfig/.test(smoke) && /executablePath/.test(smoke), 'smoke must resolve channel-specific package exe paths');
  assert(/--remote-debugging-port=/.test(smoke), 'smoke must launch Electron with a CDP debugging port');
  assert(/APEX_USER_DATA_DIR/.test(smoke), 'smoke must isolate the Electron userData path before the single-instance lock');
  assert(/\/json\/list/.test(smoke), 'smoke must discover Electron pages through CDP');
  assert(/new WebSocket/.test(smoke), 'smoke must drive the packaged app through CDP WebSocket');
  assert(/Runtime\.evaluate/.test(smoke), 'smoke must evaluate runtime probes inside the renderer');
  assert(/window\.api\.app\.channelInfo/.test(smoke), 'smoke must verify app channel/build info');
  assert(/sourceCommit/.test(smoke), 'smoke must verify the packaged source commit');
  assert(/window\.api\.openai\.status/.test(smoke), 'smoke must verify OpenAI/Codex auth status');
  assert(/window\.api\.auth\.status/.test(smoke), 'smoke must verify Claude subscription or API-key readiness');
  assert(/claudeSubscriptionReady/.test(smoke) && /user:sessions:claude_code/.test(smoke),
    'smoke must accept only an explicitly subscription-scoped Claude OAuth identity');
  assert(/hasSavedAccount/.test(smoke) && /inferenceVerified/.test(smoke) && /needsReauth/.test(smoke),
    'smoke must report saved Codex identity, verified inference, and reauth separately');
  assert(/Claude inference needs subscription sign-in or a Console API key/.test(smoke),
    'smoke must give both supported Claude credential remedies');
  assert(/window\.api\.agentTools\.list/.test(smoke), 'smoke must verify the live tool catalog');
  assert(/browser_observe/.test(smoke), 'smoke must assert browser_observe is shipped in the tool catalog');
  assert(/request_replay/.test(smoke), 'smoke must assert request_replay is shipped in the tool catalog');
  assert(/file_dialog_respond/.test(smoke), 'smoke must assert file_dialog_respond is shipped in the tool catalog');
  assert(/browser_set_headless/.test(smoke), 'smoke must assert browser_set_headless is shipped in the tool catalog');
  assert(/computer_use/.test(smoke), 'smoke must assert computer_use is shipped in the tool catalog');
  assert(/run_routine/.test(smoke), 'smoke must assert autonomous routine tools are shipped');
  assert(/routine_trigger/.test(smoke), 'smoke must assert routine_trigger is shipped in the tool catalog');
  assert(/deep-chat/.test(smoke), 'smoke must support optional deep provider chat checks');
  assert(/CAB_CLAUDE_SMOKE_OK/.test(smoke), 'deep smoke must include a real Claude chat marker');
  assert(/CAB_CODEX_SMOKE_ONE/.test(smoke) && /CAB_CODEX_SMOKE_TWO/.test(smoke), 'deep smoke must verify Codex two-turn continuity');
  assert(/get_runtime/.test(smoke), 'deep smoke must verify a real provider tool call');
  assert(/runToolChatWithRetry/.test(smoke), 'deep smoke must retry strict tool prompts before failing provider tool calls');
  assert(/toolAttempts/.test(smoke), 'deep smoke must report provider tool-call attempts');
  assert(/cancel-after-ms/.test(smoke), 'deep smoke must verify cancellation plumbing');
  assert(/claudeRateLimits/.test(smoke), 'deep smoke must capture Claude usage/rate-limit state');
  assert(/rateLimited/.test(smoke), 'deep smoke must report Claude rate-limit skips explicitly');
  assert(/require-claude-generation/.test(smoke), 'deep smoke must allow forcing Claude generation even when rate-limited');
  assert(/Browser\.close/.test(smoke), 'smoke must try graceful packaged-app shutdown');
  assert(/fallbackKill/.test(smoke), 'smoke must include cleanup fallback if graceful shutdown fails');
  assert(/process\.exit\(1\)/.test(smoke), 'smoke must exit nonzero on failed runtime assertions');
}

assert(/"smoke:packaged":\s*"node scripts\/smoke-packaged-runtime\.mjs --channel=dev --boot-only"/.test(pkg), 'smoke:packaged must boot the isolated dev channel without requiring provider credentials');
assert(/"smoke:providers":\s*"node scripts\/smoke-packaged-runtime\.mjs --channel=dev --deep-chat/.test(pkg), 'smoke:providers must explicitly target the dev channel');
assert(/"check:packaged-smoke":\s*"node scripts\/check-packaged-runtime-smoke\.mjs"/.test(pkg), 'package.json must expose check:packaged-smoke');
assert(/"verify:dev-crash-restart-continuity":\s*"node scripts\/check-dev-crash-restart-continuity\.mjs"/.test(pkg), 'packaged continuity must be an explicit post-package verify command');
assert(!/"check:dev-crash-restart-continuity"\s*:/.test(pkg), 'packaged continuity must not run inside the source-only aggregate check');

if (!process.exitCode) {
  console.log('packaged runtime smoke contract OK');
}
