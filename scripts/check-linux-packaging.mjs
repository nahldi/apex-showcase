import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const pkg = JSON.parse(read('package.json'));
const roadmap = read('ROADMAP.md');
const done = read('ROADMAP-DONE.md');
const memory = read('CODEX.md');
const scriptPath = 'scripts/package-linux.mjs';
const script = fs.existsSync(scriptPath) ? read(scriptPath) : '';

assert(pkg.scripts?.['package:linux'], 'package.json must expose package:linux');
assert(pkg.scripts?.['package:linux:dry-run'], 'package.json must expose package:linux:dry-run');
assert(pkg.scripts?.['check:linux-packaging'], 'package.json must expose check:linux-packaging');
assert(script.includes('createDebianPackage'), 'Linux packager must create a .deb without electron-builder');
assert(script.includes('writeAppDir'), 'Linux packager must stage an AppDir for AppImage');
assert(script.includes('appimagetool'), 'Linux packager must support appimagetool');
assert(script.includes('docker') && script.includes('AppImage'), 'Linux packager must support Docker AppImage generation on Windows');
assert(/const IMAGE_REF_RE = \/\^\[A-Za-z0-9\]\[A-Za-z0-9\._\/:@-\]\*\$\//.test(script), 'Linux packager must strictly validate the Docker image reference');
assert(/\['run', '--rm',[\s\S]*?'--', dockerImage, 'bash', '-lc'/.test(script), 'Linux packager must terminate Docker option parsing before the image');
assert(script.includes("const appImagePath = path.join(distRoot, `Apex-${version}-${arch}.AppImage`);"), 'Linux AppImage must use the Apex version and package architecture');
assert(!script.includes('Codex_Apex'), 'Linux AppImage must not use the retired Codex_Apex artifact name');
assert(script.includes("const rawChannelManifestPath = path.join(rawDir, 'resources', 'channel.json');"), 'Linux packager must read metadata embedded in the raw package');
assert(script.includes('validateRawPackageMetadata();'), 'Linux packager must validate raw package metadata before wrapping');
assert(script.lastIndexOf('validateRawPackageMetadata();') < script.indexOf('const deb = createDebianPackage();'), 'raw package metadata validation must run before artifact wrapping');
for (const field of ['channel', 'packageName', 'version', 'sourceCommit']) {
  assert(new RegExp(`embedded\\.${field}`).test(script), `raw package validation must check embedded ${field}`);
}
for (const field of ['channel', 'version', 'sourceCommit']) {
  assert(new RegExp(`release\\.${field}`).test(script), `raw package validation must check release manifest ${field}`);
}
assert(script.includes("requireMetadata('raw artifact sha256'"), 'Linux packager must verify the raw directory digest');
assert(script.includes('arHeader') && script.includes('tarHeader'), 'Linux packager must build .deb archives in pure Node');
assert(script.includes('apex.desktop'), 'Linux packager must ship a desktop entry');
assert(script.includes('/usr/bin/apex'), 'Linux packager must ship a CLI launcher path');
assert(!/Linux shippable build/.test(roadmap), 'completed Linux shippable build must move out of ROADMAP');
assert(/Linux shippable build/.test(done), 'ROADMAP-DONE must record Linux packaging evidence');
assert(/Linux packaging/.test(memory), 'CODEX memory must record Linux packaging resume facts');

if (!process.exitCode) {
  console.log('Linux packaging contract OK');
}
