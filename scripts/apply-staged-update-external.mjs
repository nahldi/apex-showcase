import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  defaultExternalBootstrapRoot,
  launchExternalUpdateBootstrap,
  prepareExternalFirstHop,
  pruneExternalBootstrapVersions,
} from './lib/external-update-bootstrap.mjs';

if (process.platform !== 'win32') throw new Error('external staged apply is Windows-only');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

function takeOption(name) {
  const equals = args.findIndex((item) => item.startsWith(`${name}=`));
  if (equals >= 0) return args.splice(equals, 1)[0].slice(name.length + 1);
  const index = args.indexOf(name);
  if (index < 0) return '';
  const value = args[index + 1];
  args.splice(index, value && !value.startsWith('--') ? 2 : 1);
  return value && !value.startsWith('--') ? value : '';
}

function takeFlag(name) {
  const index = args.indexOf(name);
  if (index < 0) return false;
  args.splice(index, 1);
  return true;
}

const prepareOnly = takeFlag('--prepare-only');
const expectedCurrentSourceCommit = takeOption('--expect-current-source');
const manifestPath = path.resolve(takeOption('--manifest') || path.join(root, 'release', 'prod', 'latest-prod.json'));
const installDir = path.resolve(takeOption('--install-dir') || path.join(root, 'release', 'prod', 'Apex-win32-x64'));
const updatesDir = path.resolve(takeOption('--updates-dir') || path.join(process.env.APPDATA || '', 'Apex', 'updates'));
const launcherRoot = path.resolve(takeOption('--launcher-root') || defaultExternalBootstrapRoot('prod'));
const desktopDir = path.resolve(takeOption('--desktop-dir') || path.join(os.homedir(), 'Desktop'));
const startMenuDir = path.resolve(takeOption('--start-menu-dir') || path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
if (args.length) throw new Error(`unknown arguments: ${args.join(' ')}`);

const manifestInfo = fs.lstatSync(manifestPath);
if (!manifestInfo.isFile() || manifestInfo.isSymbolicLink()) throw new Error('published manifest is not a plain file');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (manifest?.channel !== 'prod' || manifest?.artifactKind !== 'directory' || typeof manifest?.artifactPath !== 'string') {
  throw new Error('published manifest does not name a prod directory artifact');
}
const artifactDir = path.resolve(manifest.artifactPath);
const prepared = prepareExternalFirstHop({
  artifactDir,
  installDir,
  updatesDir,
  launcherRoot,
  executableName: 'Apex.exe',
  displayName: 'Apex',
  iconPath: path.join(root, 'build', 'icon.ico'),
  desktopDir,
  startMenuDir,
  expectedCurrentSourceCommit,
  expectedNextSourceCommit: manifest.sourceCommit,
  expectedNextBuildId: manifest.buildId,
  launchExecutable: true,
});
pruneExternalBootstrapVersions({
  launcherRoot: prepared.bootstrap.launcherRoot,
  keepPaths: [prepared.bootstrap.scriptPath, prepared.bootstrap.configPath, prepared.bootstrap.vbsPath],
  maxVersions: 2,
});

console.log(JSON.stringify({
  status: prepareOnly ? 'armed' : 'launched',
  fromBuildId: prepared.current.buildId,
  toBuildId: prepared.next.buildId,
  transactionId: prepared.transaction.transactionId,
  bootstrap: prepared.bootstrap.vbsPath,
}, null, 2));
if (!prepareOnly) launchExternalUpdateBootstrap(prepared.bootstrap);
