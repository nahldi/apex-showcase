                                                                               
                                                       
  
                                                                         
                                                                                 
                                                  
  
                                                                               
                                                                              
                                                                           
                                                                       
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const childProcess = require('node:child_process');

const traceDir = process.env.APEX_GUARD_TRACE_DIR;
if (traceDir) {
  const root = path.resolve(process.env.APEX_GUARD_TRACE_ROOT || process.cwd());
  const rootPrefix = root.endsWith(path.sep) ? root : root + path.sep;
  const files = new Set();
  const dirs = new Set();
  const reasons = new Set();
                                                                               
                                                         
  const externals = new Set();
                                                                              
                                                                          
  const NODE_MODULES = `${path.sep}node_modules${path.sep}`;
  let sawNodeModules = false;
                                                                         
                                                                                 
                          
  const TOOLCHAIN_PREFIXES = [
    os.tmpdir(),
    path.dirname(process.execPath),
    process.env.npm_config_cache || '',
    process.env.APPDATA ? path.join(process.env.APPDATA, 'npm') : '',
  ].filter(Boolean).map((value) => path.resolve(value));

                                                                            
                                                                                
                                                                              
                                                           
  const sameCase = process.platform !== 'win32';
  const compare = (value) => (sameCase ? value : value.toLowerCase());
  const comparableRoot = compare(rootPrefix);

  const note = (value, into) => {
    if (typeof value !== 'string' || !value) return;
    let resolved;
    try { resolved = path.resolve(value); } catch { return; }
    if (compare(resolved).includes(compare(NODE_MODULES))) { sawNodeModules = true; return; }
    if (!compare(resolved).startsWith(comparableRoot)) {
                                                                                
                                                                             
                                                                               
                                                                            
                                                                                
                                                                            
      if (!TOOLCHAIN_PREFIXES.some((prefix) => prefix && resolved.startsWith(prefix))) {
                                                                       
                                                                              
                                                                              
                                                                                
                                                                            
                                           
        if (externals.size < 256) externals.add(resolved);
        else if (reasons.size < 4) reasons.add('too many reads outside the repository to fingerprint');
      }
      return;
    }
    into.add(path.relative(root, resolved).split(path.sep).join('/'));
  };

  const pathOf = (value) => {
    if (typeof value === 'string') return value;
    if (Buffer.isBuffer(value)) return value.toString('utf8');
    if (value && typeof value === 'object' && typeof value.pathname === 'string') {
      try { return require('node:url').fileURLToPath(value); } catch { return ''; }
    }
    return '';
  };

                                                                                
                                                                               
                                                                               
                                                                                
                                                                           
  const wrap = (holder, name, into) => {
    const original = holder?.[name];
    if (typeof original !== 'function') return;
    const traced = function traced(target, ...rest) {
      note(pathOf(target), into);
      return original.apply(this, [target, ...rest]);
    };
    for (const key of Reflect.ownKeys(original)) {
      if (key === 'length' || key === 'name' || key === 'prototype') continue;
      const descriptor = Object.getOwnPropertyDescriptor(original, key);
      if (descriptor) {
        try { Object.defineProperty(traced, key, descriptor); } catch {                        }
      }
    }
    try {
      Object.defineProperty(traced, 'name', { value: original.name, configurable: true });
      Object.defineProperty(traced, 'length', { value: original.length, configurable: true });
    } catch {                       }
    try {
      holder[name] = traced;
    } catch {                                                               }
  };

  for (const name of ['readFileSync', 'readFile', 'createReadStream', 'existsSync', 'statSync', 'stat', 'lstatSync', 'realpathSync', 'openSync']) {
    wrap(fs, name, files);
  }
  for (const name of ['readdirSync', 'readdir', 'opendirSync']) {
    wrap(fs, name, dirs);
  }
  if (fs.promises) {
    for (const name of ['readFile', 'stat', 'lstat', 'realpath', 'open']) wrap(fs.promises, name, files);
    for (const name of ['readdir', 'opendir']) wrap(fs.promises, name, dirs);
  }

                                                                            
                                                                   
  const NODE_EXECUTABLES = new Set(['node', 'node.exe', 'npm', 'npm.cmd', 'npx', 'npx.cmd']);
  const wrapSpawn = (name) => {
    const original = childProcess[name];
    if (typeof original !== 'function') return;
    childProcess[name] = function tracedSpawn(command, ...rest) {
      const raw = String(command || '');
      const base = path.basename(raw).toLowerCase();
                                                                                
                                                                                
                                                                              
                                                
      const fromNodeModules = raw.includes(NODE_MODULES) || raw.includes('/node_modules/');
      if (fromNodeModules) sawNodeModules = true;
      if (!NODE_EXECUTABLES.has(base) && raw !== process.execPath && !fromNodeModules) {
        reasons.add(`spawned ${base || 'an unknown process'}`);
      }
      return original.call(this, command, ...rest);
    };
  };
  for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) wrapSpawn(name);

  process.on('exit', () => {
    try {
      fs.mkdirSync(traceDir, { recursive: true });
      fs.writeFileSync(
        path.join(traceDir, `${process.pid}-${Date.now().toString(36)}.json`),
        JSON.stringify({ files: [...files], dirs: [...dirs], externals: [...externals], reasons: [...reasons], sawNodeModules }),
      );
    } catch {                                                               }
  });
}
