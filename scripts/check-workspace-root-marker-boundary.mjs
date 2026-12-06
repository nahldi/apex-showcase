#!/usr/bin/env node
                                                                          
                                                                            
import { build } from 'esbuild';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const start = main.indexOf('function resolveNearestWorkspaceDir(');
const next = main.indexOf('\nfunction scanWorkspaceBootstrap(', start);
if (start < 0 || next < 0) {
  console.error('check-workspace-root-marker-boundary: FAIL - resolver source missing');
  process.exit(1);
}
const resolverSource = main.slice(start, next).trim();
const scratch = mkdtempSync(path.join(tmpdir(), 'apex-workspace-root-marker-'));
try {
  const selected = path.join(scratch, 'selected');
  const nested = path.join(selected, 'nested');
  mkdirSync(nested, { recursive: true });
  const entry = path.join(scratch, 'harness.ts');
  const out = path.join(scratch, 'harness.mjs');
  writeFileSync(entry, `
    import nativeFs from 'node:fs';
    import nativeOs from 'node:os';
    import path from 'node:path';
    let selectedHome = nativeOs.homedir();
    let hideNativeDocs = false;
    const os = { homedir: () => selectedHome };
    const markerKeys = new Set<string>();
    const realpathFailureKeys = new Set<string>();
    const key = (value: string) => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
    const fs = {
      existsSync: nativeFs.existsSync,
      realpathSync(value: string) {
        if (realpathFailureKeys.has(key(value))) throw new Error('fixture realpath failure');
        return nativeFs.realpathSync(value);
      },
      statSync(value: string) {
        if (key(value) === key(path.join(os.homedir(), 'AGENTS.md'))) return { isFile: () => true, isDirectory: () => false };
        if (hideNativeDocs && ['AGENTS.md', 'CLAUDE.md'].includes(path.basename(value))) throw new Error('fixture document hidden');
        return nativeFs.statSync(value);
      },
    };
    function inspectWorkspaceApexStorage(dir: string) { return { ok: true, exists: markerKeys.has(key(dir)) }; }
    ${resolverSource}
    export function setMarkers(values: string[]) { markerKeys.clear(); for (const value of values) markerKeys.add(key(value)); }
    export function setHome(value: string) { selectedHome = path.resolve(value); }
    export function setHideNativeDocs(value: boolean) { hideNativeDocs = value; }
    export function setRealpathFailures(values: string[]) { realpathFailureKeys.clear(); for (const value of values) realpathFailureKeys.add(key(value)); }
    export { resolveNearestWorkspaceDir };
  `);
  await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
  const H = await import(`${pathToFileURL(out).href}?t=${Date.now()}`);
  const driveRoot = path.parse(nested).root;
  H.setMarkers([driveRoot, homedir()]);
  if (path.resolve(H.resolveNearestWorkspaceDir(nested)) !== path.resolve(nested)) {
    console.error('check-workspace-root-marker-boundary: FAIL - drive-root or home marker captured selected workspace');
    process.exit(1);
  }
  H.setMarkers([selected, driveRoot, homedir()]);
  if (path.resolve(H.resolveNearestWorkspaceDir(nested)) !== path.resolve(selected)) {
    console.error('check-workspace-root-marker-boundary: FAIL - closer project marker did not win');
    process.exit(1);
  }

  const fakeHome = path.join(scratch, 'fake-home');
  const fakeProject = path.join(fakeHome, 'project');
  const mount = path.join(scratch, 'mount');
  mkdirSync(fakeProject, { recursive: true });
  mkdirSync(mount, { recursive: true });
  writeFileSync(path.join(fakeHome, 'AGENTS.md'), '# global home marker\n');
  const homeLink = path.join(mount, 'home-link');
  symlinkSync(fakeHome, homeLink, process.platform === 'win32' ? 'junction' : 'dir');
  const aliasedProject = path.join(homeLink, 'project');
  H.setHome(fakeHome);
  H.setMarkers([]);
  if (path.resolve(H.resolveNearestWorkspaceDir(aliasedProject)) !== path.resolve(aliasedProject)) {
    console.error('check-workspace-root-marker-boundary: FAIL - junction alias bypassed the home boundary');
    process.exit(1);
  }
  H.setRealpathFailures([fakeHome]);
  if (path.resolve(H.resolveNearestWorkspaceDir(aliasedProject)) !== path.resolve(aliasedProject)) {
    console.error('check-workspace-root-marker-boundary: FAIL - unresolved home boundary did not retain its lexical identity');
    process.exit(1);
  }
  H.setRealpathFailures([homeLink]);
  if (path.resolve(H.resolveNearestWorkspaceDir(aliasedProject)) !== path.resolve(aliasedProject)) {
    console.error('check-workspace-root-marker-boundary: FAIL - unresolved canonical identity did not fail closed');
    process.exit(1);
  }
  H.setRealpathFailures([]);

  const driveLink = path.join(mount, 'drive-link');
  symlinkSync(driveRoot, driveLink, process.platform === 'win32' ? 'junction' : 'dir');
  const aliasedNested = path.join(driveLink, path.relative(driveRoot, nested));
  H.setHideNativeDocs(true);
  H.setMarkers([driveLink]);
  if (path.resolve(H.resolveNearestWorkspaceDir(aliasedNested)) !== path.resolve(aliasedNested)) {
    console.error('check-workspace-root-marker-boundary: FAIL - junction alias bypassed the drive-root boundary');
    process.exit(1);
  }
  H.setRealpathFailures([driveRoot]);
  if (path.resolve(H.resolveNearestWorkspaceDir(aliasedNested)) !== path.resolve(aliasedNested)) {
    console.error('check-workspace-root-marker-boundary: FAIL - unresolved drive-root boundary did not retain its lexical identity');
    process.exit(1);
  }
  console.log('check-workspace-root-marker-boundary: OK');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
