import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appPath = path.join(root, 'src', 'App.tsx');
const workspaceHelperPath = path.join(root, 'src', 'lib', 'sessionWorkspaceGroups.ts');
const appSource = fs.readFileSync(appPath, 'utf8').replace(/\r\n/g, '\n');
const workspaceHelperSource = fs.readFileSync(workspaceHelperPath, 'utf8').replace(/\r\n/g, '\n');
const helperName = 'resolveSessionWorkspaceForRelay';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function extractBalancedFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert(start >= 0, `missing real ${name} helper`);
  const bodyStart = source.indexOf('{', start);
  assert(bodyStart >= 0, `missing ${name} body`);
  let depth = 0;
  for (let index = bodyStart; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}' && --depth === 0) return source.slice(start, index + 1);
  }
  throw new Error(`unbalanced ${name} helper`);
}

async function loadRealHelper(source, workspaceSource) {
  const sharedHelperSource = extractBalancedFunction(workspaceSource, 'resolveSessionWorkspace');
  const relayHelperSource = extractBalancedFunction(source, helperName);
  const compiled = await transform(`${sharedHelperSource}\n${relayHelperSource}\nexport { ${helperName} };`, {
    loader: 'ts',
    format: 'esm',
    target: 'es2022',
  });
  const url = `data:text/javascript;base64,${Buffer.from(compiled.code).toString('base64')}`;
  return (await import(url))[helperName];
}

async function validate(source, workspaceSource) {
  const sessionsStart = source.indexOf("} else if (kind === 'sessions') {");
  const historyStart = source.indexOf("} else if (kind === 'history') {", sessionsStart);
  assert(sessionsStart >= 0 && historyStart > sessionsStart, 'missing sessions responder branch');
  const responder = source.slice(sessionsStart, historyStart);
  assert(!/workspaceDir:\s*s\.workspaceDir\b/.test(responder), 'sessions responder ships bare workspaceDir: s.workspaceDir');
  assert(responder.includes(`workspaceDir: ${helperName}(s)`), `sessions responder does not use ${helperName}`);

  const resolveWorkspace = await loadRealHelper(source, workspaceSource);
  const cases = [
    [{ workspaceDir: '', cwd: 'C:/x/tradingterm', originCwd: 'C:/x/tradingterm' }, 'C:/x/tradingterm'],
    [{ workspaceDir: '', cwd: '', originCwd: 'C:/x/y' }, 'C:/x/y'],
    [{ workspaceDir: 'C:/a', cwd: 'C:/b' }, 'C:/a'],
    [{ workspaceDir: '', cwd: '', originCwd: '' }, ''],
    [{ workspaceDir: '   ', cwd: 'C:/x' }, 'C:/x'],
  ];
  for (const [session, expected] of cases) {
    const actual = resolveWorkspace(session);
    assert(actual === expected, `workspace case ${JSON.stringify(session)} returned ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
  }
}

try {
  await validate(appSource, workspaceHelperSource);

  const mutations = [
    {
      name: 'fallback removed',
      from: '[session.workspaceDir, session.cwd, session.originCwd]',
      to: '[session.workspaceDir]',
    },
    {
      name: 'explicit clear resurrected',
      from: "return raw ? raw.trim() : '';",
      to: "return raw ? raw.trim() : 'C:/mutated-clear';",
    },
  ];
  let bitten = 0;
  for (const mutation of mutations) {
    assert(workspaceHelperSource.includes(mutation.from), `mutation anchor missing: ${mutation.name}`);
    const mutant = workspaceHelperSource.replace(mutation.from, mutation.to);
    let rejected = false;
    try {
      await validate(appSource, mutant);
    } catch {
      rejected = true;
    }
    assert(rejected, `mutation survived: ${mutation.name}`);
    bitten += 1;
  }

  console.log(`check-mobile-workspace-resolution: PASS (5 cases; ${bitten}/${mutations.length} mutation teeth)`);
} catch (error) {
  console.error(`check-mobile-workspace-resolution: FAIL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
