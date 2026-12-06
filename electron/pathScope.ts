                                                                                  
  
                                                                              
                                                                        
                                                                                
                                                                               
                                                                         
                                                                          
                                                                               
                                                                              

import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

export interface PathScopeResult {
  inScope: boolean;
  reason: string;
}

export interface PathScopeOpts {
                                                                                  
  allowDirs?: string[];
                                              
  allowTemp?: boolean;
}

export interface CanonicalMutationTargetOpts {
                                                                               
  trustedRoots: readonly string[];
                                                                                    
  protectedRoots?: readonly string[];
     
                                                                             
                                                              
     
  skillsRoots?: readonly string[];
}

export type CanonicalMutationTargetResult =
  | { ok: true; canonicalPath: string }
  | { ok: false; reason: string };

export type HostShellExplicitPathResult =
  | { ok: true; paths: Array<{ raw: string; canonicalPath: string }> }
  | { ok: false; reason: string; raw?: string };

export interface OperatorPathFenceResult {
  kind: 'system-root' | 'credential-surface';
  reason: string;
}

const frozenMutationPolicies = new WeakSet<CanonicalMutationTargetOpts>();
const mutationPolicySnapshots = new WeakMap<CanonicalMutationTargetOpts, CanonicalMutationTargetOpts>();

interface CanonicalRootIdentity {
                                                               
  lexicalPath: string;
  canonicalPath: string;
  dev: bigint;
  ino: bigint;
}

                                                                              
                                                                            
                                                                              
const trustedRootIdentitySnapshots = new WeakMap<CanonicalMutationTargetOpts, readonly (CanonicalRootIdentity | null)[]>();
const skillRootIdentitySnapshots = new WeakMap<CanonicalMutationTargetOpts, readonly (CanonicalRootIdentity | null)[]>();
                                                                               
                                                                        
                                                                               
                                                                               
                              
const firstTrustedRootIdentityByLexicalPath = new Map<string, CanonicalRootIdentity | null>();

function comparePath(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function canonicalContains(child: string, root: string): boolean {
  const c = comparePath(child);
  const r = comparePath(root);
  const rel = path.relative(r, c);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

function strictRealpath(p: string): string {
  return typeof fs.realpathSync.native === 'function'
    ? fs.realpathSync.native(p)
    : fs.realpathSync(p);
}

   
                                                                               
                                                                          
                                                                              
                                                                       
   
export function operatorOwnedTrustedRoots(additionalRoots: readonly string[] = []): string[] {
  const roots: string[] = [];
  const seen = new Set<string>();
  for (const raw of [os.homedir(), ...additionalRoots]) {
    if (typeof raw !== 'string' || !raw.trim() || raw.includes('\0')) continue;
    const absolute = path.resolve(raw);
    const key = comparePath(absolute);
    if (seen.has(key)) continue;
    seen.add(key);
    roots.push(absolute);
  }
  return roots;
}

   
                                                                             
                                                                              
                                                            
   
function canonicalizeRootStrict(raw: string, requireDirectory = false): string | null {
  if (typeof raw !== 'string' || !raw.trim() || raw.includes('\0')) return null;
  try {
    const abs = path.resolve(raw);
    const remainder: string[] = [];
    let probe = abs;
    for (;;) {
      try {
        fs.lstatSync(probe);
        break;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'ENOENT' && code !== 'ENOTDIR') return null;
        const parent = path.dirname(probe);
        if (parent === probe) return null;
        remainder.unshift(path.basename(probe));
        probe = parent;
      }
    }
    const real = strictRealpath(probe);
    const realStat = fs.statSync(real);
    if ((remainder.length > 0 || requireDirectory) && !realStat.isDirectory()) return null;
    return remainder.length ? path.join(real, ...remainder) : real;
  } catch {
    return null;
  }
}

                                                                               
export function operatorSystemDirectoryRoots(): string[] {
  const rawRoots: string[] = [];
  if (process.platform === 'win32') {
    const systemDrive = String(process.env.SystemDrive || path.parse(os.homedir()).root || 'C:\\')
      .replace(/[\\/]+$/, '');
    rawRoots.push(
      process.env.SystemRoot || `${systemDrive}\\Windows`,
      process.env.ProgramFiles || `${systemDrive}\\Program Files`,
      process.env['ProgramFiles(x86)'] || `${systemDrive}\\Program Files (x86)`,
      process.env.ProgramData || `${systemDrive}\\ProgramData`,
    );
  } else if (process.platform === 'darwin') {
    rawRoots.push('/System', '/Library', '/private', '/usr', '/bin', '/sbin');
  } else {
    rawRoots.push('/etc', '/boot', '/sys', '/proc', '/usr', '/bin', '/sbin', '/lib', '/lib64');
  }

  const roots: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawRoots) {
    if (!raw) continue;
    const resolved = canonicalizeRootStrict(raw, true) || path.resolve(raw);
    const key = comparePath(resolved);
    if (seen.has(key)) continue;
    seen.add(key);
    roots.push(resolved);
  }
  return roots;
}

const CREDENTIAL_DIRECTORY_NAMES = new Set(['.ssh', '.aws', '.gnupg']);
const BROWSER_CREDENTIAL_LEAVES = new Set([
  'login data', 'login data-journal', 'cookies', 'cookies-journal',
  'web data', 'web data-journal', 'local state',
  'logins.json', 'key4.db', 'cookies.sqlite', 'cookies.sqlite-wal', 'cookies.sqlite-shm',
]);

function shellGlobCouldMatchLeaf(pattern: string, value: string): boolean {
  if (!/[*?[]/.test(pattern)) return false;
  const normalized = pattern.replace(/\[[^\]]*\]/g, '?');
  const expression = normalized
    .replace(/[.+^${}()|\\[\]]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  try { return new RegExp(`^${expression}$`, 'i').test(value); }
  catch { return true; }
}

   
                                                                      
  
                                                                              
                                                                              
                                                                                
                                                               
   
function globHasLiteralAnchor(pattern: string): boolean {
  return /[^*?[\]]/.test(pattern.replace(/\[[^\]]*\]/g, ''));
}

   
                                                                             
                                                                          
   
function segmentIsCredentialDirectory(segment: string): boolean {
  if (CREDENTIAL_DIRECTORY_NAMES.has(segment)) return true;
  if (!globHasLiteralAnchor(segment)) return false;
  for (const name of CREDENTIAL_DIRECTORY_NAMES) {
    if (shellGlobCouldMatchLeaf(segment, name)) return true;
  }
  return false;
}

                                                                             
const PRIVATE_KEY_LEAF_PROBES = [
  'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519',
  'server.pem', 'server.key', 'private.pem', 'private.key',
];

function systemFenceForPath(candidate: string): OperatorPathFenceResult | null {
  const root = path.parse(candidate).root;
  if (root && comparePath(candidate) === comparePath(root)) {
    return { kind: 'system-root', reason: 'system-root fence: filesystem/drive root' };
  }
  for (const systemRoot of operatorSystemDirectoryRoots()) {
    if (canonicalContains(candidate, systemRoot)) {
      return {
        kind: 'system-root',
        reason: `system-root fence: OS/system directory (${systemRoot})`,
      };
    }
  }
  return null;
}

function credentialFenceForPath(candidate: string, operatorHome: string): OperatorPathFenceResult | null {
  const segments = candidate.split(/[\\/]+/).filter(Boolean);
  const lowerSegments = segments.map((segment) => segment.toLowerCase());
  const credentialDir = lowerSegments.find((segment) => segmentIsCredentialDirectory(segment));
  if (credentialDir) {
    return {
      kind: 'credential-surface',
      reason: `credential-surface fence: ${credentialDir} credential store`,
    };
  }

  const leaf = path.basename(candidate).toLowerCase();
  const home = path.resolve(operatorHome);
  if (canonicalContains(candidate, home)) {
    const homeRelative = path.relative(home, candidate).replace(/\\/g, '/').toLowerCase();
    const homeCredentialPrefixes = [
      '.azure', '.kube', '.docker', '.oci', '.config/gcloud', '.config/gh',
      '.codex/auth.json', '.claude/.credentials.json',
      'appdata/roaming/github cli',
      'appdata/roaming/microsoft/credentials', 'appdata/local/microsoft/credentials',
      'appdata/roaming/microsoft/protect', 'appdata/local/microsoft/protect',
      'appdata/roaming/microsoft/vault', 'appdata/local/microsoft/vault',
      'library/keychains',
    ];
    const homeCredentialFiles = ['.netrc', '.git-credentials', '.pgpass', '.npmrc'];
    const anchoredGlob = globHasLiteralAnchor(homeRelative);
    if (homeCredentialFiles.some((name) => homeRelative === name
        || (anchoredGlob && shellGlobCouldMatchLeaf(homeRelative, name)))
      || homeCredentialPrefixes.some((prefix) => homeRelative === prefix
        || homeRelative.startsWith(`${prefix}/`)
        || (anchoredGlob && shellGlobCouldMatchLeaf(homeRelative, prefix)))) {
      return { kind: 'credential-surface', reason: 'credential-surface fence: OS/CLI credential store' };
    }
  }
  if (globHasLiteralAnchor(leaf)
    && PRIVATE_KEY_LEAF_PROBES.some((name) => shellGlobCouldMatchLeaf(leaf, name))) {
    return { kind: 'credential-surface', reason: 'credential-surface fence: private-key file' };
  }
  if (/\.(?:pem|key)$/.test(leaf) || /^id_rsa/.test(leaf)) {
    return { kind: 'credential-surface', reason: 'credential-surface fence: private-key file' };
  }
  if (/^\.env(?:\.|$|[*?\[])/.test(leaf)) {
    return { kind: 'credential-surface', reason: 'credential-surface fence: .env-style secret file' };
  }

  const slashPath = candidate.replace(/\\/g, '/').toLowerCase();
  const browserStore = [
    '/google/chrome/user data/',
    '/microsoft/edge/user data/',
    '/bravesoftware/brave-browser/user data/',
    '/chromium/user data/',
    '/mozilla/firefox/profiles/',
    '/opera software/opera stable/',
    '/opera software/opera gx stable/',
  ].some((marker) => slashPath.includes(marker));
  const browserCredentialLeaf = BROWSER_CREDENTIAL_LEAVES.has(leaf)
    || [...BROWSER_CREDENTIAL_LEAVES].some((sensitive) => shellGlobCouldMatchLeaf(leaf, sensitive));
  if (browserStore && browserCredentialLeaf) {
    return { kind: 'credential-surface', reason: 'credential-surface fence: browser credential store' };
  }

  const appData = String(process.env.APPDATA || path.join(operatorHome, 'AppData', 'Roaming'));
  const apexRoot = path.resolve(appData, 'Apex');
  const apexCredentialStore = /\.(?:bin|key|pem)$/.test(leaf)
    || leaf === 'local state'
    || BROWSER_CREDENTIAL_LEAVES.has(leaf)
    || (/\.(?:json|db|sqlite)$/.test(leaf)
      && /(token|account|auth|credential|vault|secret|cookie)/.test(leaf));
  if (canonicalContains(candidate, apexRoot) && apexCredentialStore) {
    return { kind: 'credential-surface', reason: 'credential-surface fence: Apex credential store' };
  }
  return null;
}

   
                                                                           
                                                                             
                                                                    
   
export function classifyOperatorPathFence(
  rawPath: string,
  operatorHome = os.homedir(),
): OperatorPathFenceResult | null {
  if (typeof rawPath !== 'string' || !rawPath.trim() || rawPath.includes('\0')) return null;
  const lexical = path.resolve(rawPath);
  const canonical = canonicalizeRootStrict(lexical) || lexical;
  const candidates = [lexical, canonical].filter(
    (candidate, index, all) => all.findIndex((value) => comparePath(value) === comparePath(candidate)) === index,
  );
  for (const candidate of candidates) {
    const system = systemFenceForPath(candidate);
    if (system) return system;
  }
  for (const candidate of candidates) {
    const credential = credentialFenceForPath(candidate, operatorHome);
    if (credential) return credential;
  }
  return null;
}

function trustedRootIdentityIsCurrent(identity: CanonicalRootIdentity): boolean {
  try {
    const lexicalReal = strictRealpath(identity.lexicalPath);
    const lexicalStat = fs.statSync(identity.lexicalPath, { bigint: true });
    const canonicalReal = strictRealpath(identity.canonicalPath);
    const canonicalStat = fs.statSync(identity.canonicalPath, { bigint: true });
    return comparePath(lexicalReal) === comparePath(identity.canonicalPath)
      && comparePath(canonicalReal) === comparePath(identity.canonicalPath)
      && lexicalStat.isDirectory()
      && canonicalStat.isDirectory()
      && lexicalStat.dev === identity.dev
      && lexicalStat.ino === identity.ino
      && canonicalStat.dev === identity.dev
      && canonicalStat.ino === identity.ino;
  } catch {
    return false;
  }
}

function snapshotTrustedRootIdentity(rawRoot: string): CanonicalRootIdentity | null {
  if (typeof rawRoot !== 'string' || !rawRoot.trim() || rawRoot.includes('\0')) return null;
  const lexicalPath = path.resolve(rawRoot);
  const lexicalKey = comparePath(lexicalPath);
  if (firstTrustedRootIdentityByLexicalPath.has(lexicalKey)) {
    const existing = firstTrustedRootIdentityByLexicalPath.get(lexicalKey) || null;
    return existing && trustedRootIdentityIsCurrent(existing) ? existing : null;
  }

  let identity: CanonicalRootIdentity | null = null;
  try {
    const canonicalPath = canonicalizeRootStrict(lexicalPath, true);
    if (canonicalPath) {
      const stat = fs.statSync(canonicalPath, { bigint: true });
      if (stat.isDirectory()) {
        identity = Object.freeze({ lexicalPath, canonicalPath, dev: stat.dev, ino: stat.ino });
      }
    }
  } catch {
                                                                         
                                                                            
                                                                      
  }
  firstTrustedRootIdentityByLexicalPath.set(lexicalKey, identity);
  return identity && trustedRootIdentityIsCurrent(identity) ? identity : null;
}

   
                                                                             
                                                                            
                                                                            
   
export function freezeCanonicalMutationPolicy(
  opts: CanonicalMutationTargetOpts,
): CanonicalMutationTargetOpts {
  if (frozenMutationPolicies.has(opts)) return opts;
  const cached = mutationPolicySnapshots.get(opts);
  if (cached) return cached;

  const identities = Array.isArray(opts?.trustedRoots)
    ? opts.trustedRoots.map((root) => snapshotTrustedRootIdentity(root))
    : [];
  const protectedRoots = Array.isArray(opts?.protectedRoots)
    ? opts.protectedRoots.map((root) => canonicalizeRootStrict(root))
    : [];
  const skillIdentities = Array.isArray(opts?.skillsRoots)
    ? opts.skillsRoots.map((root) => snapshotTrustedRootIdentity(root))
    : [];
  const invalid = identities.some((identity) => !identity) || protectedRoots.some((root) => !root);
  const validSkillIdentities = skillIdentities.filter(
    (identity): identity is CanonicalRootIdentity => !!identity,
  );
  const snapshot: CanonicalMutationTargetOpts = Object.freeze({
    trustedRoots: Object.freeze(invalid ? [] : identities.map((identity) => identity!.canonicalPath)),
    protectedRoots: Object.freeze(invalid ? [] : protectedRoots.filter((root): root is string => !!root)),
    ...(skillIdentities.length > 0
      ? { skillsRoots: Object.freeze(validSkillIdentities.map((identity) => identity.canonicalPath)) }
      : {}),
  });
  frozenMutationPolicies.add(snapshot);
  trustedRootIdentitySnapshots.set(snapshot, Object.freeze(invalid ? [] : identities));
  skillRootIdentitySnapshots.set(snapshot, Object.freeze(validSkillIdentities));
  if (opts && typeof opts === 'object') mutationPolicySnapshots.set(opts, snapshot);
  return snapshot;
}

function validFrozenTrustedRoots(policy: CanonicalMutationTargetOpts): readonly string[] {
  const identities = trustedRootIdentitySnapshots.get(policy);
  if (!identities || identities.length !== policy.trustedRoots.length) return [];
  const valid: string[] = [];
  for (let index = 0; index < identities.length; index++) {
    const identity = identities[index];
    if (!identity) continue;
    try {
      if (!trustedRootIdentityIsCurrent(identity)) continue;
      valid.push(policy.trustedRoots[index]);
    } catch {
                                                                             
    }
  }
  return valid;
}

function validFrozenSkillSourceRoots(policy: CanonicalMutationTargetOpts): readonly string[] {
  const roots = policy.skillsRoots || [];
  const identities = skillRootIdentitySnapshots.get(policy);
  if (!identities || identities.length !== roots.length) return [];
  const valid: string[] = [];
  for (let index = 0; index < identities.length; index++) {
    const identity = identities[index];
    if (!identity) continue;
    try {
      if (!trustedRootIdentityIsCurrent(identity)) continue;
      valid.push(roots[index]);
    } catch {
                                                                                
    }
  }
  return valid;
}

   
                                                                          
                                                                             
                                                                     
   
export function validatedCanonicalMutationRoots(
  opts: CanonicalMutationTargetOpts,
): readonly string[] {
  const policy = freezeCanonicalMutationPolicy(opts);
  return Object.freeze([...validFrozenTrustedRoots(policy)]);
}

   
                                                                             
  
                     
                                                         
                                                                               
                                   
                                                                            
                                                                         
                               
  
                                                                            
                                                                             
                                              
   
export function resolveCanonicalMutationTarget(
  rawTarget: string,
  opts: CanonicalMutationTargetOpts,
                                                                        
                                                                                 
                                                                            
                                                                               
  allowTrustedRoot = false,
): CanonicalMutationTargetResult {
  if (typeof rawTarget !== 'string' || !rawTarget.trim() || rawTarget.includes('\0')) {
    return { ok: false, reason: 'invalid mutation target' };
  }
  if (!opts || !Array.isArray(opts.trustedRoots) || opts.trustedRoots.length === 0) {
    return { ok: false, reason: 'no trusted mutation roots configured' };
  }
  const policy = freezeCanonicalMutationPolicy(opts);
  if (policy.trustedRoots.length === 0) {
    return { ok: false, reason: 'trusted mutation roots could not be canonicalized' };
  }
  const validTrustedRoots = validFrozenTrustedRoots(policy);
  if (validTrustedRoots.length === 0) {
    return { ok: false, reason: 'trusted mutation root identity is unavailable or changed' };
  }

  try {
    const absoluteTarget = path.resolve(rawTarget);
    let leafStat: fs.Stats | null = null;
    try {
      leafStat = fs.lstatSync(absoluteTarget);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        return { ok: false, reason: `mutation target inspection failed (${code || 'unknown error'})` };
      }
    }

    if (leafStat?.isSymbolicLink()) {
      return { ok: false, reason: 'mutation target leaf is a symlink or junction' };
    }
    if (leafStat?.isFile() && leafStat.nlink > 1) {
      return { ok: false, reason: 'mutation target leaf is a hardlink' };
    }

    let canonicalTarget: string;
    const parent = path.dirname(absoluteTarget);
    if (parent === absoluteTarget) {
      if (!leafStat) return { ok: false, reason: 'mutation target root does not exist' };
      canonicalTarget = strictRealpath(absoluteTarget);
    } else {
      const remainder = [path.basename(absoluteTarget)];
      let existingParent = parent;
      for (;;) {
        try {
          const stat = fs.lstatSync(existingParent);
          const realParent = strictRealpath(existingParent);
          if (!fs.statSync(realParent).isDirectory() || (!stat.isDirectory() && !stat.isSymbolicLink())) {
            return { ok: false, reason: 'deepest existing mutation parent is not a directory' };
          }
          canonicalTarget = path.join(realParent, ...remainder);
          break;
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code !== 'ENOENT' && code !== 'ENOTDIR') {
            return { ok: false, reason: `mutation parent resolution failed (${code || 'unknown error'})` };
          }
          const up = path.dirname(existingParent);
          if (up === existingParent) return { ok: false, reason: 'no existing mutation parent' };
          remainder.unshift(path.basename(existingParent));
          existingParent = up;
        }
      }
    }

    if (leafStat) {
                                                                               
                                                                               
                                                                    
      const realLeaf = strictRealpath(absoluteTarget);
      if (comparePath(realLeaf) !== comparePath(canonicalTarget!)) {
        return { ok: false, reason: 'mutation target leaf redirects through a reparse point' };
      }
    }

    if (!allowTrustedRoot && validTrustedRoots.some((root) => comparePath(canonicalTarget!) === comparePath(root))) {
      return { ok: false, reason: 'trusted mutation root itself cannot be mutated' };
    }
    if (!validTrustedRoots.some((root) => canonicalContains(canonicalTarget!, root))) {
      return { ok: false, reason: 'canonical mutation target is outside trusted roots' };
    }

    for (const protectedRoot of policy.protectedRoots || []) {
      if (canonicalContains(canonicalTarget!, protectedRoot)) {
        return { ok: false, reason: 'canonical mutation target is under a protected root' };
      }
    }
    return { ok: true, canonicalPath: canonicalTarget! };
  } catch (error) {
    return {
      ok: false,
      reason: `canonical mutation target resolution failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

                                                                          
const HOST_SHELL_DEVICE_TOKENS = new Set([
  '/dev/null', '/dev/stdin', '/dev/stdout', '/dev/stderr', '/dev/tty', 'nul',
]);
   
                                                                             
                                                                             
                                                                       
                                                                             
   
const SED_ADDRESS_RANGE_RE = /^\/(?:\\.|[^/])*\/\s*,\s*\/(?:\\.|[^/])*\/[A-Za-z]*$/;
   
                                                                             
                                                                         
                                                                    
   
const URL_SCHEME_TOKEN_RE = /^[A-Za-z][A-Za-z0-9+.-]+:\/\//;
   
                                                                             
                                                                             
                                                   
   
const WINDOWS_SLASH_SWITCH_TOKEN_RE = /^\/[A-Za-z]{1,4}(?::[^\\/]*)?$/;
const WINDOWS_SLASH_SWITCH_VALUE_RE = /^\/[A-Za-z]{1,4}:/;
const POSIX_SYSTEM_ROOT_TOKEN_RE = /^\/(?:bin|boot|dev|etc|home|lib|lib64|media|mnt|opt|proc|root|run|sbin|srv|sys|tmp|usr|var)$/i;

   
                                                                                  
                                                                                 
                                                                              
                                                                                 
                                                                                
                                                                              
   
const HOST_SHELL_WINDOWS_SWITCH_TOOLS: ReadonlySet<string> = new Set([
  'assoc', 'attrib', 'bcdedit', 'cacls', 'chkdsk', 'choice', 'cmdkey', 'copy', 'del', 'dir',
  'dism', 'diskpart', 'driverquery', 'forfiles', 'ftype', 'gpupdate', 'icacls', 'ipconfig',
  'klist', 'label', 'mklink', 'move', 'msiexec', 'net', 'netsh', 'netstat', 'openfiles',
  'ping', 'pnputil', 'powercfg', 'reg', 'robocopy', 'rundll32', 'sc', 'schtasks', 'setx',
  'sfc', 'shutdown', 'subst', 'systeminfo', 'takeown', 'tasklist', 'taskkill', 'tracert',
  'tzutil', 'waitfor', 'wevtutil', 'where', 'whoami', 'wmic', 'xcopy',
]);

   
                                                                                 
                                                                          
                                                                      
   
function isHostShellWindowsSwitchToken(value: string, owner: string): boolean {
  const trimmed = value.trim();
  if (!WINDOWS_SLASH_SWITCH_TOKEN_RE.test(trimmed)) return false;
  if (POSIX_SYSTEM_ROOT_TOKEN_RE.test(trimmed)) return false;
                                                               
                                                                     
                                                                              
  if (owner && (HOST_SHELL_WINDOWS_SLASH_SWITCHES[owner] || owner === 'cmd')) return false;
                                                                                   
                                                           
  if (WINDOWS_SLASH_SWITCH_VALUE_RE.test(trimmed)) return true;
                                                                                    
  return HOST_SHELL_WINDOWS_SWITCH_TOOLS.has(owner);
}

                                                                                
function isHostShellNonPathToken(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return HOST_SHELL_DEVICE_TOKENS.has(trimmed.toLowerCase())
    || URL_SCHEME_TOKEN_RE.test(trimmed)
    || SED_ADDRESS_RANGE_RE.test(trimmed);
}

const HOST_SHELL_REGEX_TEXT_TOOLS = new Set([
  'grep', 'egrep', 'fgrep', 'rg', 'ripgrep', 'sed', 'awk', 'gawk', 'mawk', 'nawk',
]);
const HOST_SHELL_GREP_TOOLS = new Set(['grep', 'egrep', 'fgrep']);
const HOST_SHELL_RG_TOOLS = new Set(['rg', 'ripgrep']);
const HOST_SHELL_GREP_PATTERN_OPTIONS = new Set([
  '-E', '-F', '-G', '-P', '-i', '-v', '-w', '-x', '-n', '-H', '-h', '-l', '-L',
  '-c', '-o', '-q', '-s', '-r', '-R', '-a', '-I', '-U', '-u', '-z',
  '--extended-regexp', '--fixed-strings', '--basic-regexp', '--perl-regexp',
  '--ignore-case', '--invert-match', '--word-regexp', '--line-regexp',
  '--line-number', '--with-filename', '--no-filename', '--files-with-matches',
  '--files-without-match', '--count', '--only-matching', '--quiet', '--silent',
  '--no-messages', '--recursive', '--dereference-recursive', '--text', '--binary',
  '--null-data',
]);
const HOST_SHELL_RG_PATTERN_OPTIONS = new Set([
  '-E', '-F', '-P', '-i', '-v', '-w', '-x', '-n', '-H', '-h', '-l', '-c', '-o',
  '-q', '-s', '-u', '-U', '-z', '--fixed-strings', '--pcre2', '--ignore-case',
  '--invert-match', '--word-regexp', '--line-regexp', '--line-number',
  '--with-filename', '--no-filename', '--files-with-matches', '--count',
  '--only-matching', '--quiet', '--no-messages', '--unrestricted', '--multiline',
]);
const HOST_SHELL_SED_PATTERN_OPTIONS = new Set([
  '-n', '-E', '-r', '-s', '-u', '-z', '--quiet', '--silent', '--regexp-extended',
  '--separate', '--unbuffered', '--null-data', '--sandbox',
]);

function shellCommandBasename(value: string): string {
  return value.replace(/^['"]|['"]$/g, '').replace(/.*[\\/]/, '').replace(/\.exe$/i, '').toLowerCase();
}

   
                                                                               
                                                                            
                                                                            
   
const HOST_SHELL_WINDOWS_SLASH_SWITCHES: Readonly<Record<string, RegExp>> = Object.freeze({
  cmd: /^\/(?:d|q|a|u|s|[efv]:(?:on|off))$/i,
                                                                             
                                                                         
  dir: /^\/(?:(?:a(?::[drahsiol-]+)?)|(?:o(?::?[nedsg-]+)?)|(?:t(?::[caw])?)|[dwpqsblnxc])$/i,
  start: /^\/(?:b|d|i|min|max|wait|low|normal|high|realtime|abovenormal|belownormal|separate|shared|node|affinity|machine|\?)$/i,
  findstr: /^\/(?:b|e|l|r|s|i|x|v|n|m|o|p|off(?:line)?|\?)$/i,
  sort: /^\/(?:r|unique|\+\d+|l(?:ocale)?|m(?:emory)?|rec(?:ord_maximum)?|t(?:emporary)?)$/i,
                                                                                  
                                                                                
                                                                             
                                                                             
                                                             
  cd: /^\/d$/i,
  chdir: /^\/d$/i,
});

   
                                                                               
                                                                               
                                                                                
                                                  
   
function hostShellWindowsSwitchPayloads(tokens: readonly string[]): Map<number, string> {
  const out = new Map<number, string>();
  let head = 0;
  while (head < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[head])) head++;
  if (head >= tokens.length) return out;
  const tool = shellCommandBasename(tokens[head]);
  const grammar = HOST_SHELL_WINDOWS_SLASH_SWITCHES[tool];
  if (!grammar && tool !== 'cmd') return out;

  let nestedStart = -1;
  for (let index = head + 1; index < tokens.length; index++) {
    const value = tokens[index];
    if (tool === 'cmd') {
      if (/^\/[ck]$/i.test(value) || grammar?.test(value)) {
        out.set(index, '');
        continue;
      }
      const attached = /^\/[ck]:(.*)$/i.exec(value);
      if (attached) {
        out.set(index, attached[1] || '');
        continue;
      }
      nestedStart = index;
      break;
    }
    if (grammar?.test(value)) {
      out.set(index, '');
                                                                               
                                                                                
      continue;
    }
    nestedStart = index;
    break;
  }
  if ((tool === 'start' || tool === 'cmd') && nestedStart >= 0) {
    const nested = hostShellWindowsSwitchPayloads(tokens.slice(nestedStart));
    for (const [index, payload] of nested) out.set(nestedStart + index, payload);
  }
  return out;
}

   
                                                                             
                                                                              
                                                                          
                                                                 
   
function hostShellRegexOperandIndexes(tokens: readonly string[]): Set<number> {
  const indexes = new Set<number>();
  let head = 0;
  while (head < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[head])) head++;
  const tool = head < tokens.length ? shellCommandBasename(tokens[head]) : '';
  if (!HOST_SHELL_REGEX_TEXT_TOOLS.has(tool)) return indexes;

  const grepFamily = HOST_SHELL_GREP_TOOLS.has(tool) || HOST_SHELL_RG_TOOLS.has(tool);
  const sedFamily = tool === 'sed';
  let options = true;
  let hasPatternSource = false;
  let next: 'pattern' | 'pattern-file' | '' = '';
  const safeNoValueOptions = HOST_SHELL_GREP_TOOLS.has(tool)
    ? HOST_SHELL_GREP_PATTERN_OPTIONS
    : HOST_SHELL_RG_TOOLS.has(tool)
      ? HOST_SHELL_RG_PATTERN_OPTIONS
      : sedFamily
        ? HOST_SHELL_SED_PATTERN_OPTIONS
        : new Set<string>();

  for (let index = head + 1; index < tokens.length; index++) {
    const value = tokens[index];
    if (next) {
      if (next === 'pattern') indexes.add(index);
      if (next === 'pattern' || next === 'pattern-file') hasPatternSource = true;
      next = '';
      continue;
    }
    if (options && value === '--') {
      options = false;
      continue;
    }
    if (options) {
      const patternFlag = grepFamily
        ? value === '-e' || value === '--regexp'
        : sedFamily
          ? value === '-e' || value === '--expression'
          : value === '-e' || value === '--source';
      if (patternFlag) {
        next = 'pattern';
        continue;
      }
      const attachedPattern = grepFamily
        ? /^-e.+/.test(value) || value.startsWith('--regexp=')
        : sedFamily
          ? /^-e.+/.test(value) || value.startsWith('--expression=')
          : /^-e.+/.test(value) || value.startsWith('--source=');
      if (attachedPattern) {
        indexes.add(index);
        hasPatternSource = true;
        continue;
      }
      if (value === '-f' || value === '--file') {
        next = 'pattern-file';
        continue;
      }
      if (/^-f.+/.test(value) || value.startsWith('--file=')) {
        hasPatternSource = true;
        continue;
      }
      if (safeNoValueOptions.has(value)) continue;
                                                                                 
                                                                                 
                                                                             
      if (value.startsWith('-')) continue;
    }
    if (!hasPatternSource) {
      indexes.add(index);
      hasPatternSource = true;
    }
  }
  return indexes;
}

const HOST_SHELL_AWK_PROGRAM_TOOLS = new Set(['awk', 'gawk', 'mawk', 'nawk']);

   
                                                                              
                                                                               
                                
   
const HOST_SHELL_INLINE_SOURCE_FLAGS = new Map<
  string,
  { separated: ReadonlySet<string>; attached: RegExp }
>([
  ['node', { separated: new Set(['-e', '--eval', '-p', '--print']), attached: /^(?:-[ep].+|--(?:eval|print)=.+)$/ }],
  ['bun', { separated: new Set(['-e', '--eval', '-p', '--print']), attached: /^(?:-[ep].+|--(?:eval|print)=.+)$/ }],
  ['deno', { separated: new Set(['-e', '--eval']), attached: /^--eval=.+$/ }],
  ['python', { separated: new Set(['-c']), attached: /^-c.+$/ }],
  ['python3', { separated: new Set(['-c']), attached: /^-c.+$/ }],
  ['py', { separated: new Set(['-c']), attached: /^-c.+$/ }],
  ['ruby', { separated: new Set(['-e']), attached: /^-e.+$/ }],
]);
const HOST_SHELL_SED_PROGRAM_OPTIONS = new Set([
  '-n', '-E', '-r', '-s', '-u', '-z', '-i', '--quiet', '--silent',
  '--regexp-extended', '--separate', '--unbuffered', '--null-data', '--sandbox',
  '--in-place',
]);
const HOST_SHELL_JQ_NO_VALUE_OPTIONS = new Set([
  '-c', '--compact-output', '-r', '--raw-output', '-j', '--join-output',
  '-a', '--ascii-output', '-S', '--sort-keys', '-C', '--color-output',
  '-M', '--monochrome-output', '-s', '--slurp', '-R', '--raw-input',
  '-n', '--null-input', '-e', '--exit-status', '-V', '--version', '--seq',
  '--stream', '--stream-errors', '--unbuffered', '--raw-output0', '--tab',
  '--args', '--jsonargs',
]);
const HOST_SHELL_JQ_ONE_VALUE_OPTIONS = new Set(['--indent', '-L', '--library-path']);
const HOST_SHELL_JQ_TWO_VALUE_OPTIONS = new Set([
  '--arg', '--argjson', '--slurpfile', '--rawfile', '--argfile',
]);

   
                                                                             
                                                                                
                                                                                 
                                                                             
                                                                                 
                                                                             
                                                                                
                                                                                 
   
function hostShellProgramTextOperandIndexes(tokens: readonly string[]): Set<number> {
  const indexes = new Set<number>();
  let head = 0;
  while (head < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[head])) head++;
  const tool = head < tokens.length ? shellCommandBasename(tokens[head]) : '';
  if (!tool) return indexes;

  if (HOST_SHELL_AWK_PROGRAM_TOOLS.has(tool)) {
    let options = true;
    let hasProgramSource = false;
    let unknownOption = false;
    let valuesToSkip = 0;
    let nextProgram = false;
    let nextSyntaxValue = false;
    for (let index = head + 1; index < tokens.length; index++) {
      const value = tokens[index];
      if (nextProgram) {
        indexes.add(index);
        hasProgramSource = true;
        nextProgram = false;
        continue;
      }
      if (nextSyntaxValue) {
                                                                                
                                                                          
        indexes.add(index);
        nextSyntaxValue = false;
        continue;
      }
      if (valuesToSkip > 0) {
        valuesToSkip--;
        continue;
      }
      if (options && value === '--') {
        options = false;
        unknownOption = false;
        continue;
      }
      if (options) {
        if (value === '-e' || value === '--source') {
          nextProgram = true;
          continue;
        }
        if (/^-e.+/.test(value) || value.startsWith('--source=')) {
          indexes.add(index);
          hasProgramSource = true;
          continue;
        }
        if (value === '-f' || value === '--file') {
          valuesToSkip = 1;
          hasProgramSource = true;
          continue;
        }
        if (/^-f.+/.test(value) || value.startsWith('--file=')) {
          hasProgramSource = true;
          continue;
        }
        if (value === '-F' || value === '-v'
          || value === '--field-separator' || value === '--assign') {
          nextSyntaxValue = true;
          continue;
        }
        if (/^-F.+/.test(value) || /^-v.+/.test(value)
          || value.startsWith('--field-separator=') || value.startsWith('--assign=')) {
          indexes.add(index);
          continue;
        }
                                                                               
                                                                                 
                                                                         
        if (value.startsWith('-')) {
          unknownOption = true;
          continue;
        }
      }
      if (!hasProgramSource && !unknownOption) {
        indexes.add(index);
        hasProgramSource = true;
      }
    }
    return indexes;
  }

  if (tool === 'sed') {
    let options = true;
    let hasProgramSource = false;
    let unknownOption = false;
    let next: 'program' | 'program-file' | 'value' | '' = '';
    for (let index = head + 1; index < tokens.length; index++) {
      const value = tokens[index];
      if (next) {
        if (next === 'program') indexes.add(index);
        if (next === 'program' || next === 'program-file') hasProgramSource = true;
        next = '';
        continue;
      }
      if (options && value === '--') {
        options = false;
        unknownOption = false;
        continue;
      }
      if (options) {
        if (value === '-e' || value === '--expression') {
          next = 'program';
          continue;
        }
        if (/^-e.+/.test(value) || value.startsWith('--expression=')) {
          indexes.add(index);
          hasProgramSource = true;
          continue;
        }
        if (value === '-f' || value === '--file') {
          next = 'program-file';
          continue;
        }
        if (/^-f.+/.test(value) || value.startsWith('--file=')) {
          hasProgramSource = true;
          continue;
        }
        if (value === '-l' || value === '--line-length') {
          next = 'value';
          continue;
        }
        if (/^-l.+/.test(value) || value.startsWith('--line-length=')
          || /^-i.+/.test(value) || value.startsWith('--in-place=')
          || HOST_SHELL_SED_PROGRAM_OPTIONS.has(value)
          || /^-[nErsuz]+$/.test(value)) {
          continue;
        }
        if (value.startsWith('-')) {
          unknownOption = true;
          continue;
        }
      }
      if (!hasProgramSource && !unknownOption) {
        indexes.add(index);
        hasProgramSource = true;
      }
    }
    return indexes;
  }

  if (tool === 'perl') {
    let nextProgram = false;
    for (let index = head + 1; index < tokens.length; index++) {
      const value = tokens[index];
      if (nextProgram) {
        indexes.add(index);
        nextProgram = false;
        continue;
      }
                                                                                
                                                                                 
      if (/^-[A-Za-z]*[eE]$/.test(value)) {
        nextProgram = true;
        continue;
      }
      if (/^-[A-Za-z]*[eE].+/.test(value)) {
        indexes.add(index);
        continue;
      }
                                                                 
      if (/^-F.+/.test(value)) indexes.add(index);
    }
    return indexes;
  }

  if (tool === 'jq') {
    let options = true;
    let fromFile = false;
    let unknownOption = false;
    let valuesToSkip = 0;
    for (let index = head + 1; index < tokens.length; index++) {
      const value = tokens[index];
      if (valuesToSkip > 0) {
        valuesToSkip--;
        continue;
      }
      if (options && value === '--') {
        options = false;
        unknownOption = false;
        continue;
      }
      if (options) {
        if (value === '-f' || value === '--from-file') {
          valuesToSkip = 1;
          fromFile = true;
          continue;
        }
        if (/^-f.+/.test(value) || value.startsWith('--from-file=')) {
          fromFile = true;
          continue;
        }
        if (HOST_SHELL_JQ_ONE_VALUE_OPTIONS.has(value)) {
          valuesToSkip = 1;
          continue;
        }
        if (HOST_SHELL_JQ_TWO_VALUE_OPTIONS.has(value)) {
          valuesToSkip = 2;
          continue;
        }
        if (HOST_SHELL_JQ_NO_VALUE_OPTIONS.has(value)
          || /^-[crjaSCMsRne]+$/.test(value)
          || value.startsWith('--indent=')
          || value.startsWith('--library-path=')) {
          continue;
        }
        if (value.startsWith('-')) {
          unknownOption = true;
          continue;
        }
      }
      if (!fromFile && !unknownOption) indexes.add(index);
      return indexes;
    }
  }

  const inlineSource = HOST_SHELL_INLINE_SOURCE_FLAGS.get(tool);
  if (inlineSource) {
    let nextProgram = false;
    for (let index = head + 1; index < tokens.length; index++) {
      const value = tokens[index];
      if (nextProgram) {
        indexes.add(index);
        nextProgram = false;
        continue;
      }
      if (value === '--') break;
      if (inlineSource.separated.has(value.toLowerCase())) {
        nextProgram = true;
        continue;
      }
      if (inlineSource.attached.test(value)) {
        indexes.add(index);
        continue;
      }
                                                                               
                                     
      if (!value.startsWith('-')) break;
    }
    return indexes;
  }

  return indexes;
}

   
                                                                                
                                                                                
                                                                         
                                                                                 
                                          
   
export function maskHostShellInlineProgramText(command: string): string {
  const source = String(command || '');
  if (!source.trim()) return source;
  const tokens: Array<{ value: string; start: number; end: number; group: number }> = [];
  let value = '';
  let start = -1;
  let quote = '';
  let group = 0;
  const flush = (end: number) => {
    if (start >= 0 && value.trim()) tokens.push({ value: value.trim(), start, end, group });
    value = '';
    start = -1;
  };
  for (let index = 0; index < source.length; index++) {
    const ch = source[index];
    if (quote) {
      if (ch === quote) quote = '';
      else if (ch === '\\' && quote === '"' && index + 1 < source.length) value += source[++index];
      else value += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (start < 0) start = index;
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) { flush(index); continue; }
    if (/[<>]/.test(ch)) { flush(index); continue; }
    if (/[;|&()]/.test(ch)) { flush(index); group++; continue; }
    if (start < 0) start = index;
    value += ch;
  }
                                                                                  
                                                                               
  if (quote) return source;
  flush(source.length);

  const ranges: Array<{ start: number; end: number }> = [];
  for (const groupId of new Set(tokens.map((token) => token.group))) {
    const positions = tokens.map((token, index) => token.group === groupId ? index : -1).filter((index) => index >= 0);
    const groupTokens = positions.map((index) => tokens[index].value);
    for (const operand of hostShellProgramTextOperandIndexes(groupTokens)) {
      const token = tokens[positions[operand]];
      if (token) ranges.push({ start: token.start, end: token.end });
    }
  }
  if (!ranges.length) return source;
  const chars = source.split('');                                               
  for (const range of ranges) {
    for (let index = range.start; index < range.end; index++) {
      if (chars[index] !== '\r' && chars[index] !== '\n') chars[index] = ' ';
    }
  }
  return chars.join('');
}

function hasEmbeddedHostShellDeviceToken(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return [...HOST_SHELL_DEVICE_TOKENS].some((device) => lower !== device && lower.includes(device));
}

interface ShellHeredocSpec {
  delimiter: string;
  stripTabs: boolean;
  literal: boolean;
  executesAsShell: boolean;
}

   
                                                                             
                                                                          
                                                                          
                                                                               
                                  
  
                                                                             
   
export function maskNonExecutingHeredocBodies(command: string): string {
  const source = String(command || '');
  if (!source.includes('<<') || !/[\r\n]/.test(source)) return source;
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const pending: ShellHeredocSpec[] = [];
  const output: string[] = [];
  const declarations = (line: string): ShellHeredocSpec[] => {
    const specs: ShellHeredocSpec[] = [];
    let quote = '';
    for (let index = 0; index < line.length - 1; index++) {
      const ch = line[index];
      if (quote) {
        if (ch === quote) quote = '';
        else if (ch === '\\' && quote === '"') index++;
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch !== '<' || line[index + 1] !== '<' || line[index + 2] === '<') continue;
      let cursor = index + 2;
      let stripTabs = false;
      if (line[cursor] === '-') { stripTabs = true; cursor++; }
      while (/\s/.test(line[cursor] || '') && line[cursor] !== '\n') cursor++;
      const delimiterQuote = line[cursor] === '"' || line[cursor] === "'" ? line[cursor++] : '';
      const start = cursor;
      if (delimiterQuote) {
        while (cursor < line.length && line[cursor] !== delimiterQuote) cursor++;
        if (cursor >= line.length) continue;
      } else {
        while (cursor < line.length && !/[\s;&|()<>]/.test(line[cursor])) cursor++;
      }
      const delimiter = line.slice(start, cursor);
      if (!delimiter || !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(delimiter)) continue;
      const chainStart = Math.max(
        line.lastIndexOf(';', index),
        line.lastIndexOf('&&', index),
        line.lastIndexOf('||', index),
      );
      const chainEndCandidates = [
        line.indexOf(';', index + 2),
        line.indexOf('&&', index + 2),
        line.indexOf('||', index + 2),
      ].filter((value) => value >= 0);
      const chainEnd = chainEndCandidates.length ? Math.min(...chainEndCandidates) : line.length;
      const chainOffset = chainStart < 0 ? 0 : chainStart + (/^(?:&&|\|\|)/.test(line.slice(chainStart)) ? 2 : 1);
      const chain = line.slice(chainOffset, chainEnd);
      const executesAsShell = /(?:^|\|)\s*(?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+)*(?:(?:[A-Za-z]:)?[^\s|;&]*[\\/])?(?:ba|z|da|k|a)?sh(?:\.exe)?\b/i.test(chain);
      specs.push({ delimiter, stripTabs, literal: !!delimiterQuote, executesAsShell });
      index = cursor;
    }
    return specs;
  };

  for (const line of lines) {
    if (pending.length) {
      const active = pending[0];
      const candidate = active.stripTabs ? line.replace(/^\t+/, '') : line;
      if (candidate === active.delimiter) {
        pending.shift();
        output.push('');
      } else {
        output.push(active.literal && !active.executesAsShell ? '' : line);
      }
      continue;
    }
    output.push(line);
    pending.push(...declarations(line));
  }
  return pending.length ? source : output.join('\n');
}

interface HostShellExplicitPathCandidate {
  raw: string;
  readSkillSource: boolean;
  switchOwner: string;
}

const HOST_SHELL_SCRIPT_INTERPRETERS = new Set([
  'node', 'python', 'python3', 'py',
]);

   
                                                                           
                                                                             
                                                                       
  
                                                  
                                                                               
                                                                               
                                                                     
   
const HOST_SHELL_SHELL_SCRIPT_INTERPRETERS = new Set([
  'bash', 'sh', 'dash', 'zsh', 'ksh', 'ash',
]);
                                                                          
const HOST_SHELL_SHELL_SCRIPT_SAFE_FLAG = /^-[eux]+$/;
const HOST_SHELL_SHELL_SCRIPT_EXTENSION = /\.(?:sh|bash|zsh|ksh|dash|ash)$/i;

function isHostShellScriptFileOperand(value: string): boolean {
  return HOST_SHELL_SHELL_SCRIPT_EXTENSION.test(value.replace(/['"]+$/, ''));
}

   
                                                                           
                                                                                
   
function hostShellShellScriptSourceOperandIndexes(
  tokens: readonly string[],
  head: number,
): Set<number> {
  for (let source = head + 1; source < tokens.length; source++) {
    const value = tokens[source];
    if (value === '--') {
      const next = source + 1;
      return next < tokens.length && isHostShellScriptFileOperand(tokens[next])
        ? new Set([next])
        : new Set();
    }
    if (value.startsWith('-') || value.startsWith('+')) {
                                                                                
                                                                       
                                                      
      if (!HOST_SHELL_SHELL_SCRIPT_SAFE_FLAG.test(value)) return new Set();
      continue;
    }
    return isHostShellScriptFileOperand(value) ? new Set([source]) : new Set();
  }
  return new Set();
}

   
                                                                           
                                                                               
   
function hostShellExecuteSourceOperandIndexes(tokens: readonly string[]): Set<number> {
  let head = 0;
  while (head < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[head])) head++;
  if (head >= tokens.length) return new Set();
  if (HOST_SHELL_SHELL_SCRIPT_INTERPRETERS.has(shellCommandBasename(tokens[head]))) {
    return hostShellShellScriptSourceOperandIndexes(tokens, head);
  }
  if (!HOST_SHELL_SCRIPT_INTERPRETERS.has(shellCommandBasename(tokens[head]))) {
    return new Set();
  }
  const inlineSource = HOST_SHELL_INLINE_SOURCE_FLAGS.get(shellCommandBasename(tokens[head]));
  let options = true;
  for (let source = head + 1; source < tokens.length; source++) {
    const value = tokens[source];
    if (options && value === '--') {
      options = false;
      continue;
    }
                                                                              
                                                                                 
    if (options && inlineSource
      && (inlineSource.separated.has(value.toLowerCase()) || inlineSource.attached.test(value))) {
      return new Set();
    }
    if (options && value.startsWith('-')) continue;
    return new Set([source]);
  }
  return new Set();
}

                                                                          
                                                                           
                                                               
const HOST_SHELL_READ_ONLY_PATH_TOOLS = new Set([
  'ls', 'dir', 'tree', 'stat', 'file', 'du', 'wc', 'head', 'tail',
  'cat', 'type', 'more', 'less',
  'grep', 'egrep', 'fgrep', 'rg', 'ripgrep', 'findstr',
  'get-childitem', 'gci', 'get-item', 'gi', 'get-content', 'gc', 'test-path',
]);

function hostShellReadOnlyOperandIndexes(tokens: readonly string[]): Set<number> {
  let head = 0;
  while (head < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[head])) head++;
  if (head >= tokens.length || !HOST_SHELL_READ_ONLY_PATH_TOOLS.has(shellCommandBasename(tokens[head]))) {
    return new Set();
  }
  return new Set(tokens.map((_value, index) => index).filter((index) => index > head));
}

   
                                                                          
                                                                             
                                                                           
                                                                        
                                          
   
function explicitHostShellPathCandidatesDetailed(
  command: string,
  shellKind?: 'bash' | 'cmd' | 'powershell',
): HostShellExplicitPathCandidate[] {
  const found = new Map<string, boolean>();
  const switchOwners = new Map<string, string>();
                                                                          
                                                                            
  command = maskNonExecutingHeredocBodies(command);
                                                                            
                                                                          
                                                                            
                                                                              
                                                                              
                                                  
  const tokens: string[] = [];
  const tokenGroups: number[] = [];
  const redirectTargetTokens: boolean[] = [];
  let group = 0;
  let token = '';
  let quote = '';
  let nextTokenIsRedirectTarget = false;
  let tokenIsRedirectTarget = false;
  const source = String(command || '');
  const appendToToken = (value: string) => {
    if (!token) {
      tokenIsRedirectTarget = nextTokenIsRedirectTarget;
      nextTokenIsRedirectTarget = false;
    }
    token += value;
  };
  const flush = () => {
    const value = token.trim();
    if (value) {
      tokens.push(value);
      tokenGroups.push(group);
      redirectTargetTokens.push(tokenIsRedirectTarget);
    }
    token = '';
    tokenIsRedirectTarget = false;
  };
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === quote) {
        quote = '';
      } else if (ch === '\\' && source[i + 1] === quote) {
        appendToToken(source[++i]);
      } else {
        appendToToken(ch);
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      flush();
      continue;
    }
    if (ch === '<' || ch === '>') {
      flush();
      nextTokenIsRedirectTarget = true;
      continue;
    }
    if (/[;|&()]/.test(ch)) {
      flush();
      if (!(ch === '&' && nextTokenIsRedirectTarget)) nextTokenIsRedirectTarget = false;
      group++;
      continue;
    }
    appendToToken(ch);
  }
  flush();

  const addFromToken = (
    value: string,
    regexOperand: boolean,
    redirectTarget: boolean,
    switchOwner: string,
    readSkillSource: boolean,
  ) => {
    const trimmed = value.trim();
                                                                              
                                                                                
    if (trimmed === '/' || trimmed === '\\') return;
                                                                               
                                                                                 
                                                                               
                                                                            
    if (!redirectTarget && isHostShellWindowsSwitchToken(trimmed, switchOwner)) return;
                                                                              
                                                                           
    if (isHostShellNonPathToken(value)) return;
                                                                                 
                                                                            
                                                                         
    if (regexOperand && hasEmbeddedHostShellDeviceToken(value)) return;
    const starts: number[] = [];
    const addStarts = (re: RegExp, offset = 0) => {
      let match: RegExpExecArray | null;
      while ((match = re.exec(value))) starts.push(match.index + offset);
    };
    {
                                                                                  
                                                                             
                                                                              
                                                                              
      const driveRe = /[A-Za-z]:[\\/]/g;
      let driveMatch: RegExpExecArray | null;
      while ((driveMatch = driveRe.exec(value))) {
        const previous = driveMatch.index > 0 ? value[driveMatch.index - 1] : '';
        const prefixedByWord = /[A-Za-z0-9]/.test(previous);
        const schemeSplinter = /[+.-]/.test(previous)
          && value[driveMatch.index + 2] === '/'
          && value[driveMatch.index + 3] === '/';
        if (!prefixedByWord && !schemeSplinter) starts.push(driveMatch.index);
      }
    }
    addStarts(/\\\\(?=[^\\/])/g);
    let relativeMatch: RegExpExecArray | null;
    const relativeRe = /(?:^|[=(:,])((?:\.\.[\\/])+)/g;
    while ((relativeMatch = relativeRe.exec(value))) {
      starts.push(relativeMatch.index + relativeMatch[0].lastIndexOf(relativeMatch[1]));
    }
    if (process.platform !== 'win32' || shellKind === 'bash') {
      const posixRe = /(?:^|[=(:,])(\/(?![/?]))/g;
      let posixMatch: RegExpExecArray | null;
      while ((posixMatch = posixRe.exec(value))) {
        starts.push(posixMatch.index + posixMatch[0].lastIndexOf(posixMatch[1]));
      }
    }

    for (let start of [...new Set(starts)].sort((a, b) => a - b)) {
      let raw = value.slice(start);
      const prefix = value.slice(0, start);
                                                                           
                                                                             
                                                                          
      if (prefix && !/^(?:--?[\w.-]+=)?$/.test(prefix)) {
        raw = raw.split(/['"`;|&)\]}]/, 1)[0];
      }
      raw = raw.trim().replace(/[,]+$/, '');
                                                                               
                                                              
      if (raw && !isHostShellNonPathToken(raw)) {
        const existing = found.get(raw);
                                                                                
                                                                                
        found.set(raw, existing === undefined ? readSkillSource : existing && readSkillSource);
        const existingOwner = switchOwners.get(raw);
        switchOwners.set(raw, existingOwner === undefined || existingOwner === switchOwner ? switchOwner : '');
      }
    }
  };
  for (const groupId of new Set(tokenGroups)) {
    const positions = tokenGroups
      .map((candidate, index) => candidate === groupId ? index : -1)
      .filter((index) => index >= 0);
    const commandPositions = positions.filter((index) => !redirectTargetTokens[index]);
    const commandTokens = commandPositions.map((index) => tokens[index]);
    const regexOperands = hostShellRegexOperandIndexes(commandTokens);
    const regexPositions = new Set([...regexOperands].map((index) => commandPositions[index]));
    const programTextOperands = hostShellProgramTextOperandIndexes(commandTokens);
    const programTextPositions = new Set(
      [...programTextOperands].map((index) => commandPositions[index]),
    );
    const executeSourceOperands = hostShellExecuteSourceOperandIndexes(commandTokens);
    const executeSourcePositions = new Set(
      [...executeSourceOperands].map((index) => commandPositions[index]),
    );
    const readOnlyOperands = hostShellReadOnlyOperandIndexes(commandTokens);
    const readOnlyPositions = new Set(
      [...readOnlyOperands].map((index) => commandPositions[index]),
    );
    const windowsSwitchPayloads = hostShellWindowsSwitchPayloads(commandTokens);
    const windowsSwitchPositions = new Map(
      [...windowsSwitchPayloads].map(([index, payload]) => [commandPositions[index], payload]),
    );
                                                                            
                                                                           
                                                                      
    let ownerHead = 0;
    while (
      ownerHead < commandTokens.length
      && /^[A-Za-z_][A-Za-z0-9_]*=/.test(commandTokens[ownerHead])
    ) ownerHead++;
    const switchOwner = ownerHead < commandTokens.length
      ? shellCommandBasename(commandTokens[ownerHead])
      : '';
    for (const index of positions) {
                                                                          
                                                                        
      if (programTextPositions.has(index) && !redirectTargetTokens[index]) continue;
      addFromToken(
        windowsSwitchPositions.get(index) ?? tokens[index],
        regexPositions.has(index),
        redirectTargetTokens[index],
        switchOwner,
        (executeSourcePositions.has(index) || readOnlyPositions.has(index))
          && !redirectTargetTokens[index],
      );
    }
  }
  return [...found].map(([raw, readSkillSource]) => ({
    raw,
    readSkillSource,
    switchOwner: switchOwners.get(raw) || '',
  }));
}

export function explicitHostShellPathCandidates(
  command: string,
  shellKind?: 'bash' | 'cmd' | 'powershell',
): string[] {
  return explicitHostShellPathCandidatesDetailed(command, shellKind).map((candidate) => candidate.raw);
}

   
                                                                               
                                                                               
                                                                               
                                                                          
                                                                            
                                                                             
  
                                                                             
                                                                             
                                                      
   
export function mapPosixShellPathToWindows(raw: string): string {
  if (process.platform !== 'win32') return raw;
  if (typeof raw !== 'string' || !raw.startsWith('/')) return raw;
  const drive = /^\/(?:mnt\/)?([A-Za-z])(?:\/(.*))?$/.exec(raw);
  if (drive) {
    return `${drive[1].toUpperCase()}:\\${String(drive[2] || '').replace(/\//g, '\\')}`;
  }
                                                                               
                                            
  const temp = /^\/tmp(?:\/(.*))?$/.exec(raw);
  if (temp) {
    const rest = String(temp[1] || '').replace(/\//g, '\\');
    return rest ? path.join(os.tmpdir(), rest) : os.tmpdir();
  }
  return raw;
}

function absoluteExplicitHostShellPath(
  raw: string,
  cwd: string,
  shellKind?: 'bash' | 'cmd' | 'powershell',
): string | null {
  let nativeRaw = raw;
  if (process.platform === 'win32' && shellKind === 'bash' && /^\//.test(nativeRaw)) {
                                                                               
                                                                                 
                                                                          
    const mapped = mapPosixShellPathToWindows(nativeRaw);
    if (mapped !== nativeRaw) {
      nativeRaw = mapped;
    } else if (/^\/Users(?:\/|$)/i.test(nativeRaw)) {
      const cwdDrive = path.parse(path.resolve(cwd)).root.match(/^([A-Za-z]):[\\/]$/);
      if (!cwdDrive) return null;
      nativeRaw = `${cwdDrive[1]}:${nativeRaw.replace(/\//g, '\\')}`;
    } else {
      return null;
    }
  }
  return path.isAbsolute(nativeRaw) ? path.resolve(nativeRaw) : path.resolve(cwd, nativeRaw);
}

function canonicalExplicitHostShellPath(
  raw: string,
  cwd: string,
  shellKind?: 'bash' | 'cmd' | 'powershell',
): string | null {
  const absolute = absoluteExplicitHostShellPath(raw, cwd, shellKind);
  if (!absolute) return null;
  let probe = absolute;
  const remainder: string[] = [];
  for (;;) {
    try {
      const real = strictRealpath(probe);
      return remainder.length ? path.join(real, ...remainder) : real;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') return null;
      const parent = path.dirname(probe);
      if (parent === probe) return null;
      remainder.unshift(path.basename(probe));
      probe = parent;
    }
  }
}

                                                                                        
export function validateHostShellExplicitPaths(
  command: string,
  cwd: string,
  opts: CanonicalMutationTargetOpts,
  shellKind?: 'bash' | 'cmd' | 'powershell',
): HostShellExplicitPathResult {
  const policy = freezeCanonicalMutationPolicy(opts);
  const liveRoots = validatedCanonicalMutationRoots(policy);
  if (!liveRoots.length) return { ok: false, reason: 'host shell workspace authority is unavailable or changed' };
  const liveSkillSourceRoots = validFrozenSkillSourceRoots(policy);
  const paths: Array<{ raw: string; canonicalPath: string }> = [];
  for (const candidate of explicitHostShellPathCandidatesDetailed(command, shellKind)) {
    const { raw } = candidate;
    const lexical = absoluteExplicitHostShellPath(raw, cwd, shellKind);
    const canonical = canonicalExplicitHostShellPath(raw, cwd, shellKind);
    if (!lexical || !canonical) {
      const looksLikeOwnedWindowsSwitch = process.platform === 'win32'
        && /^\/[A-Za-z][A-Za-z0-9:+?-]*$/.test(raw)
        && Boolean(candidate.switchOwner)
        && (candidate.switchOwner === 'cmd'
          || HOST_SHELL_WINDOWS_SWITCH_TOOLS.has(candidate.switchOwner)
          || Boolean(HOST_SHELL_WINDOWS_SLASH_SWITCHES[candidate.switchOwner]));
      if (looksLikeOwnedWindowsSwitch) {
        return {
          ok: false,
          reason: `unrecognized slash switch for ${candidate.switchOwner}: ${raw}`,
          raw,
        };
      }
      return { ok: false, reason: 'path-resolution fence: explicit path could not be canonicalized', raw };
    }
    const hardFence = classifyOperatorPathFence(lexical);
    if (hardFence) return { ok: false, reason: hardFence.reason, raw };
    const insideOperatorRoot = liveRoots.some((root) => canonicalContains(canonical, root));
    if (!insideOperatorRoot) {
      const allowedSkillSource = /* SKILL_READ_EXECUTE_SOURCE_ALLOWANCE */
        candidate.readSkillSource
        && liveSkillSourceRoots.some((root) => canonicalContains(canonical, root));
      if (allowedSkillSource) {
                                                                                 
                                                                               
                                                                               
        continue;
      }
      return {
        ok: false,
        reason: 'operator-owned-root fence: path is outside the OS user profile, session workspace, and configured trusted folders',
        raw,
      };
    }
                                                                           
                                                                            
                                                                            
                                                    
    if (!liveRoots.some((root) => comparePath(canonical) === comparePath(root))) {
      const resolved = resolveCanonicalMutationTarget(canonical, policy);
      if (resolved.ok === false) return { ok: false, reason: resolved.reason, raw };
      paths.push({ raw, canonicalPath: resolved.canonicalPath });
    } else {
      paths.push({ raw, canonicalPath: canonical });
    }
  }
  return { ok: true, paths };
}

export interface SecureWriteFileOptions {
                                                                    
  mustCreate?: boolean;
                                                                             
  captureBeforeBytes?: number;
}

export interface SecureWriteFileResult {
  canonicalPath: string;
  existed: boolean;
  before: Buffer | null;
}

export interface SecureEditTextResult {
  canonicalPath: string;
  before: string;
  after: string;
}

export interface SecureDeleteResult {
  canonicalPath: string;
  existed: boolean;
  before: Buffer | null;
}

export interface SecureDeleteOptions {
                                                                                 
  captureBeforeBytes?: number;
                                                                                 
  requireFile?: boolean;
}

interface BoundMutationTarget {
  canonicalPath: string;
  fdStat: fs.BigIntStats;
  pathStat: fs.BigIntStats;
}

interface StagedMutationTarget extends BoundMutationTarget {
  fd: number;
  sourcePath: string;
  stagePath: string;
  rollbackBackup: BoundFileBackup | null;
}

function mutationFailure(reason: string): Error {
  return new Error(`secure mutation denied: ${reason}`);
}

function sameFileIdentity(a: fs.BigIntStats, b: fs.BigIntStats): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

function lstatOrNull(p: string): fs.Stats | null {
  try {
    return fs.lstatSync(p);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
}

function assertNotHardlink(stat: fs.BigIntStats): void {
  if (stat.isFile() && stat.nlink > 1n) {
    throw mutationFailure('opened mutation target is a hardlink');
  }
}

                                                                                  
function validateOpenedMutationTarget(
  fd: number,
  rawPath: string,
  opts: CanonicalMutationTargetOpts,
  allowTrustedRoot = false,
): BoundMutationTarget {
  const resolved = resolveCanonicalMutationTarget(rawPath, opts, allowTrustedRoot);
  if (resolved.ok === false) throw mutationFailure(resolved.reason);
  const fdStat = fs.fstatSync(fd, { bigint: true });
  const pathStat = fs.statSync(resolved.canonicalPath, { bigint: true });
  assertNotHardlink(fdStat);
  assertNotHardlink(pathStat);
  if (!sameFileIdentity(fdStat, pathStat)) {
    throw mutationFailure('opened handle no longer matches the canonical pathname generation');
  }
  return { canonicalPath: resolved.canonicalPath, fdStat, pathStat };
}

function uniqueStagePath(targetPath: string, purpose: string): string {
  const token = crypto.randomBytes(16).toString('hex');
  return path.join(path.dirname(targetPath), `.apex-${purpose}-${process.pid}-${token}.tmp`);
}

function writeBoundFile(fd: number, content: string | Buffer): void {
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  fs.ftruncateSync(fd, 0);
  let offset = 0;
  while (offset < bytes.length) {
    offset += fs.writeSync(fd, bytes, offset, bytes.length - offset, offset);
  }
  fs.ftruncateSync(fd, bytes.length);
  fs.fsyncSync(fd);
}

interface BoundFileBackup {
  fd: number;
  path: string;
  identity: fs.BigIntStats;
  size: number;
}

function copyBoundFileContents(sourceFd: number, destinationFd: number, size: number): void {
  const buffer = Buffer.allocUnsafe(256 * 1024);
  let position = 0;
  fs.ftruncateSync(destinationFd, 0);
  while (position < size) {
    const wanted = Math.min(buffer.length, size - position);
    const read = fs.readSync(sourceFd, buffer, 0, wanted, position);
    if (read <= 0) throw mutationFailure('unexpected end of file while snapshotting mutation target');
    let written = 0;
    while (written < read) {
      written += fs.writeSync(destinationFd, buffer, written, read - written, position + written);
    }
    position += read;
  }
  fs.ftruncateSync(destinationFd, size);
  fs.fsyncSync(destinationFd);
}

function createBoundFileBackup(
  sourceFd: number,
  targetPath: string,
  targetSize: bigint,
  opts: CanonicalMutationTargetOpts,
): BoundFileBackup {
  if (targetSize > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw mutationFailure('mutation target is too large for a safe rollback snapshot');
  }
  const backupPath = uniqueStagePath(targetPath, 'backup');
  const backupTarget = resolveCanonicalMutationTarget(backupPath, opts);
  if (backupTarget.ok === false) throw mutationFailure(backupTarget.reason);
  if (lstatOrNull(backupTarget.canonicalPath)) throw mutationFailure('rollback stage already exists');
  const fd = fs.openSync(backupTarget.canonicalPath, 'wx+', 0o600);
  const identity = fs.fstatSync(fd, { bigint: true });
  try {
    validateOpenedMutationTarget(fd, backupTarget.canonicalPath, opts);
    copyBoundFileContents(sourceFd, fd, Number(targetSize));
    validateOpenedMutationTarget(fd, backupTarget.canonicalPath, opts);
    return { fd, path: backupTarget.canonicalPath, identity, size: Number(targetSize) };
  } catch (error) {
    try { fs.closeSync(fd); } catch {}
    cleanupBoundStage(backupTarget.canonicalPath, identity);
    throw error;
  }
}

function restoreBoundFileFromBackup(targetFd: number, backup: BoundFileBackup): void {
  copyBoundFileContents(backup.fd, targetFd, backup.size);
}

function disposeBoundFileBackup(backup: BoundFileBackup): void {
  try { fs.closeSync(backup.fd); } catch {}
  cleanupBoundStage(backup.path, backup.identity);
}

                                                                                
function createFileCopyFromBoundSource(
  rawTarget: string,
  sourceFd: number,
  sourceSize: number,
  opts: CanonicalMutationTargetOpts,
): string {
  const initial = resolveCanonicalMutationTarget(rawTarget, opts);
  if (initial.ok === false) throw mutationFailure(initial.reason);
  if (lstatOrNull(initial.canonicalPath)) throw mutationFailure('rollback target already exists');
  const canonicalTarget = ensureMutationParentDirectory(initial.canonicalPath, opts);
  const stagePath = uniqueStagePath(canonicalTarget, 'restore');
  const stage = resolveCanonicalMutationTarget(stagePath, opts);
  if (stage.ok === false) throw mutationFailure(stage.reason);
  if (lstatOrNull(stage.canonicalPath)) throw mutationFailure('rollback copy stage already exists');
  const fd = fs.openSync(stage.canonicalPath, 'wx+', 0o600);
  const stageIdentity = fs.fstatSync(fd, { bigint: true });
  let committedPath = '';
  let committedIdentity: fs.BigIntStats | null = null;
  try {
    const opened = validateOpenedMutationTarget(fd, stage.canonicalPath, opts);
    copyBoundFileContents(sourceFd, fd, sourceSize);
    validateOpenedMutationTarget(fd, opened.canonicalPath, opts);
    const destination = resolveCanonicalMutationTarget(canonicalTarget, opts);
    if (destination.ok === false) throw mutationFailure(destination.reason);
    if (lstatOrNull(destination.canonicalPath)) throw mutationFailure('rollback target appeared concurrently');
    fs.linkSync(opened.canonicalPath, destination.canonicalPath);
    committedPath = destination.canonicalPath;
    committedIdentity = fs.statSync(committedPath, { bigint: true });
    const liveStage = fs.statSync(opened.canonicalPath, { bigint: true });
    const liveFd = fs.fstatSync(fd, { bigint: true });
    if (!sameFileIdentity(liveFd, committedIdentity) || !sameFileIdentity(liveFd, liveStage)) {
      throw mutationFailure('exclusive rollback publication changed generation');
    }
    fs.unlinkSync(opened.canonicalPath);
    return validateOpenedMutationTarget(fd, committedPath, opts).canonicalPath;
  } catch (error) {
    if (committedPath && committedIdentity) cleanupBoundStage(committedPath, committedIdentity);
    cleanupBoundStage(stage.canonicalPath, stageIdentity);
    throw error;
  } finally {
    try { fs.closeSync(fd); } catch {}
  }
}

function pathMatchesIdentity(p: string, expected: fs.BigIntStats): boolean {
  try {
    return sameFileIdentity(fs.statSync(p, { bigint: true }), expected);
  } catch {
    return false;
  }
}

function cleanupBoundStage(p: string, expected: fs.BigIntStats): boolean {
  if (!pathMatchesIdentity(p, expected)) return false;
  try {
    fs.unlinkSync(p);
    return true;
  } catch {
    return false;
  }
}

function cleanupBoundDirectory(p: string, expected: fs.BigIntStats): boolean {
  if (!pathMatchesIdentity(p, expected)) return false;
  try {
    fs.rmdirSync(p);
    return true;
  } catch {
    return false;
  }
}

function moveDirectoryNoReplace(sourcePath: string, destinationPath: string): void {
  if (process.platform !== 'win32') {
                                                                           
                                                                               
                                                                              
                                                  
    throw mutationFailure('atomic no-replace directory move is unavailable on this platform');
  }
  const powershell = path.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  const payload = Buffer.from(JSON.stringify([sourcePath, destinationPath]), 'utf8').toString('base64');
  const script = [
    "$ErrorActionPreference='Stop'",
    `$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${payload}'))|ConvertFrom-Json`,
    '[IO.Directory]::Move([string]$p[0],[string]$p[1])',
  ].join(';');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  try {
    execFileSync(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      windowsHide: true,
      stdio: 'pipe',
      timeout: 15_000,
    });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code || 'move failed';
    throw mutationFailure(`atomic directory move failed (${code})`);
  }
}

function moveFileNoReplace(sourcePath: string, destinationPath: string): void {
  const sourceIdentity = fs.statSync(sourcePath, { bigint: true });
  fs.linkSync(sourcePath, destinationPath);
  const destinationIdentity = fs.statSync(destinationPath, { bigint: true });
  if (!sameFileIdentity(sourceIdentity, destinationIdentity)) {
    cleanupBoundStage(destinationPath, destinationIdentity);
    throw mutationFailure('exclusive file move changed generation');
  }
  try {
    fs.unlinkSync(sourcePath);
  } catch (error) {
    cleanupBoundStage(destinationPath, destinationIdentity);
    throw error;
  }
}

function restoreStagedTarget(
  staged: StagedMutationTarget,
  opts: CanonicalMutationTargetOpts,
): boolean {
  try {
    validateOpenedMutationTarget(staged.fd, staged.stagePath, opts);
    const source = resolveCanonicalMutationTarget(staged.sourcePath, opts);
    if (source.ok === false || lstatOrNull(source.canonicalPath)) return false;
    if (staged.fdStat.isFile()) {
                                                                               
                                                 
      fs.linkSync(staged.stagePath, source.canonicalPath);
      const sourceIdentity = fs.statSync(source.canonicalPath, { bigint: true });
      const stageIdentity = fs.statSync(staged.stagePath, { bigint: true });
      if (!sameFileIdentity(staged.fdStat, sourceIdentity) || !sameFileIdentity(staged.fdStat, stageIdentity)) {
        cleanupBoundStage(source.canonicalPath, sourceIdentity);
        return false;
      }
      fs.unlinkSync(staged.stagePath);
    } else {
      moveDirectoryNoReplace(staged.stagePath, source.canonicalPath);
    }
    validateOpenedMutationTarget(staged.fd, source.canonicalPath, opts);
    return true;
  } catch {
                                                                               
                                                                                
                                                                             
                                         
    if (!staged.rollbackBackup) return false;
    try {
      const source = resolveCanonicalMutationTarget(staged.sourcePath, opts);
      if (source.ok === false || lstatOrNull(source.canonicalPath)) return false;
      validateOpenedMutationTarget(
        staged.rollbackBackup.fd,
        staged.rollbackBackup.path,
        opts,
      );
      createFileCopyFromBoundSource(
        source.canonicalPath,
        staged.rollbackBackup.fd,
        staged.rollbackBackup.size,
        opts,
      );
      cleanupBoundStage(staged.stagePath, staged.fdStat);
      return true;
    } catch {
      return false;
    }
  }
}

   
                                                                               
                                                                               
                                                          
   
function stageExistingMutationTarget(
  rawPath: string,
  opts: CanonicalMutationTargetOpts,
  purpose: string,
): StagedMutationTarget {
  const initial = resolveCanonicalMutationTarget(rawPath, opts);
  if (initial.ok === false) throw mutationFailure(initial.reason);
  if (!lstatOrNull(initial.canonicalPath)) throw mutationFailure('mutation source does not exist');
  const fd = fs.openSync(initial.canonicalPath, 'r');
  let rollbackBackup: BoundFileBackup | null = null;
  let openedForRollback: BoundMutationTarget | null = null;
  let stageForRollback = '';
  try {
    const opened = validateOpenedMutationTarget(fd, initial.canonicalPath, opts);
    openedForRollback = opened;
    if (opened.fdStat.isFile()) {
      rollbackBackup = createBoundFileBackup(fd, opened.canonicalPath, opened.fdStat.size, opts);
      validateOpenedMutationTarget(fd, opened.canonicalPath, opts);
    }
    const stagePath = uniqueStagePath(opened.canonicalPath, purpose);
    const stageCheck = resolveCanonicalMutationTarget(stagePath, opts);
    if (stageCheck.ok === false) {
      throw mutationFailure(stageCheck.reason);
    }
    if (lstatOrNull(stageCheck.canonicalPath)) {
      throw mutationFailure('mutation stage already exists');
    }
    stageForRollback = stageCheck.canonicalPath;
    validateOpenedMutationTarget(fd, opened.canonicalPath, opts);
    if (opened.fdStat.isFile()) {
      fs.linkSync(opened.canonicalPath, stageCheck.canonicalPath);
      const sourceIdentity = fs.statSync(opened.canonicalPath, { bigint: true });
      const stageIdentity = fs.statSync(stageCheck.canonicalPath, { bigint: true });
      const fdIdentity = fs.fstatSync(fd, { bigint: true });
      if (!sameFileIdentity(fdIdentity, sourceIdentity) || !sameFileIdentity(fdIdentity, stageIdentity)) {
        cleanupBoundStage(stageCheck.canonicalPath, stageIdentity);
        throw mutationFailure('exclusive mutation staging changed file generation');
      }
      try {
        fs.unlinkSync(opened.canonicalPath);
      } catch (error) {
        cleanupBoundStage(stageCheck.canonicalPath, stageIdentity);
        throw error;
      }
    } else if (opened.fdStat.isDirectory()) {
      moveDirectoryNoReplace(opened.canonicalPath, stageCheck.canonicalPath);
    } else {
      throw mutationFailure('mutation source is not a regular file or directory');
    }
    try {
      const staged = validateOpenedMutationTarget(fd, stageCheck.canonicalPath, opts);
      return {
        ...staged,
        fd,
        sourcePath: opened.canonicalPath,
        stagePath: staged.canonicalPath,
        rollbackBackup,
      };
    } catch (error) {
                                                                              
                                                                              
                                                       
      throw error;
    }
  } catch (error) {
    if (rollbackBackup && openedForRollback && !lstatOrNull(openedForRollback.canonicalPath)) {
      try {
        validateOpenedMutationTarget(rollbackBackup.fd, rollbackBackup.path, opts);
        createFileCopyFromBoundSource(
          openedForRollback.canonicalPath,
          rollbackBackup.fd,
          rollbackBackup.size,
          opts,
        );
        if (stageForRollback) cleanupBoundStage(stageForRollback, openedForRollback.fdStat);
      } catch {}
    }
    if (rollbackBackup) disposeBoundFileBackup(rollbackBackup);
    try { fs.closeSync(fd); } catch {}
    throw error;
  }
}

                                                                                
function ensureMutationParentDirectory(
  canonicalTarget: string,
  opts: CanonicalMutationTargetOpts,
): string {
  const initial = resolveCanonicalMutationTarget(canonicalTarget, opts);
  if (initial.ok === false) throw mutationFailure(initial.reason);

  const missing: string[] = [];
  let probe = path.dirname(initial.canonicalPath);
  for (;;) {
    const existing = lstatOrNull(probe);
    if (existing) {
      if (!existing.isDirectory() && !existing.isSymbolicLink()) {
        throw mutationFailure('existing creation parent is not a directory');
      }
      break;
    }
    const parent = path.dirname(probe);
    if (parent === probe) throw mutationFailure('no existing creation parent');
    missing.unshift(path.basename(probe));
    probe = parent;
  }

  let currentParent = strictRealpath(probe);
  if (!fs.statSync(currentParent).isDirectory()) {
    throw mutationFailure('existing creation parent is not a directory');
  }

  for (const segment of missing) {
    const parentFd = fs.openSync(currentParent, 'r');
    let childFd: number | null = null;
    let createdIdentity: fs.BigIntStats | null = null;
    let createdPath = '';
    try {
      const boundParent = validateOpenedMutationTarget(parentFd, currentParent, opts, true);
      const desiredPath = path.join(boundParent.canonicalPath, segment);
      const desired = resolveCanonicalMutationTarget(desiredPath, opts);
      if (desired.ok === false) throw mutationFailure(desired.reason);
      if (lstatOrNull(desired.canonicalPath)) {
        throw mutationFailure('creation parent appeared concurrently');
      }
                                                                             
                                                                               
      fs.mkdirSync(desired.canonicalPath, { mode: 0o700 });
      createdPath = desired.canonicalPath;
      childFd = fs.openSync(createdPath, 'r');
      createdIdentity = fs.fstatSync(childFd, { bigint: true });
      const committed = validateOpenedMutationTarget(childFd, createdPath, opts);
      validateOpenedMutationTarget(parentFd, boundParent.canonicalPath, opts, true);
      currentParent = committed.canonicalPath;
      createdPath = '';
    } catch (error) {
      if (createdIdentity && createdPath) cleanupBoundDirectory(createdPath, createdIdentity);
      throw error;
    } finally {
      if (childFd !== null) {
        try { fs.closeSync(childFd); } catch {}
      }
      try { fs.closeSync(parentFd); } catch {}
    }
  }

  const finalTarget = resolveCanonicalMutationTarget(initial.canonicalPath, opts);
  if (finalTarget.ok === false) throw mutationFailure(finalTarget.reason);
  if (!fs.statSync(path.dirname(finalTarget.canonicalPath)).isDirectory()) {
    throw mutationFailure('creation parent is not a directory');
  }
  return finalTarget.canonicalPath;
}

                                                                         
export function secureEnsureDirectory(
  rawDirectory: string,
  opts: CanonicalMutationTargetOpts,
): string {
  const initial = resolveCanonicalMutationTarget(rawDirectory, opts);
  if (initial.ok === false) throw mutationFailure(initial.reason);
  if (lstatOrNull(initial.canonicalPath)) {
    if (!fs.statSync(initial.canonicalPath).isDirectory()) {
      throw mutationFailure('directory target is not a directory');
    }
    return initial.canonicalPath;
  }
  const probe = path.join(initial.canonicalPath, '.apex-directory-probe');
  const preparedProbe = ensureMutationParentDirectory(probe, opts);
  const createdDirectory = path.dirname(preparedProbe);
  const committed = resolveCanonicalMutationTarget(createdDirectory, opts);
  if (committed.ok === false) throw mutationFailure(committed.reason);
  if (!fs.statSync(committed.canonicalPath).isDirectory()) {
    throw mutationFailure('created directory target is not a directory');
  }
  return committed.canonicalPath;
}

function createFileFromStage(
  canonicalTarget: string,
  content: string | Buffer,
  opts: CanonicalMutationTargetOpts,
): SecureWriteFileResult {
  canonicalTarget = ensureMutationParentDirectory(canonicalTarget, opts);
  const stagePath = uniqueStagePath(canonicalTarget, 'create');
  const stageCheck = resolveCanonicalMutationTarget(stagePath, opts);
  if (stageCheck.ok === false) {
    throw mutationFailure(stageCheck.reason);
  }
  if (lstatOrNull(stageCheck.canonicalPath)) {
    throw mutationFailure('creation stage already exists');
  }
  const fd = fs.openSync(stageCheck.canonicalPath, 'wx+', 0o600);
  const createdIdentity = fs.fstatSync(fd, { bigint: true });
  let opened: BoundMutationTarget | null = null;
  let committedPath = '';
  let committedIdentity: fs.BigIntStats | null = null;
  try {
    opened = validateOpenedMutationTarget(fd, stageCheck.canonicalPath, opts);
    writeBoundFile(fd, content);
    validateOpenedMutationTarget(fd, opened.canonicalPath, opts);

    const finalCheck = resolveCanonicalMutationTarget(canonicalTarget, opts);
    if (finalCheck.ok === false) throw mutationFailure(finalCheck.reason);
    if (comparePath(finalCheck.canonicalPath) !== comparePath(canonicalTarget)) {
      throw mutationFailure('creation parent generation changed');
    }
    if (lstatOrNull(finalCheck.canonicalPath)) throw mutationFailure('creation target now exists');

                                                                              
                                                                        
    fs.linkSync(opened.canonicalPath, finalCheck.canonicalPath);
    committedPath = finalCheck.canonicalPath;
    committedIdentity = fs.statSync(committedPath, { bigint: true });
    const stageIdentity = fs.statSync(opened.canonicalPath, { bigint: true });
    const fdIdentity = fs.fstatSync(fd, { bigint: true });
    if (!sameFileIdentity(fdIdentity, committedIdentity) || !sameFileIdentity(fdIdentity, stageIdentity)) {
      throw mutationFailure('exclusive creation publication changed file generation');
    }
    fs.unlinkSync(opened.canonicalPath);
    const committed = validateOpenedMutationTarget(fd, committedPath, opts);
    return { canonicalPath: committed.canonicalPath, existed: false, before: null };
  } catch (error) {
    const expected = opened?.fdStat || createdIdentity;
    try { writeBoundFile(fd, Buffer.alloc(0)); } catch {}
    if (committedPath && committedIdentity) cleanupBoundStage(committedPath, committedIdentity);
    cleanupBoundStage(opened?.canonicalPath || stageCheck.canonicalPath, expected);
    throw error;
  } finally {
    try { fs.closeSync(fd); } catch {}
  }
}

   
                                                                          
                                                                           
                                                                             
                                                  
   
export function secureWriteFile(
  rawPath: string,
  content: string | Buffer,
  opts: CanonicalMutationTargetOpts,
  writeOpts: SecureWriteFileOptions = {},
): SecureWriteFileResult {
  const initial = resolveCanonicalMutationTarget(rawPath, opts);
  if (initial.ok === false) throw mutationFailure(initial.reason);
  const existing = lstatOrNull(initial.canonicalPath);
  if (!existing) return createFileFromStage(initial.canonicalPath, content, opts);
  if (writeOpts.mustCreate) throw mutationFailure('creation target already exists');
  if (!existing.isFile()) throw mutationFailure('mutation target is not a file');

  const fd = fs.openSync(initial.canonicalPath, 'r+');
  try {
    const opened = validateOpenedMutationTarget(fd, initial.canonicalPath, opts);
    if (!opened.fdStat.isFile()) throw mutationFailure('opened mutation target is not a file');
    const backup = createBoundFileBackup(fd, opened.canonicalPath, opened.fdStat.size, opts);
    try {
      const cap = Number.isFinite(writeOpts.captureBeforeBytes)
        ? Math.max(0, Number(writeOpts.captureBeforeBytes))
        : 0;
      const before = cap > 0 && opened.fdStat.size <= BigInt(Math.floor(cap))
        ? fs.readFileSync(fd)
        : null;
                                                                           
                                                                             
      validateOpenedMutationTarget(fd, opened.canonicalPath, opts);
      try {
        writeBoundFile(fd, content);
        const committed = validateOpenedMutationTarget(fd, opened.canonicalPath, opts);
        return { canonicalPath: committed.canonicalPath, existed: true, before };
      } catch (error) {
        try {
          restoreBoundFileFromBackup(fd, backup);
        } catch (rollbackError) {
          throw new AggregateError([error, rollbackError], 'secure mutation failed and rollback could not restore the opened generation');
        }
        throw error;
      }
    } finally {
      disposeBoundFileBackup(backup);
    }
  } finally {
    fs.closeSync(fd);
  }
}

                                                                                     
export function secureEditTextFile(
  rawPath: string,
  opts: CanonicalMutationTargetOpts,
  maxBytes: number,
  transform: (before: string) => string,
): SecureEditTextResult {
  const initial = resolveCanonicalMutationTarget(rawPath, opts);
  if (initial.ok === false) throw mutationFailure(initial.reason);
  if (!lstatOrNull(initial.canonicalPath)?.isFile()) throw mutationFailure('edit target is not a file');
  const fd = fs.openSync(initial.canonicalPath, 'r+');
  let fdOpen = true;
  try {
    const opened = validateOpenedMutationTarget(fd, initial.canonicalPath, opts);
    if (!opened.fdStat.isFile()) throw mutationFailure('opened edit target is not a file');
    if (opened.fdStat.size > BigInt(Math.max(0, Math.floor(maxBytes)))) {
      throw mutationFailure(`file too large for edit (${opened.fdStat.size} bytes > ${maxBytes})`);
    }
    const beforeBytes = fs.readFileSync(fd);
    const before = beforeBytes.toString('utf8');
    const after = transform(before);

                                                                            
                                                                               
                                    
    validateOpenedMutationTarget(fd, opened.canonicalPath, opts);
    const stagePath = uniqueStagePath(opened.canonicalPath, 'edit');
    const stageCheck = resolveCanonicalMutationTarget(stagePath, opts);
    if (stageCheck.ok === false) throw mutationFailure(stageCheck.reason);
    if (lstatOrNull(stageCheck.canonicalPath)) throw mutationFailure('edit stage already exists');

    let stageFd: number | null = null;
    let stageIdentity: fs.BigIntStats | null = null;
    let published = false;
    try {
      stageFd = fs.openSync(stageCheck.canonicalPath, 'wx+', 0o600);
      stageIdentity = fs.fstatSync(stageFd, { bigint: true });
      const staged = validateOpenedMutationTarget(stageFd, stageCheck.canonicalPath, opts);
      fs.fchmodSync(stageFd, Number(opened.fdStat.mode & 0o7777n));
      writeBoundFile(stageFd, after);
      validateOpenedMutationTarget(stageFd, staged.canonicalPath, opts);

                                                                          
                                                                     
      const targetCheck = resolveCanonicalMutationTarget(opened.canonicalPath, opts);
      if (targetCheck.ok === false) throw mutationFailure(targetCheck.reason);
      if (comparePath(targetCheck.canonicalPath) !== comparePath(opened.canonicalPath)) {
        throw mutationFailure('edit target parent generation changed');
      }
      validateOpenedMutationTarget(fd, targetCheck.canonicalPath, opts);
                                                                          
                                                                            
                                                                              
                                                 
      fs.closeSync(fd);
      fdOpen = false;
      fs.renameSync(stagePath, targetCheck.canonicalPath);
      published = true;
      return { canonicalPath: targetCheck.canonicalPath, before, after };
    } finally {
      if (stageFd !== null) { try { fs.closeSync(stageFd); } catch {} }
      if (!published) {
        if (stageIdentity) cleanupBoundStage(stagePath, stageIdentity);
        else { try { fs.unlinkSync(stagePath); } catch {} }
      }
    }
  } finally {
    if (fdOpen) fs.closeSync(fd);
  }
}

/** Delete through a validated same-directory quarantine generation. */
export function secureDeletePath(
  rawPath: string,
  opts: CanonicalMutationTargetOpts,
  deleteOpts: SecureDeleteOptions = {},
): SecureDeleteResult {
  const initial = resolveCanonicalMutationTarget(rawPath, opts);
  if (initial.ok === false) throw mutationFailure(initial.reason);
  if (!lstatOrNull(initial.canonicalPath)) {
    return { canonicalPath: initial.canonicalPath, existed: false, before: null };
  }
  const staged = stageExistingMutationTarget(initial.canonicalPath, opts, 'delete');
  try {
    const current = validateOpenedMutationTarget(staged.fd, staged.stagePath, opts);
    if (deleteOpts.requireFile && !current.fdStat.isFile()) {
      throw mutationFailure('delete target is not a file');
    }
    const cap = Number.isFinite(deleteOpts.captureBeforeBytes)
      ? Math.max(0, Number(deleteOpts.captureBeforeBytes))
      : 0;
    const before = current.fdStat.isFile() && cap > 0 && current.fdStat.size <= BigInt(Math.floor(cap))
      ? fs.readFileSync(staged.fd)
      : null;
    validateOpenedMutationTarget(staged.fd, staged.stagePath, opts);
    if (current.fdStat.isDirectory()) {
      fs.rmSync(current.canonicalPath, { recursive: true, force: true });
    } else {
      fs.unlinkSync(current.canonicalPath);
      const postDelete = fs.fstatSync(staged.fd, { bigint: true });
      if (postDelete.nlink !== 0n) {
        throw mutationFailure('deleted file generation retained an unexpected hardlink');
      }
    }
    return { canonicalPath: staged.sourcePath, existed: true, before };
  } catch (error) {
    restoreStagedTarget(staged, opts);
    throw error;
  } finally {
    fs.closeSync(staged.fd);
    if (staged.rollbackBackup) disposeBoundFileBackup(staged.rollbackBackup);
  }
}

                                                                              
export function secureRenamePath(
  rawSource: string,
  rawDestination: string,
  opts: CanonicalMutationTargetOpts,
): { sourcePath: string; destinationPath: string } {
  const source = resolveCanonicalMutationTarget(rawSource, opts);
  if (source.ok === false) throw mutationFailure(source.reason);
  const destination = resolveCanonicalMutationTarget(rawDestination, opts);
  if (destination.ok === false) throw mutationFailure(destination.reason);
  if (comparePath(path.dirname(source.canonicalPath)) !== comparePath(path.dirname(destination.canonicalPath))) {
    throw mutationFailure('rename destination must stay in the source directory');
  }
  const staged = stageExistingMutationTarget(source.canonicalPath, opts, 'rename');
  const filePublication = staged.fdStat.isFile();
  let committedPath = '';
  let committedIdentity: fs.BigIntStats | null = null;
  let linkedStageRemoved = false;
  try {
    const freshDestination = resolveCanonicalMutationTarget(destination.canonicalPath, opts);
    if (freshDestination.ok === false) throw mutationFailure(freshDestination.reason);
    if (lstatOrNull(freshDestination.canonicalPath)) throw mutationFailure('rename destination already exists');
    validateOpenedMutationTarget(staged.fd, staged.stagePath, opts);
    if (filePublication) {
      fs.linkSync(staged.stagePath, freshDestination.canonicalPath);
      committedPath = freshDestination.canonicalPath;
      committedIdentity = fs.statSync(committedPath, { bigint: true });
      const stageIdentity = fs.statSync(staged.stagePath, { bigint: true });
      const fdIdentity = fs.fstatSync(staged.fd, { bigint: true });
      if (!sameFileIdentity(fdIdentity, committedIdentity) || !sameFileIdentity(fdIdentity, stageIdentity)) {
        throw mutationFailure('exclusive rename publication changed file generation');
      }
      fs.unlinkSync(staged.stagePath);
      linkedStageRemoved = true;
    } else {
      moveDirectoryNoReplace(staged.stagePath, freshDestination.canonicalPath);
      committedPath = freshDestination.canonicalPath;
      committedIdentity = fs.statSync(committedPath, { bigint: true });
    }
    const committed = validateOpenedMutationTarget(staged.fd, committedPath, opts);
    return { sourcePath: staged.sourcePath, destinationPath: committed.canonicalPath };
  } catch (error) {
    if (committedPath) {
      if (filePublication) {
        if (linkedStageRemoved && pathMatchesIdentity(committedPath, staged.fdStat)) {
          try {
            const stage = resolveCanonicalMutationTarget(staged.stagePath, opts);
            if (stage.ok && !lstatOrNull(stage.canonicalPath)) {
              moveFileNoReplace(committedPath, stage.canonicalPath);
            }
          } catch {}
        } else if (committedIdentity) {
          cleanupBoundStage(committedPath, committedIdentity);
        }
      } else if (pathMatchesIdentity(committedPath, staged.fdStat)) {
        try {
          const stage = resolveCanonicalMutationTarget(staged.stagePath, opts);
          if (stage.ok && !lstatOrNull(stage.canonicalPath)) {
            moveDirectoryNoReplace(committedPath, stage.canonicalPath);
          }
        } catch {}
      }
    }
    restoreStagedTarget(staged, opts);
    throw error;
  } finally {
    fs.closeSync(staged.fd);
    if (staged.rollbackBackup) disposeBoundFileBackup(staged.rollbackBackup);
  }
}

   
                                                                           
                                                                           
                                                            
   
export function isPrivilegedRendererShellUrl(
  rawUrl: string,
  rendererEntryPath: string,
  viteDevServerUrl?: string,
): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const candidate = new URL(rawUrl);
    if (viteDevServerUrl) {
      const vite = new URL(viteDevServerUrl);
      if (vite.protocol !== 'http:' && vite.protocol !== 'https:') return false;
      if (candidate.protocol !== 'http:' && candidate.protocol !== 'https:') return false;
      return candidate.origin === vite.origin;
    }
    if (candidate.protocol !== 'file:') return false;
    const candidatePath = fileURLToPath(candidate);
    return comparePath(candidatePath) === comparePath(rendererEntryPath);
  } catch {
    return false;
  }
}

   
                                                                            
                                                                            
                                                                           
                                                                              
                                                            
   
export function canonicalizePath(p: string): string | null {
  if (typeof p !== 'string' || !p.trim() || p.includes('\0')) return null;
  try {
    const abs = path.resolve(p);
    const rest: string[] = [];
    let probe = abs;
    for (;;) {
      let exists = false;
      try { exists = fs.existsSync(probe); } catch { exists = false; }
      if (exists) break;
      const parent = path.dirname(probe);
      if (parent === probe) {
                                                                          
                                                
        return null;
      }
      rest.unshift(path.basename(probe));
      probe = parent;
    }
    let real = probe;
    try { real = fs.realpathSync(probe); } catch {                    }
    let out = rest.length ? path.join(real, ...rest) : real;
    if (process.platform === 'win32') out = out.toLowerCase();
    return out;
  } catch {
    return null;
  }
}

                                                                                 
export function pathIsWithin(childAbs: string, dirAbs: string): boolean {
  const c = canonicalizePath(childAbs);
  const d = canonicalizePath(dirAbs);
  if (!c || !d) return false;
  return c === d || c.startsWith(d + path.sep);
}

   
                                                                      
                                                                            
                                                                        
   
export function classifyPathScope(
  targetAbsPath: string,
  workspaceDir: string,
  opts?: PathScopeOpts,
): PathScopeResult {
  const target = canonicalizePath(targetAbsPath);
  if (!target) return { inScope: false, reason: 'unresolvable path (fail closed)' };
  const ws = canonicalizePath(workspaceDir);
  if (!ws) return { inScope: false, reason: 'unresolvable workspace dir (fail closed)' };
  if (target === ws || target.startsWith(ws + path.sep)) {
    return { inScope: true, reason: 'inside workspace' };
  }
  if (opts?.allowTemp !== false) {
    const tmp = canonicalizePath(os.tmpdir());
    if (tmp && (target === tmp || target.startsWith(tmp + path.sep))) {
      return { inScope: true, reason: 'inside OS temp dir' };
    }
  }
  for (const raw of opts?.allowDirs || []) {
    const dir = canonicalizePath(raw);
    if (dir && (target === dir || target.startsWith(dir + path.sep))) {
      return { inScope: true, reason: 'inside approved dir ' + dir };
    }
  }
  return { inScope: false, reason: 'outside workspace: ' + target };
}

   
                                                                             
                                                                            
                                                                         
   
const DISPOSABLE_WORKSPACE_TOP_LEVEL = new Set([
  '.apex-artifacts', '.cab-tmp', '.swarm', '.vite',
  'coverage', 'dist', 'dist-electron', 'electron-cache', 'out', 'staging',
]);
const DISPOSABLE_WORKSPACE_NESTED = [
  ['plugins', '.tmp'],
] as const;

   
                                                                               
                                                                             
                                                                  
   
export function isDisposableWorkspacePath(targetAbsPath: string, workspaceDir: string): boolean {
  const target = canonicalizePath(targetAbsPath);
  const ws = canonicalizePath(workspaceDir);
  if (!target || !ws || target === ws || !target.startsWith(ws + path.sep)) return false;
  const rel = path.relative(ws, target);
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return false;
  const parts = rel.split(path.sep).filter(Boolean);
  if (parts.length < 2) return false;                                                                  
  if (DISPOSABLE_WORKSPACE_TOP_LEVEL.has(parts[0].toLowerCase())) return true;
  return DISPOSABLE_WORKSPACE_NESTED.some((prefix) =>
    parts.length > prefix.length
      && prefix.every((segment, index) => parts[index].toLowerCase() === segment.toLowerCase()));
}

// ---------------------------------------------------------------------------
                                                                               
                                                                          
//              
// ---------------------------------------------------------------------------

const DESTRUCTIVE_CMDS = new Set(['rm', 'rmdir', 'del', 'rd', 'erase', 'mv', 'move', 'unlink', 'shred', 'remove-item', 'ri']);

   
                                                                              
                                                                               
                                                                                
                                                                           
                                                                                
                                                                         
   
const INPLACE_CAPABLE_EDITORS = new Set(['sed', 'gsed', 'ssed', 'perl', 'ruby']);
                                                                               
const AWK_FAMILY = new Set(['awk', 'gawk', 'mawk', 'nawk', 'busybox-awk']);

                                                                                      
const EDITOR_VALUE_FLAGS = new Set(['-e', '-f', '--expression', '--file', '-v', '--assign']);

   
                                                                               
                                                                            
                                              
   
function editorRunsInPlace(head: string, args: readonly string[]): boolean {
  if (AWK_FAMILY.has(head)) {
    for (let i = 0; i < args.length; i++) {
      const tok = args[i].replace(/^["']|["']$/g, '');
      if (/^-i(?:nplace)?$/.test(tok) && /^["']?inplace["']?$/.test(String(args[i + 1] || ''))) return true;
      if (/^-i\s*inplace$/.test(tok) || tok === '--in-place') return true;
      if (/^(?:-v\s*)?inplace=/.test(tok)) return true;
    }
    return false;
  }
  if (!INPLACE_CAPABLE_EDITORS.has(head)) return false;
  for (const rawTok of args) {
    const tok = rawTok.replace(/^["']|["']$/g, '');
    if (tok === '--') break;                                       
    if (tok === '--in-place' || tok.startsWith('--in-place=')) return true;
    if (!tok.startsWith('-') || tok.startsWith('--')) continue;
                                                                            
                                                                
    const cluster = tok.slice(1);
    const stop = cluster.search(/[^A-Za-z]/);
    if ((stop >= 0 ? cluster.slice(0, stop) : cluster).includes('i')) return true;
  }
  return false;
}

                                                                                       
function editorFileOperands(head: string, args: readonly string[]): string[] {
  const operands: string[] = [];
  let scriptConsumed = false;
  let sawExplicitScriptFlag = false;
  for (let i = 0; i < args.length; i++) {
    const tok = args[i].replace(/^["']|["']$/g, '');
    if (tok === '--') {
      for (const rest of args.slice(i + 1)) operands.push(rest.replace(/^["']|["']$/g, ''));
      break;
    }
                                                                                
                                                         
    if (AWK_FAMILY.has(head) && tok === '-i') { i++; continue; }
    if (EDITOR_VALUE_FLAGS.has(tok)) {
      if (tok === '-e' || tok === '-f' || tok === '--expression' || tok === '--file') sawExplicitScriptFlag = true;
      i++;                  
      continue;
    }
    if (tok.startsWith('-')) {
      if (/^-(?:e|f)./.test(tok) || tok.startsWith('--expression=') || tok.startsWith('--file=')) sawExplicitScriptFlag = true;
      continue;
    }
    if (!scriptConsumed && !sawExplicitScriptFlag) {
      scriptConsumed = true;                                              
      continue;
    }
    operands.push(tok);
  }
  return operands;
}

   
                                                                                 
                                                                                  
                                                                                 
                                                                                 
                                         
   
const TRANSPARENT_RUNNERS = new Set(['nice', 'timeout', 'xargs', 'nohup', 'stdbuf', 'setsid', 'sudo', 'doas', 'ionice', 'chrt', 'time']);

                                                                             
                                                                              
                                                                                
                                                                               
                                                                            
                                                                         
const DEVICE_TARGETS = new Set([
  'nul', 'nul:', 'con', 'con:', 'prn', 'aux',
  '/dev/null', '/dev/stdout', '/dev/stderr', '/dev/tty',
  '$null', '$env:null',
]);

   
                                                                             
                                                                                 
   
function shellSegments(cmd: string): string[] {
  const segments: string[] = [];
  let current = '';
  let quote: "'" | '"' | '' = '';
  const flush = () => {
    const clean = current.trim();
    if (clean) segments.push(clean);
    current = '';
  };
  const input = String(cmd || '');
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '\\' && quote !== "'") {
      current += ch;
      if (i + 1 < input.length) current += input[++i];
      continue;
    }
    if (quote) {
      current += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
      continue;
    }
    const separator = ch === ';'
      || ch === '|'
      || ch === '\r'
      || ch === '\n'
      || (ch === '&' && input[i - 1] !== '>');
    if (separator) {
      flush();
      continue;
    }
    current += ch;
  }
  flush();
  return segments;
}

                                                                        
function shellRedirectionTargets(seg: string): string[] {
  const targets: string[] = [];
  let quote: "'" | '"' | '' = '';
  for (let i = 0; i < seg.length; i++) {
    const ch = seg[i];
    if (ch === '\\' && quote !== "'") {
      i++;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch !== '>' || seg[i - 1] === '>' || seg[i + 1] === '>' || seg[i + 1] === '&') continue;
    let j = i + 1;
    while (/\s/.test(seg[j] || '')) j++;
    if (j >= seg.length) continue;
    const targetQuote = seg[j] === "'" || seg[j] === '"' ? seg[j++] : '';
    let raw = '';
    for (; j < seg.length; j++) {
      const part = seg[j];
      if (targetQuote) {
        if (part === '\\' && targetQuote === '"' && j + 1 < seg.length) {
          raw += part + seg[++j];
          continue;
        }
        if (part === targetQuote) break;
      } else if (/\s/.test(part)) {
        break;
      }
      raw += part;
    }
    if (raw) targets.push(raw);
  }
  return targets;
}

                                                                    
function shellTokens(seg: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(seg))) out.push(m[1] ?? m[2] ?? m[3] ?? '');
  return out;
}

export interface ShellMutationAnalysis {
                                                                                        
  destructive: boolean;
     
                                                                               
                                                                            
                                                                               
                                                                         
                                                                    
     
  verbDestructive: boolean;
                                                                       
  targets: string[];
     
                                                                     
                                                                         
                                                                        
     
  ambiguous: boolean;
}

   
                                                                               
                                                                               
                                                                    
                                                                              
                                                                                  
                                                                              
               
                                                                             
                                                                             
   
export function analyzeShellMutation(cmd: string): ShellMutationAnalysis {
  const s = maskNonExecutingHeredocBodies(String(cmd || ''));
  const res: ShellMutationAnalysis = { destructive: false, verbDestructive: false, targets: [], ambiguous: false };
  if (!s.trim()) return res;
  const push = (t: string) => {
    const clean = t.trim();
    if (!clean) return;
    if (DEVICE_TARGETS.has(clean.toLowerCase())) return;                           
                                                                                
                                                                             
                                                                         
    if (/[$`]/.test(clean) || /%[A-Za-z_][A-Za-z0-9_()#]*%/.test(clean)) { res.ambiguous = true; return; }
    const glob = clean.search(/[*?[]/);
    if (glob >= 0) {
                                                                        
                                   
      const head = clean.slice(0, glob);
      const cut = Math.max(head.lastIndexOf('/'), head.lastIndexOf('\\'));
      res.targets.push(cut >= 0 ? head.slice(0, cut + 1) : '.');
      return;
    }
    res.targets.push(clean);
  };
  for (const seg of shellSegments(s)) {
    const toks = shellTokens(seg);
                                                                                
                                                                             
                                                                                 
                                                      
    let hi = 0;
    while (hi < toks.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(toks[hi])) hi++;
                                                                                
                                                                             
    let peel = 0;
    for (;;) {
      if (hi >= toks.length) break;
      const pk = toks[hi].replace(/^["']|["']$/g, '').replace(/.*[\\/]/, '').replace(/\.exe$/i, '').toLowerCase();
      if (peel++ >= 8 || !TRANSPARENT_RUNNERS.has(pk)) break;
      hi++;
      while (hi < toks.length && (/^-/.test(toks[hi]) || /^\d+(\.\d+)?[smhd]?$/i.test(toks[hi]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(toks[hi]))) hi++;
    }
    const head = hi < toks.length ? toks[hi].replace(/^["']|["']$/g, '').replace(/.*[\\/]/, '').replace(/\.exe$/i, '').toLowerCase() : '';
    if (head && DESTRUCTIVE_CMDS.has(head)) {
      res.destructive = true;
      res.verbDestructive = true;
                                                                           
                                                                           
      const winStyle = head === 'del' || head === 'rd' || head === 'erase' || head === 'move';
      for (const tok of toks.slice(hi + 1)) {
        if (tok.startsWith('-')) continue;
        if (winStyle && /^\/[a-z]+$/i.test(tok)) continue;
        push(tok);
      }
    } else if (head && (INPLACE_CAPABLE_EDITORS.has(head) || AWK_FAMILY.has(head))) {
                                                                             
      const args = toks.slice(hi + 1);
      if (editorRunsInPlace(head, args)) {
        res.destructive = true;
        res.verbDestructive = true;
        const operands = editorFileOperands(head, args);
                                                                                
        if (!operands.length) res.ambiguous = true;
        for (const operand of operands) push(operand);
      }
    }
                                                                          
                                                                        
    for (const raw of shellRedirectionTargets(seg)) {
      if (DEVICE_TARGETS.has(raw.trim().toLowerCase())) continue;                       
      res.destructive = true;
      push(raw);
    }
  }
  return res;
}

                                                                  
export function isDestructiveShellCommand(cmd: string): boolean {
  return analyzeShellMutation(cmd).destructive;
}

                                                                                       
export function destructiveShellTargets(cmd: string): string[] {
  return analyzeShellMutation(cmd).targets;
}
