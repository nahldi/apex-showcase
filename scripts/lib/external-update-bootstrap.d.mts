export interface ExternalUpdateTreeManifest {
  schemaVersion: number;
  fileCount: number;
  totalBytes: number;
  treeSha256: string;
  files: Array<{ path: string; size: number; sha256: string }>;
}
export type ExternalBootstrapReceipt = {
  schemaVersion: number;
  launcherRoot: string;
  versionRoot: string;
  scriptPath: string;
  configPath: string;
  vbsPath: string;
  transactionPath: string;
  receiptPath: string;
};

export type ExternalUpdateManifestProgress = {
  phase: string;
  bytesDone: number;
  bytesTotal: number;
  filesDone: number;
  filesTotal: number;
};

export type ExternalUpdateManifestOptions = {
  filesystem?: typeof import('node:fs');
  signal?: AbortSignal;
  phase?: string;
  onProgress?: (progress: ExternalUpdateManifestProgress) => void;
};

export function createSingleFlightOperationGate<T>(): {
  inFlight(): boolean;
  run(work: () => Promise<T>): Promise<T>;
};

export function defaultExternalBootstrapRoot(channel?: string): string;
export function installExternalUpdateBootstrap(input: {
  launcherRoot: string;
  installDir: string;
  updatesDir: string;
  executableName: string;
  displayName: string;
  channel: 'prod' | 'dev';
  launchExecutable?: boolean;
}): ExternalBootstrapReceipt;
export function installExternalBootstrapShortcuts(input: {
  bootstrap: ExternalBootstrapReceipt;
  desktopDir: string;
  startMenuDir: string;
  displayName: string;
  iconPath: string;
  installDir: string;
  executableName: string;
}): string[];
export function pruneExternalBootstrapVersions(input: {
  launcherRoot: string;
  keepPaths: string[];
  maxVersions?: number;
}): void;
export function writeExternalUpdateTransaction(input: {
  updatesDir: string;
  sourceDir: string;
  installDir: string;
  backupDir: string;
  executableName: string;
  channel: 'prod' | 'dev';
  mode: 'update' | 'rollback';
  rollbackState?: Record<string, unknown> | null;
  clearStagedState?: boolean;
}): Record<string, unknown>;
export function writeExternalUpdateTransactionResponsive(input: {
  updatesDir: string;
  sourceDir: string;
  installDir: string;
  backupDir: string;
  executableName: string;
  channel: 'prod' | 'dev';
  mode: 'update' | 'rollback';
  rollbackState?: Record<string, unknown> | null;
  clearStagedState?: boolean;
  backupMode?: 'pre-copied' | 'bootstrap-rename';
}, options?: ExternalUpdateManifestOptions & {
  precomputedManifests?: {
    sourceManifest?: ExternalUpdateTreeManifest | null;
    installManifest?: ExternalUpdateTreeManifest | null;
  } | null;
}): Promise<Record<string, unknown>>;
export function buildBootstrapTreeManifestResponsive(
  root: string,
  executableName: string,
  options?: ExternalUpdateManifestOptions,
): Promise<ExternalUpdateTreeManifest>;
export function copyVerifiedBootstrapTree(input: {
  sourceDir: string;
  destinationDir: string;
  executableName: string;
  timeoutMs?: number;
}): Record<string, unknown>;
export function prepareExternalFirstHop(input: {
  artifactDir: string;
  installDir: string;
  updatesDir: string;
  launcherRoot: string;
  executableName: string;
  displayName: string;
  iconPath?: string;
  desktopDir?: string;
  startMenuDir?: string;
  expectedCurrentSourceCommit?: string;
  expectedNextSourceCommit?: string;
  expectedNextBuildId?: string;
  launchExecutable?: boolean;
}): Record<string, any>;
export function launchExternalUpdateBootstrap(bootstrap: ExternalBootstrapReceipt): void;
export function createAuthorizedBootstrapLaunch(input: {
  bootstrap: ExternalBootstrapReceipt;
  updatesDir: string;
  transactionId: string;
}): string;

export function manifestMatchesTreeMetadata(manifest: ExternalUpdateTreeManifest, root: string, filesystem?: unknown): boolean;
