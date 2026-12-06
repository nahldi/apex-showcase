import fs from 'node:fs';
import path from 'node:path';

export const CHANNELS = {
  prod: {
    channel: 'prod',
    packageName: 'Apex',
    displayName: 'Apex',
    userDataName: 'Apex',
    appUserModelId: 'io.github.nahldi.apex',
                                                                                                         
    outDir: path.join('release', 'staged', 'transactions'),
  },
  dev: {
    channel: 'dev',
    packageName: 'Apex Dev',
    displayName: 'Apex Dev',
    userDataName: 'Apex Dev',
    appUserModelId: 'io.github.nahldi.apex.dev',
    outDir: path.join('release', 'dev'),
  },
};

export function normalizeChannel(value, fallback = 'dev') {
  const raw = String(value || fallback).trim().toLowerCase();
  if (raw === 'production') return 'prod';
  if (raw === 'development') return 'dev';
  if (raw === 'prod' || raw === 'dev' || raw === 'both') return raw;
  throw new Error(`Unknown channel '${value}'. Use prod, dev, or both.`);
}

export function channelConfig(value) {
  const channel = normalizeChannel(value);
  if (channel === 'both') throw new Error('both is only valid for commands that operate on multiple channels');
  return CHANNELS[channel];
}

export function packageDir(root, cfg, platform = 'win32', arch = 'x64') {
  return path.join(root, cfg.outDir, `${cfg.packageName}-${platform}-${arch}`);
}

export function executablePath(root, cfg, platform = 'win32', arch = 'x64') {
  if (cfg.channel === 'dev' && platform === 'win32' && arch === 'x64') {
    const releaseRoot = path.resolve(root, 'release', 'dev');
    const pointerPath = path.join(releaseRoot, 'current-dev.json');
    if (fs.existsSync(pointerPath)) {
      try {
        const pointer = JSON.parse(fs.readFileSync(pointerPath, 'utf8'));
        const artifactPath = path.resolve(String(pointer.artifactPath || ''));
        const pointedExe = path.resolve(String(pointer.executablePath || ''));
        const relative = path.relative(releaseRoot, artifactPath);
        const inside = relative === '' || (!!relative && !relative.startsWith('..') && !path.isAbsolute(relative));
        const expectedExe = path.join(artifactPath, 'Apex Dev.exe');
        if (
          pointer.schemaVersion === 1
          && inside
          && path.basename(artifactPath) === 'Apex Dev-win32-x64'
          && pointedExe === expectedExe
          && fs.existsSync(pointedExe)
        ) {
          return pointedExe;
        }
      } catch {
                                                                                                           
      }
    }
  }
  const dir = packageDir(root, cfg, platform, arch);
  if (platform === 'win32') return path.join(dir, `${cfg.packageName}.exe`);
  if (platform === 'darwin') return path.join(dir, `${cfg.packageName}.app`);
  return path.join(dir, cfg.packageName);
}
