import type fs from 'node:fs';

type RawRollbackFs = Pick<typeof fs, 'rm' | 'rename'>;

export interface RawRollbackFilesystem {
  removeDirectory(root: string): Promise<void>;
  renamePath(source: string, destination: string): Promise<void>;
}

export function createRawRollbackFilesystem(rawFs: RawRollbackFs): RawRollbackFilesystem {
  return {
    removeDirectory(root) {
      return new Promise((resolve, reject) => {
        rawFs.rm(root, {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 100,
        }, (error) => error ? reject(error) : resolve());
      });
    },
    renamePath(source, destination) {
      return new Promise((resolve, reject) => {
        rawFs.rename(source, destination, (error) => error ? reject(error) : resolve());
      });
    },
  };
}
