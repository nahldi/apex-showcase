import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';

import { fileURLToPath } from 'node:url';
import { channelConfig } from './channel-config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const APP_SLUG = 'apex';
const APP_ID = 'com.local.claudeapex';
const APP_DESCRIPTION = 'Apex desktop AI workstation';
                                                                                  
                                                                               
                                                                     
const DEFAULT_IMAGE = 'debian:bookworm-20260713-slim@sha256:7b140f374b289a7c2befc338f42ebe6441b7ea838a042bbd5acbfca6ec875818';
const IMAGE_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/;
const APPIMAGETOOL_INPUTS = Object.freeze({
  x86_64: {
    url: 'https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage',
    sha256: 'a6d71e2b6cd66f8e8d16c37ad164658985e0cf5fcaa950c90a482890cb9d13e0',
  },
  aarch64: {
    url: 'https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-aarch64.AppImage',
    sha256: '1b00524ba8c6b678dc15ef88a5c25ec24def36cdfc7e3abb32ddcd068e8007fe',
  },
  armhf: {
    url: 'https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-armhf.AppImage',
    sha256: '32aeca26db15a7d029b76adb8d5836f98acbf4a37b2a3101758b094f721e4b67',
  },
});

function parseArgs(argv) {
  const values = new Map();
  const flags = new Set();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      values.set(arg.slice(2, eq), arg.slice(eq + 1));
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      values.set(key, next);
      i += 1;
    } else {
      flags.add(key);
    }
  }
  return { values, flags };
}

const cli = parseArgs(process.argv.slice(2));
function option(name, envName, fallback) {
  return cli.values.get(name) || process.env[envName] || fallback;
}

const channel = channelConfig(option('channel', 'CAB_PACKAGE_CHANNEL', 'dev'));
const arch = option('arch', 'CAB_LINUX_ARCH', 'x64');
const debArch = arch === 'arm64' ? 'arm64' : arch === 'armv7l' ? 'armhf' : 'amd64';
const appImageArch = arch === 'arm64' ? 'aarch64' : arch === 'armv7l' ? 'armhf' : 'x86_64';
const version = option('app-version', 'CAB_PACKAGE_APP_VERSION', pkg.version || '0.1.0');
const outRoot = path.resolve(root, option('out', 'CAB_LINUX_OUT', path.join('release', 'linux', channel.channel)));
const rawOut = path.join(outRoot, 'raw');
const rawDir = path.join(rawOut, `${channel.packageName}-linux-${arch}`);
const rawReleaseManifestPath = path.join(outRoot, `latest-linux-${channel.channel}.json`);
const rawChannelManifestPath = path.join(rawDir, 'resources', 'channel.json');
const appDir = path.join(outRoot, 'AppDir');
const debRoot = path.join(outRoot, 'deb-root');
const distRoot = path.join(outRoot, 'dist');
const debPath = path.join(distRoot, `${APP_SLUG}_${version}_${debArch}.deb`);
const tarPath = path.join(distRoot, `${APP_SLUG}-${version}-linux-${arch}.tar.gz`);
const appImagePath = path.join(distRoot, `Apex-${version}-${arch}.AppImage`);
const appImageMode = option('appimage', 'CAB_LINUX_APPIMAGE', 'auto');                               
const dockerImage = option('docker-image', 'CAB_LINUX_DOCKER_IMAGE', DEFAULT_IMAGE);
if (dockerImage.length > 256 || !IMAGE_REF_RE.test(dockerImage)) {
  throw new Error(`invalid Docker image reference: ${JSON.stringify(dockerImage)}`);
}
if (!/@sha256:[0-9a-f]{64}$/i.test(dockerImage)) {
  throw new Error('Linux packaging requires a Docker image pinned by an exact sha256 digest');
}
const dryRun = cli.flags.has('dry-run') || process.env.CAB_LINUX_DRY_RUN === '1';
const skipRaw = cli.flags.has('skip-raw') || process.env.CAB_LINUX_SKIP_RAW === '1';

function rmrf(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

function mkdirp(target) {
  fs.mkdirSync(target, { recursive: true });
}

function run(command, args, opts = {}) {
  const res = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell: false,
    ...opts,
  });
  if (res.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed with exit ${res.status}`);
  }
}

function readJson(file, label) {
  if (!fs.existsSync(file)) {
    throw new Error(`${label} not found: ${file}. Rebuild without --skip-raw.`);
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${file}. ${error instanceof Error ? error.message : String(error)}`);
  }
}

function currentSourceCommit() {
  const result = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
  });
  const commit = result.status === 0 ? String(result.stdout || '').trim() : '';
  if (!/^[0-9a-f]{40,64}$/i.test(commit)) {
    throw new Error('cannot verify the source commit for the raw Linux package');
  }
  return commit;
}

function rawDirectoryDigest(dir) {
  const hash = crypto.createHash('sha256');
  const base = fs.realpathSync(dir);
  let bytes = 0;
  let files = 0;

  function visit(current) {
    const entries = fs.readdirSync(current, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) {
        visit(file);
      } else if (entry.isFile()) {
        const rel = path.relative(base, file).replace(/\\/g, '/');
        hash.update(rel);
        hash.update('\0');
        const fd = fs.openSync(file, 'r');
        const chunk = Buffer.allocUnsafe(1024 * 1024);
        try {
          let read = 0;
          while ((read = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) {
            hash.update(chunk.subarray(0, read));
            bytes += read;
          }
        } finally {
          fs.closeSync(fd);
        }
        hash.update('\0');
        files += 1;
      }
    }
  }

  visit(base);
  return { sha256: hash.digest('hex'), bytes, files };
}

function requireMetadata(label, actual, expected) {
  if (actual !== expected) {
    throw new Error(`${label} mismatch: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}. Rebuild without --skip-raw.`);
  }
}

function validateRawPackageMetadata() {
  const embedded = readJson(rawChannelManifestPath, 'raw channel manifest');
  const release = readJson(rawReleaseManifestPath, 'raw release manifest');
  const sourceCommit = currentSourceCommit();

  requireMetadata('raw channel', embedded.channel, channel.channel);
  requireMetadata('raw package name', embedded.packageName, channel.packageName);
  requireMetadata('raw version', embedded.version, version);
  requireMetadata('raw source commit', embedded.sourceCommit, sourceCommit);
  requireMetadata('release channel', release.channel, channel.channel);
  requireMetadata('release version', release.version, version);
  requireMetadata('release build id', release.buildId, embedded.buildId);
  requireMetadata('release source commit', release.sourceCommit, sourceCommit);
  requireMetadata('release artifact kind', release.artifactKind, 'directory');

  if (typeof release.artifactPath !== 'string' || !release.artifactPath) {
    throw new Error('raw release artifact path is missing. Rebuild without --skip-raw.');
  }
  const recordedRawDir = fs.realpathSync(path.resolve(root, release.artifactPath));
  requireMetadata('release artifact path', recordedRawDir, fs.realpathSync(rawDir));

  const digest = rawDirectoryDigest(rawDir);
  requireMetadata('raw artifact sha256', digest.sha256, release.artifactSha256);
  requireMetadata('raw artifact size', digest.bytes, release.artifactSize);
  requireMetadata('raw artifact file count', digest.files, release.artifactFileCount);
}

function isExecutableRel(rel) {
  const base = path.basename(rel);
  return base === channel.packageName || base === 'AppRun' || rel.replace(/\\/g, '/') === 'usr/bin/apex';
}

function modeFor(rel, stat) {
  const normalized = rel.replace(/\\/g, '/');
  if (normalized.endsWith('/chrome-sandbox')) return 0o4755;
  if (isExecutableRel(normalized)) return 0o755;
  if (stat?.isDirectory?.()) return 0o755;
  return 0o644;
}

function copyDir(src, dest, base = src) {
  mkdirp(dest);
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    const rel = path.relative(base, from);
    if (entry.isDirectory()) {
      mkdirp(to);
      fs.chmodSync(to, 0o755);
      copyDir(from, to, base);
    } else if (entry.isFile()) {
      fs.copyFileSync(from, to);
      fs.chmodSync(to, modeFor(rel, fs.statSync(from)));
    }
  }
}

function writeExecutable(file, content) {
  mkdirp(path.dirname(file));
  fs.writeFileSync(file, content.replace(/\r\n/g, '\n'), 'utf8');
  fs.chmodSync(file, 0o755);
}

function writeText(file, content, mode = 0o644) {
  mkdirp(path.dirname(file));
  fs.writeFileSync(file, content.replace(/\r\n/g, '\n'), 'utf8');
  fs.chmodSync(file, mode);
}

function desktopEntry(execValue) {
  return `[Desktop Entry]
Type=Application
Name=Apex
Comment=${APP_DESCRIPTION}
Exec=${execValue} %U
Icon=${APP_SLUG}
Terminal=false
Categories=Development;Utility;
StartupWMClass=Apex
X-AppImage-Name=Apex
`;
}

function installIcon(targetDir) {
  const icon = path.join(root, 'build', 'icon.png');
  if (!fs.existsSync(icon)) throw new Error(`missing icon: ${icon}`);
  mkdirp(targetDir);
  fs.copyFileSync(icon, path.join(targetDir, `${APP_SLUG}.png`));
}

function writeAppDir() {
  rmrf(appDir);
  copyDir(rawDir, path.join(appDir, 'opt', APP_SLUG));
  writeExecutable(path.join(appDir, 'AppRun'), `#!/bin/sh
HERE="$(dirname "$(readlink -f "$0")")"
exec "$HERE/opt/${APP_SLUG}/${channel.packageName}" "$@"
`);
  writeText(path.join(appDir, `${APP_SLUG}.desktop`), desktopEntry('AppRun'));
  fs.copyFileSync(path.join(root, 'build', 'icon.png'), path.join(appDir, `${APP_SLUG}.png`));
  writeText(path.join(appDir, 'usr', 'share', 'applications', `${APP_SLUG}.desktop`), desktopEntry('AppRun'));
  installIcon(path.join(appDir, 'usr', 'share', 'icons', 'hicolor', '256x256', 'apps'));
  return appDir;
}

function writeDebRoot() {
  rmrf(debRoot);
  copyDir(rawDir, path.join(debRoot, 'opt', APP_SLUG));
  writeExecutable(path.join(debRoot, 'usr', 'bin', APP_SLUG), `#!/bin/sh
exec "/opt/${APP_SLUG}/${channel.packageName}" "$@"
`);
  writeText(path.join(debRoot, 'usr', 'share', 'applications', `${APP_SLUG}.desktop`), desktopEntry(APP_SLUG));
  installIcon(path.join(debRoot, 'usr', 'share', 'icons', 'hicolor', '256x256', 'apps'));
  return debRoot;
}

function walkEntries(dir) {
  const entries = [];
  function visit(abs) {
    const stat = fs.statSync(abs);
    const rel = path.relative(dir, abs).replace(/\\/g, '/');
    if (!rel) return;
    if (stat.isDirectory()) {
      entries.push({ name: `${rel}/`, type: 'dir', size: 0, abs, mode: stat.mode & 0o777 });
      for (const child of fs.readdirSync(abs).sort()) visit(path.join(abs, child));
    } else if (stat.isFile()) {
      entries.push({ name: rel, type: 'file', size: stat.size, abs, mode: stat.mode & 0o777 });
    }
  }
  for (const child of fs.readdirSync(dir).sort()) visit(path.join(dir, child));
  return entries;
}

function hashFile(file, algorithm) {
  const hash = crypto.createHash(algorithm);
  const fd = fs.openSync(file, 'r');
  const chunk = Buffer.allocUnsafe(1024 * 1024);
  try {
    let read = 0;
    while ((read = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) {
      hash.update(chunk.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function md5sums(dir) {
  const lines = [];
  for (const entry of walkEntries(dir)) {
    if (entry.type === 'file') lines.push(`${hashFile(entry.abs, 'md5')}  ${entry.name}`);
  }
  return `${lines.join('\n')}\n`;
}

function directorySizeKiB(dir) {
  let bytes = 0;
  for (const entry of walkEntries(dir)) {
    if (entry.type === 'file') bytes += entry.size;
  }
  return Math.max(1, Math.ceil(bytes / 1024));
}


function writeTarOctal(header, offset, length, value) {
  const encoded = Math.max(0, Number(value) || 0).toString(8);
  if (encoded.length > length - 1) throw new Error(`tar numeric field overflow: ${value}`);
  header.write(encoded.padStart(length - 1, '0') + '\0', offset, length, 'ascii');
}

function splitTarPath(rawName) {
  const normalized = String(rawName).replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/$/, '');
  if (!normalized || normalized.includes('\0') || normalized.startsWith('/')) {
    throw new Error(`invalid tar path: ${rawName}`);
  }
  if (Buffer.byteLength(normalized) <= 100) return { name: normalized, prefix: '' };
  for (let index = normalized.lastIndexOf('/'); index > 0; index = normalized.lastIndexOf('/', index - 1)) {
    const prefix = normalized.slice(0, index);
    const name = normalized.slice(index + 1);
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(name) <= 100) return { name, prefix };
  }
  throw new Error(`tar path exceeds ustar limits: ${rawName}`);
}

function tarHeader(entry) {
  const header = Buffer.alloc(512);
  const split = splitTarPath(entry.name);
  header.write(split.name, 0, 100, 'utf8');
  writeTarOctal(header, 100, 8, entry.mode || (entry.type === 'dir' ? 0o755 : 0o644));
  writeTarOctal(header, 108, 8, 0);
  writeTarOctal(header, 116, 8, 0);
  writeTarOctal(header, 124, 12, entry.type === 'file' ? entry.size : 0);
  writeTarOctal(header, 136, 12, 0);
  header.fill(0x20, 148, 156);
  header.write(entry.type === 'dir' ? '5' : '0', 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  header.write('root', 265, 32, 'ascii');
  header.write('root', 297, 32, 'ascii');
  if (split.prefix) header.write(split.prefix, 345, 155, 'utf8');
  let checksum = 0;
  for (const byte of header) checksum += byte;
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return header;
}

async function* tarChunks(dir, prefix = '') {
  const cleanPrefix = String(prefix || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const entries = walkEntries(dir).map((entry) => ({
    ...entry,
    name: cleanPrefix ? `${cleanPrefix}/${entry.name}` : entry.name,
  }));
  if (cleanPrefix) entries.unshift({ name: `${cleanPrefix}/`, type: 'dir', size: 0, abs: dir, mode: 0o755 });
  for (const entry of entries) {
    yield tarHeader(entry);
    if (entry.type !== 'file') continue;
    for await (const chunk of fs.createReadStream(entry.abs)) yield chunk;
    const padding = (512 - (entry.size % 512)) % 512;
    if (padding) yield Buffer.alloc(padding);
  }
  yield Buffer.alloc(1024);
}

async function writeTarGzip(dir, outputPath, prefix = '') {
  mkdirp(path.dirname(outputPath));
  await pipeline(
    Readable.from(tarChunks(dir, prefix)),
    zlib.createGzip({ level: 9, mtime: 0 }),
    fs.createWriteStream(outputPath, { flags: 'wx' }),
  );
  return outputPath;
}
function arHeader(name, size, mode = 0o644) {
  const id = `${name}/`.padEnd(16, ' ');
  const timestamp = '0'.padEnd(12, ' ');
  const owner = '0'.padEnd(6, ' ');
  const group = '0'.padEnd(6, ' ');
  const modeText = mode.toString(8).padEnd(8, ' ');
  const sizeText = `${size}`.padEnd(10, ' ');
  return Buffer.from(`${id}${timestamp}${owner}${group}${modeText}${sizeText}\x60\n`, 'ascii');
}

function appendArBuffer(fd, name, data, mode) {
  fs.writeSync(fd, arHeader(name, data.length, mode));
  fs.writeSync(fd, data);
  if (data.length % 2) fs.writeSync(fd, Buffer.from('\n'));
}

function appendArFile(fd, name, file, mode) {
  const size = fs.statSync(file).size;
  fs.writeSync(fd, arHeader(name, size, mode));
  const source = fs.openSync(file, 'r');
  const chunk = Buffer.allocUnsafe(1024 * 1024);
  try {
    let read = 0;
    while ((read = fs.readSync(source, chunk, 0, chunk.length, null)) > 0) {
      fs.writeSync(fd, chunk, 0, read);
    }
  } finally {
    fs.closeSync(source);
  }
  if (size % 2) fs.writeSync(fd, Buffer.from('\n'));
}

function createDebianPackage() {
  writeDebRoot();
  mkdirp(distRoot);
  const archiveStage = path.join(outRoot, `.deb-archive-${process.pid}`);
  const controlRoot = path.join(archiveStage, 'control');
  const controlTarPath = path.join(archiveStage, 'control.tar.gz');
  const dataTarPath = path.join(archiveStage, 'data.tar.gz');
  rmrf(archiveStage);
  mkdirp(controlRoot);
  const control = `Package: ${APP_SLUG}
Version: ${version}
Section: devel
Priority: optional
Architecture: ${debArch}
Maintainer: Local User <local@example.invalid>
Installed-Size: ${directorySizeKiB(debRoot)}
Depends: libgtk-3-0, libnss3, libxss1, libasound2 | libasound2t64, libx11-xcb1, libxcb-dri3-0, libdrm2, libgbm1
Homepage: https://local.invalid/apex
Description: ${APP_DESCRIPTION}
 Apex is the packaged desktop build of this local AI workstation.
`;
  try {
    writeText(path.join(controlRoot, 'control'), control);
    writeText(path.join(controlRoot, 'md5sums'), md5sums(debRoot));
                                                                                           
    run('tar', ['--format=ustar', '-czf', controlTarPath, '-C', controlRoot, '.']);
    run('tar', ['--format=ustar', '-czf', dataTarPath, '-C', debRoot, '.']);
    const fd = fs.openSync(debPath, 'w');
    try {
      fs.writeSync(fd, Buffer.from('!<arch>\n', 'ascii'));
      appendArBuffer(fd, 'debian-binary', Buffer.from('2.0\n', 'ascii'), 0o644);
      appendArFile(fd, 'control.tar.gz', controlTarPath, 0o644);
      appendArFile(fd, 'data.tar.gz', dataTarPath, 0o644);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    return debPath;
  } finally {
    rmrf(archiveStage);
  }
}

function createTarball() {
  mkdirp(distRoot);
                                                                                
  run('tar', ['--format=ustar', '-czf', tarPath, '-C', path.dirname(rawDir), path.basename(rawDir)]);
  return tarPath;
}

function findOnPath(names) {
  const dirs = String(process.env.PATH || '').split(path.delimiter);
  const suffixes = process.platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : [''];
  for (const dir of dirs) {
    for (const name of names) {
      for (const suffix of suffixes) {
        const candidate = path.join(dir, `${name}${suffix}`);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

function dockerCliAvailable() {
  return spawnSync('docker', ['--version'], { stdio: 'ignore' }).status === 0;
}

function dockerDaemonAvailable() {
  return spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
}

function createAppImageWithTool(tool) {
  if (process.platform !== 'linux') {
    throw new Error('local appimagetool can only run on Linux; use --appimage=docker on Windows');
  }
  const expected = option('appimagetool-sha256', 'APPIMAGETOOL_SHA256', APPIMAGETOOL_INPUTS[appImageArch].sha256);
  const actual = hashFile(tool, 'sha256');
  if (actual !== expected) {
    throw new Error(`appimagetool sha256 mismatch: expected ${expected}, got ${actual}`);
  }
  run(tool, [appDir, appImagePath], {
    env: { ...process.env, ARCH: appImageArch },
  });
  return appImagePath;
}

function createAppImageWithDocker() {
  if (!dockerCliAvailable()) throw new Error('docker CLI is not available');
  if (!dockerDaemonAvailable()) throw new Error('docker daemon is not running');
  mkdirp(distRoot);
  const appDirName = path.basename(appDir);
  const appImageName = path.relative(outRoot, appImagePath).replace(/\\/g, '/');
  const work = path.resolve(outRoot);
  const appImageInput = APPIMAGETOOL_INPUTS[appImageArch];
  const shellScript = [
    'set -e',
    'apt-get update',
    'apt-get install -y --no-install-recommends ca-certificates wget file desktop-file-utils',
    `wget -q -O /tmp/appimagetool ${appImageInput.url}`,
    `printf '%s  %s\\n' '${appImageInput.sha256}' /tmp/appimagetool | sha256sum -c -`,
    'chmod +x /tmp/appimagetool',
    `ARCH=${appImageArch} /tmp/appimagetool --appimage-extract-and-run /work/${appDirName} /work/${appImageName}`,
  ].join(' && ');
                                                                    
  run('docker', ['run', '--rm', '-v', `${work}:/work`, '--', dockerImage, 'bash', '-lc', shellScript]);
  return appImagePath;
}

function createAppImage() {
  writeAppDir();
  if (appImageMode === 'skip') return { ok: false, skipped: true, reason: 'skipped by --appimage=skip' };
  const configuredTool = option('appimagetool', 'APPIMAGETOOL', '');
  const tool = configuredTool || findOnPath(['appimagetool', 'appimagetool-x86_64.AppImage']);
  if ((appImageMode === 'tool' || appImageMode === 'auto') && tool && process.platform === 'linux') {
    return { ok: true, path: createAppImageWithTool(tool), mode: 'tool' };
  }
  if (appImageMode === 'tool') {
    throw new Error('appimagetool requested but no runnable Linux appimagetool was found');
  }
  if (appImageMode === 'docker') {
    return { ok: true, path: createAppImageWithDocker(), mode: 'docker' };
  }
  if (appImageMode === 'auto' && dockerCliAvailable() && dockerDaemonAvailable()) {
    return { ok: true, path: createAppImageWithDocker(), mode: 'docker' };
  }
  return { ok: false, skipped: true, reason: 'no Linux appimagetool or docker runtime available' };
}

function printPlan() {
  console.log('Linux package plan');
  console.log('  channel: ' + channel.channel);
  console.log('  app: ' + channel.packageName);
  console.log('  version: ' + version);
  console.log('  arch: ' + arch + ' (deb ' + debArch + ', AppImage ' + appImageArch + ')');
  console.log('  raw out: ' + rawOut);
  console.log('  raw dir: ' + rawDir);
  console.log('  AppDir: ' + appDir);
  console.log('  .deb: ' + debPath);
  console.log('  tar.gz: ' + tarPath);
  console.log('  AppImage: ' + appImagePath);
  console.log('  AppImage mode: ' + appImageMode);
  console.log('  Docker image: ' + dockerImage);
  console.log('  /usr/bin/apex launcher: yes');
  console.log('  apex.desktop: yes');
}

if (dryRun) {
  printPlan();
  process.exit(0);
}

if (!skipRaw) {
  run(process.execPath, [
    path.join('scripts', 'package.mjs'),
    `--channel=${channel.channel}`,
    '--platform=linux',
    `--arch=${arch}`,
    `--out=${rawOut}`,
    `--release-manifest=${rawReleaseManifestPath}`,
    `--app-version=${version}`,
  ]);
}

if (!fs.existsSync(rawDir)) {
  throw new Error(`raw Linux package not found: ${rawDir}`);
}
validateRawPackageMetadata();

const deb = createDebianPackage();
const tarball = createTarball();
const appImage = createAppImage();

const manifest = {
  channel: channel.channel,
  app: channel.packageName,
  version,
  arch,
  rawDir,
  appDir,
  deb,
  tarball,
  appImage,
  generatedAt: new Date().toISOString(),
};
mkdirp(distRoot);
fs.writeFileSync(path.join(distRoot, 'linux-artifacts.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

console.log('Linux artifacts:');
console.log('  raw: ' + rawDir);
console.log('  deb: ' + deb);
console.log('  tar.gz: ' + tarball);
console.log('  AppDir: ' + appDir);
console.log('  AppImage: ' + (appImage.ok ? appImage.path : `${appImage.reason} (${appImage.skipped ? 'skipped' : 'not created'})`));
