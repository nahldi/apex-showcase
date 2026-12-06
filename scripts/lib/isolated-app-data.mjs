import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteJsonSync } from './atomic-release.mjs';

export function createIsolatedAppData(label, settings = {}) {
  const safeLabel = String(label || 'verify').replace(/[^a-z0-9._-]/gi, '-');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `apex-${safeLabel}-`));
  const userDataDir = path.join(root, 'userData');
  fs.mkdirSync(userDataDir, { recursive: true });
  atomicWriteJsonSync(path.join(userDataDir, 'settings.json'), settings);
  let cleaned = false;
  return {
    root,
    userDataDir,
    launchArg: `--user-data-dir=${userDataDir}`,
    writeSettings(nextSettings) {
      atomicWriteJsonSync(path.join(userDataDir, 'settings.json'), nextSettings);
    },
    cleanup() {
      if (cleaned) return;
      cleaned = true;
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}
