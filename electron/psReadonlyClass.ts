import fs from 'node:fs';
import path from 'node:path';

export type PowerShellReadonlyClassification =
  | { kind: 'readonly'; reason: string }
  | { kind: 'protected-read'; reason: string; remedy: 'use error_log tool' }
  | { kind: 'not-readonly'; reason: string };

export interface PowerShellReadonlyOptions {
  cwd: string;
  workspaceDir: string;
  protectedRoots?: string[];
}

const READONLY_CMDLETS = new Set([
  'get-childitem', 'gci',
  'get-content', 'gc',
  'measure-object',
  'select-string',
]);

const MUTATION_OR_NETWORK = /\b(?:add|clear|copy|disable|enable|export|import|install|invoke|move|new|out|remove|rename|restart|set|start|stop|uninstall|update|write)-(?:content|item|itemproperty|file|webrequest|restmethod|expression|process|service|computer|printer|eventlog|acl|location|module|package)\b/i;
const FORBIDDEN_SYNTAX = /(?:>>?|<|`|\$\(|@\(|[{}();&]|\|\||\r|\n)/;

function pathKey(value: string): string {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function contains(root: string, candidate: string): boolean {
  const rootKey = pathKey(root);
  const candidateKey = pathKey(candidate);
  return candidateKey === rootKey || candidateKey.startsWith(rootKey + path.sep);
}

function nearestExistingRealpath(value: string): string | null {
  let probe = path.resolve(value);
  const remainder: string[] = [];
  for (;;) {
    try {
      const real = fs.realpathSync.native(probe);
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

function splitPipeline(script: string): string[] | null {
  const segments: string[] = [];
  let quote = '';
  let start = 0;
  for (let index = 0; index < script.length; index++) {
    const ch = script[index];
    if (quote) {
      if (ch === quote && script[index - 1] !== '`') quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '|') {
      if (script[index + 1] === '|') return null;
      segments.push(script.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (quote) return null;
  segments.push(script.slice(start).trim());
  return segments.every(Boolean) ? segments : null;
}

function tokenize(segment: string): string[] | null {
  const tokens: string[] = [];
  let token = '';
  let quote = '';
  const flush = () => {
    if (token) tokens.push(token);
    token = '';
  };
  for (let index = 0; index < segment.length; index++) {
    const ch = segment[index];
    if (quote) {
      if (ch === quote) quote = '';
      else token += ch;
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
    token += ch;
  }
  if (quote) return null;
  flush();
  return tokens.length ? tokens : null;
}

function pathOperands(cmdlet: string, args: string[]): string[] | null {
  const paths: string[] = [];
  const pathFlags = new Set(['-path', '-literalpath']);
  const valueFlags = new Set([
    '-attributes', '-depth', '-encoding', '-exclude', '-filter', '-include', '-property',
    '-pattern', '-readcount', '-stream', '-tail', '-totalcount',
  ]);
  let positional = 0;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    const lower = arg.toLowerCase();
    if (pathFlags.has(lower)) {
      if (!args[index + 1] || args[index + 1].startsWith('-')) return null;
      paths.push(args[++index]);
      continue;
    }
    if (valueFlags.has(lower)) {
      if (!args[index + 1]) return null;
      index++;
      continue;
    }
    if (arg.startsWith('-')) continue;
    if ((cmdlet === 'get-content' || cmdlet === 'gc' || cmdlet === 'get-childitem' || cmdlet === 'gci') && positional === 0) {
      paths.push(arg);
    } else if (cmdlet === 'select-string') {
                                                                             
                                                                                 
      if (positional > 0) return null;
    }
    positional++;
  }
  return paths;
}

function stripWildcardTail(value: string): string {
  const first = value.search(/[?*\[]/);
  if (first < 0) return value;
  const prefix = value.slice(0, first);
  return prefix.endsWith(path.sep) || prefix.endsWith('/') || prefix.endsWith('\\')
    ? prefix
    : path.dirname(prefix || '.');
}

                                                                                
export function classifyBoundedReadonlyPowerShell(
  script: string,
  opts: PowerShellReadonlyOptions,
): PowerShellReadonlyClassification {
  const source = String(script || '').trim();
  if (!source) return { kind: 'not-readonly', reason: 'empty PowerShell command' };
  if (FORBIDDEN_SYNTAX.test(source)) return { kind: 'not-readonly', reason: 'PowerShell control, script, or redirection syntax is not in the read-only class' };
  if (MUTATION_OR_NETWORK.test(source) || /\b(?:curl|wget|bitsadmin|certutil)\b/i.test(source)) {
    return { kind: 'not-readonly', reason: 'PowerShell mutation or network command is not in the read-only class' };
  }
  const segments = splitPipeline(source);
  if (!segments) return { kind: 'not-readonly', reason: 'PowerShell pipeline syntax could not be proven read-only' };
  const workspace = nearestExistingRealpath(opts.workspaceDir);
  const cwd = nearestExistingRealpath(opts.cwd);
  if (!workspace || !cwd || !contains(workspace, cwd)) {
    return { kind: 'not-readonly', reason: 'PowerShell cwd is outside the bound workspace' };
  }
  const protectedRoots = (opts.protectedRoots || [])
    .map((root) => nearestExistingRealpath(root))
    .filter((root): root is string => Boolean(root));
  for (const segment of segments) {
    const tokens = tokenize(segment);
    if (!tokens) return { kind: 'not-readonly', reason: 'PowerShell argv could not be parsed' };
    const cmdlet = tokens[0].replace(/.*[\\/]/, '').replace(/\.exe$/i, '').toLowerCase();
    if (!READONLY_CMDLETS.has(cmdlet)) {
      return { kind: 'not-readonly', reason: `PowerShell cmdlet ${tokens[0]} is not in the bounded read-only class` };
    }
    const operands = pathOperands(cmdlet, tokens.slice(1));
    if (!operands) return { kind: 'not-readonly', reason: `PowerShell ${tokens[0]} arguments are ambiguous` };
    for (const operand of operands) {
      if (!operand || operand.startsWith('$') || /[,;]/.test(operand)) {
        return { kind: 'not-readonly', reason: `PowerShell path operand ${operand || '(empty)'} is dynamic or ambiguous` };
      }
      if (/^[A-Za-z][A-Za-z0-9_.-]*::/.test(operand)
        || (/^[A-Za-z][A-Za-z0-9_.-]*:/.test(operand) && !/^[A-Za-z]:[\\/]/.test(operand))) {
        return { kind: 'not-readonly', reason: `PowerShell provider path is outside the workspace file class: ${operand}` };
      }
      const lexical = path.isAbsolute(operand)
        ? path.resolve(stripWildcardTail(operand))
        : path.resolve(cwd, stripWildcardTail(operand));
      const canonical = nearestExistingRealpath(lexical);
      if (!canonical) return { kind: 'not-readonly', reason: `PowerShell path could not be canonicalized: ${operand}` };
      if (protectedRoots.some((root) => contains(root, canonical))) {
        return {
          kind: 'protected-read',
          reason: `protected Apex userData read is blocked: ${operand}`,
          remedy: 'use error_log tool',
        };
      }
      if (!contains(workspace, canonical)) {
        return { kind: 'not-readonly', reason: `PowerShell path is outside the bound workspace: ${operand}` };
      }
    }
  }
  return { kind: 'readonly', reason: 'bounded workspace PowerShell read-only pipeline' };
}
