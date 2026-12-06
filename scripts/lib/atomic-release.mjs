import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function closeQuietly(fsOps, descriptor) {
  if (descriptor === undefined) return;
  try { fsOps.closeSync(descriptor); } catch {}
}

export function atomicWriteFileSync(targetPath, data, options = {}) {
  const fsOps = options.fsOps || fs;
  const target = path.resolve(targetPath);
  const parent = path.dirname(target);
  fsOps.mkdirSync(parent, { recursive: true });
  const token = crypto.randomBytes(8).toString('hex');
  const temp = path.join(parent, `.${path.basename(target)}.${process.pid}.${token}.tmp`);
  let descriptor;
  try {
    descriptor = fsOps.openSync(temp, 'wx', options.mode ?? 0o600);
    fsOps.writeFileSync(descriptor, data, options.encoding || 'utf8');
    if (typeof fsOps.fsyncSync === 'function') fsOps.fsyncSync(descriptor);
    fsOps.closeSync(descriptor);
    descriptor = undefined;
    if (options.beforeRename) options.beforeRename(temp, target);
    fsOps.renameSync(temp, target);
    if (process.platform !== 'win32' && typeof fsOps.openSync === 'function' && typeof fsOps.fsyncSync === 'function') {
      let parentDescriptor;
      try {
        parentDescriptor = fsOps.openSync(parent, 'r');
        fsOps.fsyncSync(parentDescriptor);
      } finally {
        closeQuietly(fsOps, parentDescriptor);
      }
    }
  } catch (error) {
    closeQuietly(fsOps, descriptor);
    try { fsOps.rmSync(temp, { force: true }); } catch {}
    throw error;
  }
  return target;
}

export function atomicWriteJsonSync(targetPath, value, options = {}) {
  return atomicWriteFileSync(targetPath, JSON.stringify(value, null, 2) + '\n', {
    ...options,
    encoding: 'utf8',
  });
}

export function isPathInside(parentPath, childPath) {
  const parent = path.resolve(parentPath);
  const child = path.resolve(childPath);
  const relative = path.relative(parent, child);
  return relative === '' || (!!relative && !relative.startsWith('..') && !path.isAbsolute(relative));
}
