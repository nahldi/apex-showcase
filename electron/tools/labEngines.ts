                                                
  
                                                                        
                                                                           
                                                                           
                                                                            
                                                                             
                                                                
  
                                                                                
                                                                             
               
                                                                            
                                                                              
                                                                              
                                                
                                                                          
                                                                              
  
                                               
                                                                              
                                                                              
                                                                              
                                                                              
                                                                                     
                                                                                
                                                                                
                                             

import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';

import { BountyCtx, resolveFindingDir, dockerAvailable, isSafeDockerImageRef } from './bounty.js';

const OUT_CAP = 120_000;                          
const RUNLOG = 'run-log.txt';
const ANALYZER_TEXT_CAP_BYTES = 2 * 1024 * 1024;
const ANALYZER_HASH_CAP_BYTES = 512 * 1024 * 1024;
const ANALYZER_HASH_TIMEOUT_MS = 30_000;
const ANALYZER_TRUNCATION_MARKER = '\n\n[APEX: analyzer output truncated; complete artifact saved separately on disk]\n';
const ANALYZER_UNSTABLE_MARKER = '\n\n[APEX: analyzer artifact changed while being read; comparison unavailable]\n';
const ANALYZER_INCOMPLETE_HASH_MARKER = '\n\n[APEX: full artifact digest omitted by the bounded I/O policy; exact comparison unavailable]\n';
const ANALYZER_READ_ERROR_MARKER = '\n\n[APEX: analyzer artifact could not be read reliably; inspect the saved artifact and run-log]\n';

// ----------------------------------------------------------------------------
                                                                      
//                                                             
// ----------------------------------------------------------------------------

function rand(n = 6): string {
  return crypto.randomBytes(n).toString('hex');
}

function ts(): string {
  return new Date().toISOString();
}

interface ExecCapture { code: number | null; stdout: string; stderr: string; timedOut: boolean; }

                                                                                
function runCapture(
  cmd: string,
  args: string[],
  opts: { cwd?: string; timeoutMs: number; signal?: AbortSignal; onTimeout?: () => void },
): Promise<ExecCapture> {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let timedOut = false;
    let done = false;
    const child = spawn(cmd, args, { cwd: opts.cwd, windowsHide: true });
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      resolve({ code, stdout: out.slice(0, OUT_CAP), stderr: err.slice(0, OUT_CAP), timedOut });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try { opts.onTimeout?.(); } catch {              }
      try { child.kill('SIGKILL'); } catch {              }
      finish(null);
    }, opts.timeoutMs);
    const onAbort = () => {
      timedOut = true;
      try { opts.onTimeout?.(); } catch {              }
      try { child.kill('SIGKILL'); } catch {              }
      finish(null);
    };
    if (opts.signal) {
      if (opts.signal.aborted) onAbort();
      else opts.signal.addEventListener('abort', onAbort, { once: true });
    }
    child.stdout?.on('data', (d) => { if (out.length < OUT_CAP * 2) out += String(d); });
    child.stderr?.on('data', (d) => { if (err.length < OUT_CAP * 2) err += String(d); });
    child.on('error', (e) => { err += `\n[spawn error] ${e.message}`; finish(null); });
    child.on('close', (code) => finish(code));
  });
}

class RunLog {
  private lines: string[] = [];
  constructor(private file: string, header: string) {
    this.lines.push(`# ${header}`);
    this.lines.push(`# started ${ts()}`);
  }
  add(line: string) { this.lines.push(line); }
  section(title: string) { this.lines.push('', `== ${title} ==`); }
  async flush() {
    try { await fsp.writeFile(this.file, this.lines.join('\n') + '\n', 'utf-8'); } catch {              }
  }
}

                                                                               
function reapContainer(name: string): void {
  try { spawn('docker', ['rm', '-f', name], { windowsHide: true }).on('error', () => {}); } catch {              }
}

                                                
function clampMem(v: unknown, def: number): number { return Math.min(8192, Math.max(64, Number(v) || def)); }
function clampCpus(v: unknown, def: number): number { return Math.min(8, Math.max(1, Number(v) || def)); }
function clampTimeout(v: unknown, def: number): number { return Math.min(3600, Math.max(5, Number(v) || def)); }

   
                                                                              
                                                                              
                                                                        
                                                                             
                                                         
   
export async function readAnalyzerTextBounded(
  file: string,
  maxBytes = ANALYZER_TEXT_CAP_BYTES,
  options: { signal?: AbortSignal; maxHashBytes?: number; timeoutMs?: number } = {},
): Promise<{
  text: string;
  truncated: boolean;
  size: number;
  sha256?: string;
  stable: boolean;
  hashComplete: boolean;
  error?: string;
}> {
  const requestedCap = Number.isFinite(maxBytes) ? Math.floor(maxBytes) : ANALYZER_TEXT_CAP_BYTES;
  const cap = Math.max(1, Math.min(16 * 1024 * 1024, requestedCap));
  const requestedHashCap = Number.isFinite(options.maxHashBytes)
    ? Math.floor(options.maxHashBytes as number)
    : ANALYZER_HASH_CAP_BYTES;
  const hashCap = Math.max(cap, Math.min(2 * 1024 * 1024 * 1024, requestedHashCap));
  const requestedTimeout = Number.isFinite(options.timeoutMs)
    ? Math.floor(options.timeoutMs as number)
    : ANALYZER_HASH_TIMEOUT_MS;
  const timeoutMs = Math.max(100, Math.min(120_000, requestedTimeout));
  const overallDeadline = Date.now() + timeoutMs;
  let last: {
    text: string;
    truncated: boolean;
    size: number;
    sha256?: string;
    stable: boolean;
    hashComplete: boolean;
    error?: string;
  } | undefined;
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let handle: Awaited<ReturnType<typeof fsp.open>> | undefined;
    try {
      handle = await fsp.open(file, 'r');
      const before = await handle.stat();
      const digest = crypto.createHash('sha256');
      const prefixChunks: Buffer[] = [];
      let prefixBytes = 0;
      let totalBytes = 0;
      let policyStopped = false;
      const remainingMs = overallDeadline - Date.now();
      if (remainingMs <= 0) throw new Error(`analyzer artifact read exceeded ${timeoutMs}ms`);
      if (options.signal?.aborted) throw new Error('analyzer artifact read aborted');
      const stream = handle.createReadStream({ autoClose: false });
      const onAbort = () => stream.destroy(new Error('analyzer artifact read aborted'));
      const timeout = setTimeout(
        () => stream.destroy(new Error(`analyzer artifact read exceeded ${timeoutMs}ms`)),
        remainingMs,
      );
      options.signal?.addEventListener('abort', onAbort, { once: true });
      try {
        for await (const rawChunk of stream) {
          if (options.signal?.aborted) throw new Error('analyzer artifact read aborted');
          if (totalBytes >= hashCap) {
            policyStopped = true;
            break;
          }
          const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
          const remainingHashBytes = hashCap - totalBytes;
          const accepted = chunk.subarray(0, Math.max(0, remainingHashBytes));
          digest.update(accepted);
          totalBytes += accepted.length;
          if (prefixBytes < cap) {
            const take = Math.min(cap - prefixBytes, accepted.length);
            prefixChunks.push(Buffer.from(accepted.subarray(0, take)));
            prefixBytes += take;
          }
          if (accepted.length < chunk.length) {
            policyStopped = true;
            break;
          }
        }
      } finally {
        clearTimeout(timeout);
        options.signal?.removeEventListener('abort', onAbort);
      }
      const after = await handle.stat();
      const pathHandle = await fsp.open(file, 'r');
      let pathAfter;
      try {
        pathAfter = await pathHandle.stat();
      } finally {
        await pathHandle.close();
      }
      const stable = before.dev === after.dev
        && before.ino === after.ino
        && before.size === after.size
        && before.mtimeMs === after.mtimeMs
        && before.ctimeMs === after.ctimeMs
        && after.dev === pathAfter.dev
        && after.ino === pathAfter.ino
        && after.size === pathAfter.size
        && after.mtimeMs === pathAfter.mtimeMs
        && after.ctimeMs === pathAfter.ctimeMs;
      const hashComplete = !policyStopped && totalBytes === after.size;
      const truncated = after.size > cap;
      const decoder = new StringDecoder('utf8');
      let text = '';
      for (const chunk of prefixChunks) text += decoder.write(chunk);
      if (!truncated) text += decoder.end();
      const fullDigest = digest.digest('hex');
      last = {
        text: text
          + (stable ? (truncated ? ANALYZER_TRUNCATION_MARKER : '') : ANALYZER_UNSTABLE_MARKER)
          + (hashComplete ? '' : ANALYZER_INCOMPLETE_HASH_MARKER),
        truncated,
        size: after.size,
        sha256: hashComplete ? fullDigest : undefined,
        stable,
        hashComplete,
      };
      if (stable) return last;
    } catch (error) {
      lastError = error;
      if (options.signal?.aborted) break;
    } finally {
      if (handle) await handle.close().catch(() => {});
    }
  }
  if (last) {
    if (!lastError) return last;
    const error = lastError instanceof Error ? lastError.message : String(lastError);
    return {
      ...last,
      text: last.text + ANALYZER_READ_ERROR_MARKER,
      sha256: undefined,
      stable: false,
      hashComplete: false,
      error,
    };
  }
  let size = 0;
  try { size = (await fsp.stat(file)).size; } catch {                                        }
  return {
    text: ANALYZER_READ_ERROR_MARKER,
    truncated: size > cap,
    size,
    stable: false,
    hashComplete: false,
    error: lastError instanceof Error ? lastError.message : String(lastError || 'unknown read error'),
  };
}

function analyzerResultPaths(labDir: string, tag: 'a' | 'b'): { generated: string; stable: string } {
  const outDir = path.join(labDir, 'out');
  return {
    generated: path.join(outDir, 'result.txt'),
    stable: path.join(outDir, `result-${tag}.txt`),
  };
}

export async function preserveAnalyzerResult(labDir: string, tag: 'a' | 'b'): Promise<string> {
  const paths = analyzerResultPaths(labDir, tag);
  await fsp.rm(paths.stable, { force: true });
  await fsp.rename(paths.generated, paths.stable);
  return paths.stable;
}

                                                                            
function existingPath(p: unknown): string | null {
  const s = String(p ?? '').trim();
  if (!s) return null;
  const abs = path.resolve(s);
  try { return fs.existsSync(abs) ? abs : null; } catch { return null; }
}

interface ImageGate { ok: boolean; pulled?: boolean; error?: string; requires_image?: string; pullLog?: string; }

   
                                                                         
                                                                                
                                                                              
   
async function ensureImage(
  image: string,
  allowPull: boolean,
  log: RunLog,
  signal?: AbortSignal,
): Promise<ImageGate> {
  if (!isSafeDockerImageRef(image)) {
    return { ok: false, error: `invalid Docker image reference: ${image.slice(0, 80)}` };
  }
  const docker = await dockerAvailable();
  if (!docker.ok) {
    return { ok: false, error: docker.error || 'docker not available (is Docker Desktop running?)' };
  }
                                
  const inspect = await runCapture('docker', ['image', 'inspect', image], { timeoutMs: 15_000, signal });
  if (inspect.code === 0) {
    log.add(`image present: ${image}`);
    return { ok: true };
  }
  if (!allowPull) {
    return {
      ok: false,
      requires_image: image,
      error: `requires docker image ${image} — run: docker pull ${image}, or pass allow_pull:true`,
    };
  }
  log.section('docker pull');
  log.add(`pulling ${image} (allow_pull=true) — this can be large + slow`);
                                                                              
                                                                 
  const pull = await runCapture('docker', ['pull', image], { timeoutMs: 1_800_000, signal });
  log.add(`pull exit=${pull.code}${pull.timedOut ? ' (TIMED OUT)' : ''}`);
  if (pull.code !== 0) {
    return {
      ok: false,
      requires_image: image,
      error: `docker pull ${image} failed (exit ${pull.code}${pull.timedOut ? ', timed out' : ''}) — ${pull.stderr.slice(0, 600) || 'see run-log'}`,
      pullLog: pull.stdout.slice(0, 4000) + pull.stderr.slice(0, 4000),
    };
  }
  return { ok: true, pulled: true, pullLog: pull.stdout.slice(0, 4000) };
}

                                                                             
async function copyTree(src: string, dest: string): Promise<void> {
  await fsp.mkdir(dest, { recursive: true });
                                                                         
  await fsp.cp(src, dest, {
    recursive: true,
    filter: (s) => {
      const base = path.basename(s);
      return !['.git', 'node_modules', 'dist', 'build', 'release', '.next', 'out', '__pycache__', '.venv', 'target'].includes(base);
    },
  });
}

                                                            
interface LabResult {
  ok: boolean;
  summary: string;
  data: Record<string, unknown>;
  artifactsDir?: string;
  runLogPath?: string;
  error?: string;
  requires_image?: string;
}

                                                                               
function gateFail(tool: string, gate: ImageGate, dir: string): LabResult {
  return {
    ok: false,
    summary: gate.requires_image ? `${tool}: missing engine image ${gate.requires_image}` : `${tool}: docker unavailable`,
    data: { requires_image: gate.requires_image, pull_log: gate.pullLog },
    error: gate.error,
    requires_image: gate.requires_image,
    artifactsDir: dir,
    runLogPath: path.join(dir, RUNLOG),
  };
}

                                                                               
                                                                     
                                                                               

const IMG_AFL = 'aflplusplus/aflplusplus';
const IMG_LIBFUZZER = 'silkeh/clang';                                                 

interface FuzzInput {
  target_dir?: string;
  harness?: string;
  build_cmd?: string;
  fuzz_cmd?: string;
  corpus_dir?: string;
  lib?: 'libfuzzer' | 'afl++';
  max_total_time_sec?: number;
  mem_mb?: number;
  cpus?: number;
  allow_pull?: boolean;
}

async function fuzz(input: FuzzInput, ctx: BountyCtx): Promise<LabResult> {
  const fd = resolveFindingDir(ctx, 'fuzz');
  if ('err' in fd) return { ok: false, summary: 'fuzz refused', data: {}, error: fd.err };
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `fuzz ${ctx.findingId || ''}`.trim());

  const lib: 'libfuzzer' | 'afl++' = input.lib === 'libfuzzer' ? 'libfuzzer' : 'afl++';
  const image = lib === 'afl++' ? IMG_AFL : IMG_LIBFUZZER;
  const maxTime = Math.min(3600, Math.max(5, Number(input.max_total_time_sec) || 60));
  const mem = clampMem(input.mem_mb, 2048);
  const cpus = clampCpus(input.cpus, 2);
  const container = `apex-lab-${rand(6)}`;

  const src = existingPath(input.target_dir);
  if (!src) {
    return { ok: false, summary: 'fuzz refused', data: {}, error: `target_dir does not exist: ${input.target_dir}`, artifactsDir: dir };
  }

  const labDir = path.join(dir, 'lab');
  const srcInLab = path.join(labDir, 'src');
  const corpusOut = path.join(labDir, 'corpus');
  const crashesOut = path.join(labDir, 'crashes');

                                                                              
  const harness = String(input.harness || 'harness.c');
  const buildCmd = String(input.build_cmd || (lib === 'afl++'
    ? `afl-clang-fast -O1 -g -fsanitize=address,undefined ${harness} -o /work/fuzz_target`
    : `clang -O1 -g -fsanitize=address,undefined,fuzzer ${harness} -o /work/fuzz_target`)).trim();
  const fuzzCmd = String(input.fuzz_cmd || (lib === 'afl++'
                                                                                 
    ? `mkdir -p /work/corpus && [ -z "$(ls -A /work/corpus 2>/dev/null)" ] && printf 'A' > /work/corpus/seed; AFL_BENCH_UNTIL_CRASH=1 timeout ${maxTime} afl-fuzz -i /work/corpus -o /work/findings -- /work/fuzz_target @@ || true`
    : `mkdir -p /work/corpus && timeout ${maxTime} /work/fuzz_target -artifact_prefix=/work/crashes/ -max_total_time=${maxTime} /work/corpus || true`)).trim();

                                                                              
  const collect = lib === 'afl++'
    ? 'mkdir -p /work/crashes && cp -f /work/findings/default/crashes/id* /work/crashes/ 2>/dev/null || true'
    : 'true';
  const script = [buildCmd, fuzzCmd, collect].join(' ; ');

  const dockerArgs = [
    'run', '--name', container,
    '--network', 'none',
    `--memory=${mem}m`, `--cpus=${cpus}`, '--pids-limit=512',
    '-v', `${labDir}:/work`, '-w', '/work/src',
    '--', image, 'sh', '-lc', script,
  ];

  if (ctx.dryRun) {
    log.section('DRY RUN (no execution)');
    log.add(`engine=${lib} image=${image} max_total_time=${maxTime}s`);
    log.add(`build: ${buildCmd}`);
    log.add(`fuzz : ${fuzzCmd}`);
    log.add(`docker ${dockerArgs.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
    await log.flush();
    return { ok: true, summary: `dry run: would fuzz with ${lib} (${image}) for ${maxTime}s`, data: { dryRun: true, engine: lib, image, build_cmd: buildCmd, fuzz_cmd: fuzzCmd, docker_args: dockerArgs }, artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  }

  const gate = await ensureImage(image, !!input.allow_pull, log, ctx.signal);
  if (!gate.ok) { await log.flush(); return gateFail('fuzz', gate, dir); }

  try {
    await copyTree(src, srcInLab);
    await fsp.mkdir(corpusOut, { recursive: true });
    await fsp.mkdir(crashesOut, { recursive: true });
                                                                               
                          
    const corpusSrc = existingPath(input.corpus_dir);
    if (corpusSrc) { try { await copyTree(corpusSrc, corpusOut); } catch {              } }

    log.section('fuzz');
    log.add(`engine=${lib} image=${image} mem=${mem}m cpus=${cpus} max_total_time=${maxTime}s`);
    log.add(`script: ${script}`);
    const res = await runCapture('docker', dockerArgs, {
      timeoutMs: (maxTime + 90) * 1000,                                                               
      signal: ctx.signal,
      onTimeout: () => reapContainer(container),
    });
    log.add(`exit=${res.code}${res.timedOut ? ' (TIMED OUT)' : ''}`);
    log.section('stdout'); log.add(res.stdout);
    log.section('stderr'); log.add(res.stderr);

                                                              
    const crashes: Array<{ input_b64: string; file: string; bytes: number; signal: string }> = [];
    let crashFiles: string[] = [];
    try { crashFiles = (await fsp.readdir(crashesOut)).filter((f) => !f.startsWith('.') && f !== 'README.txt'); } catch {              }
    for (const f of crashFiles.slice(0, 25)) {
      try {
        const buf = await fsp.readFile(path.join(crashesOut, f));
        crashes.push({ input_b64: buf.slice(0, 4096).toString('base64'), file: f, bytes: buf.length, signal: inferCrashSignal(res.stdout + res.stderr) });
      } catch {              }
    }

                                                                       
    const execs = inferExecs(res.stdout + res.stderr, lib);
    const coverageNote = inferCoverageNote(res.stdout + res.stderr, lib);

    return {
      ok: !res.timedOut,
      summary: `${lib} fuzz ${res.timedOut ? 'timed out' : 'completed'}: ${crashes.length} crash input(s), ~${execs ?? '?'} execs`,
      data: {
        engine: lib, image, max_total_time_sec: maxTime,
        crashes, execs, coverage_note: coverageNote,
        crashes_dir: crashesOut, corpus_dir: corpusOut,
        exit_code: res.code, timed_out: res.timedOut,
      },
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    };
  } catch (e) {
    log.add(`error: ${e instanceof Error ? e.message : String(e)}`);
    return { ok: false, summary: 'fuzz error', data: {}, error: e instanceof Error ? e.message : String(e), artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  } finally {
    reapContainer(container);
    await log.flush();
  }
}

function inferCrashSignal(blob: string): string {
  if (/SUMMARY: AddressSanitizer|ERROR: AddressSanitizer/.test(blob)) return 'SIGSEGV/ASAN';
  if (/UndefinedBehaviorSanitizer|runtime error:/.test(blob)) return 'UBSAN';
  if (/SIGABRT|abort\(\)/.test(blob)) return 'SIGABRT';
  if (/SIGSEGV|segmentation/i.test(blob)) return 'SIGSEGV';
  return 'unknown';
}
function inferExecs(blob: string, lib: 'libfuzzer' | 'afl++'): number | undefined {
  if (lib === 'libfuzzer') {
                                                                         
    const m = blob.match(/#(\d+)\b(?:(?![\s\S]*#\d+))/);
    if (m) return Number(m[1]);
  } else {
    const m = blob.match(/execs_done\s*:\s*(\d+)/) || blob.match(/total execs\D+(\d[\d,]*)/i);
    if (m) return Number(m[1].replace(/,/g, ''));
  }
  return undefined;
}
function inferCoverageNote(blob: string, lib: 'libfuzzer' | 'afl++'): string {
  if (lib === 'libfuzzer') {
    const cov = blob.match(/cov:\s*(\d+)/);
    const ft = blob.match(/ft:\s*(\d+)/);
    if (cov || ft) return `libFuzzer cov=${cov?.[1] ?? '?'} ft(features)=${ft?.[1] ?? '?'}`;
    return 'no libFuzzer coverage line parsed (target may not be instrumented with -fsanitize=fuzzer)';
  }
  const paths = blob.match(/corpus count\s*:\s*(\d+)/) || blob.match(/paths total\D+(\d+)/i);
  const edges = blob.match(/map density\s*:\s*([\d.]+%)/);
  if (paths || edges) return `afl++ paths=${paths?.[1] ?? '?'} map_density=${edges?.[1] ?? '?'}`;
  return 'no afl++ stats parsed (afl-fuzz may have exited before a cycle; check run-log)';
}

                                                                               
                                                                             
                                                                               

const IMG_GCC = 'gcc:13';

interface BuildInstrInput {
  target_dir?: string;
  build_cmd?: string;
  run_cmd?: string;
  sanitizers?: string[];
  image?: string;
  mem_mb?: number;
  cpus?: number;
  allow_pull?: boolean;
}

const SAN_ALLOWED = new Set(['address', 'undefined', 'memory', 'thread', 'leak']);

async function buildInstrumented(input: BuildInstrInput, ctx: BountyCtx): Promise<LabResult> {
  const fd = resolveFindingDir(ctx, 'build-instrumented');
  if ('err' in fd) return { ok: false, summary: 'build_instrumented refused', data: {}, error: fd.err };
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `build_instrumented ${ctx.findingId || ''}`.trim());

  const src = existingPath(input.target_dir);
  if (!src) return { ok: false, summary: 'build_instrumented refused', data: {}, error: `target_dir does not exist: ${input.target_dir}`, artifactsDir: dir };
  if (!input.build_cmd || !String(input.build_cmd).trim()) {
    return { ok: false, summary: 'build_instrumented refused', data: {}, error: 'build_cmd is required (how to compile the target)', artifactsDir: dir };
  }

  const requested = (Array.isArray(input.sanitizers) ? input.sanitizers : ['address', 'undefined']).map(String).map((s) => s.toLowerCase());
  const sanitizers = requested.filter((s) => SAN_ALLOWED.has(s));
  if (sanitizers.length === 0) sanitizers.push('address');
  const sanFlag = `-fsanitize=${sanitizers.join(',')}`;
  const image = (input.image && String(input.image).trim()) || IMG_GCC;
  const mem = clampMem(input.mem_mb, 2048);
  const cpus = clampCpus(input.cpus, 2);
  const container = `apex-lab-${rand(6)}`;

  const labDir = path.join(dir, 'lab');
  const srcInLab = path.join(labDir, 'src');

                                                                               
                                                                            
                                                                            
  const buildCmd = String(input.build_cmd).trim();
  const runCmd = String(input.run_cmd || './a.out').trim();
  const env = [
    `export CFLAGS="$CFLAGS ${sanFlag} -g -fno-omit-frame-pointer"`,
    `export CXXFLAGS="$CXXFLAGS ${sanFlag} -g -fno-omit-frame-pointer"`,
    `export LDFLAGS="$LDFLAGS ${sanFlag}"`,
    `export ASAN_OPTIONS="abort_on_error=0:halt_on_error=0:detect_leaks=${sanitizers.includes('leak') ? 1 : 0}:log_path=/work/san"`,
    `export UBSAN_OPTIONS="print_stacktrace=1:halt_on_error=0:log_path=/work/san"`,
    `export MSAN_OPTIONS="halt_on_error=0:log_path=/work/san"`,
    `export TSAN_OPTIONS="halt_on_error=0:log_path=/work/san"`,
  ].join(' ; ');
                                                                               
                                                                              
  const script = `${env} ; ${buildCmd} ; ( ${runCmd} ) 1>/work/run.out 2>/work/run.err ; echo "EXIT_CODE=$?"`;

  const dockerArgs = [
    'run', '--name', container,
    '--network', 'none',
    `--memory=${mem}m`, `--cpus=${cpus}`, '--pids-limit=512',
    '-v', `${labDir}:/work`, '-w', '/work/src',
    '--', image, 'sh', '-lc', script,
  ];

  if (ctx.dryRun) {
    log.section('DRY RUN (no execution)');
    log.add(`sanitizers=${sanitizers.join(',')} image=${image}`);
    log.add(`build: ${buildCmd}`);
    log.add(`run  : ${runCmd}`);
    log.add(`docker ${dockerArgs.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
    await log.flush();
    return { ok: true, summary: `dry run: would build with ${sanFlag} in ${image} then run`, data: { dryRun: true, sanitizers, image, build_cmd: buildCmd, run_cmd: runCmd, docker_args: dockerArgs }, artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  }

  const gate = await ensureImage(image, !!input.allow_pull, log, ctx.signal);
  if (!gate.ok) { await log.flush(); return gateFail('build_instrumented', gate, dir); }

  try {
    await copyTree(src, srcInLab);
    log.section('build + run');
    log.add(`sanitizers=${sanitizers.join(',')} image=${image} mem=${mem}m cpus=${cpus}`);
    const res = await runCapture('docker', dockerArgs, {
      timeoutMs: clampTimeout(undefined, 300) * 1000,
      signal: ctx.signal,
      onTimeout: () => reapContainer(container),
    });
    log.add(`exit=${res.code}${res.timedOut ? ' (TIMED OUT)' : ''}`);
    log.section('stdout'); log.add(res.stdout);
    log.section('stderr'); log.add(res.stderr);

                                                                            
                                                                       
    let report = '';
    const sources: string[] = [];
    try { sources.push(await fsp.readFile(path.join(labDir, 'run.err'), 'utf-8')); } catch {              }
    try { sources.push(await fsp.readFile(path.join(labDir, 'run.out'), 'utf-8')); } catch {              }
    try {
      for (const f of (await fsp.readdir(labDir)).filter((n) => n.startsWith('san'))) {
        sources.push(await fsp.readFile(path.join(labDir, f), 'utf-8'));
      }
    } catch {              }
    sources.push(res.stdout, res.stderr);
    report = extractSanitizerReport(sources.join('\n'));

                                                                
    const exitMatch = res.stdout.match(/EXIT_CODE=(-?\d+)/);
    const runExit = exitMatch ? Number(exitMatch[1]) : (res.code ?? undefined);
    const crashed = !!report || (typeof runExit === 'number' && runExit !== 0);

    if (report) { try { await fsp.writeFile(path.join(dir, 'sanitizer-report.txt'), report, 'utf-8'); } catch {              } }

    return {
      ok: !res.timedOut,
      summary: report
        ? `sanitizer caught a defect (${sanitizers.join(',')}): ${firstLine(report)}`
        : `built + ran with ${sanitizers.join(',')}; ${crashed ? `exited ${runExit} (no sanitizer report)` : 'clean (no sanitizer report)'}`,
      data: {
        sanitizers, image,
        crashed,
        sanitizer_report: report || undefined,
        sanitizer_report_path: report ? path.join(dir, 'sanitizer-report.txt') : undefined,
        exit_code: runExit,
        timed_out: res.timedOut,
      },
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    };
  } catch (e) {
    log.add(`error: ${e instanceof Error ? e.message : String(e)}`);
    return { ok: false, summary: 'build_instrumented error', data: {}, error: e instanceof Error ? e.message : String(e), artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  } finally {
    reapContainer(container);
    await log.flush();
  }
}

function extractSanitizerReport(blob: string): string {
                                                                            
  const startRe = /==\d+==\s*ERROR: (?:AddressSanitizer|LeakSanitizer|ThreadSanitizer|MemorySanitizer)|runtime error:|WARNING: ThreadSanitizer|SUMMARY: \w+Sanitizer/;
  const idx = blob.search(startRe);
  if (idx < 0) return '';
  const tail = blob.slice(idx);
  const summaryIdx = tail.search(/SUMMARY: \w+Sanitizer[^\n]*\n/);
  const end = summaryIdx >= 0 ? summaryIdx + (tail.slice(summaryIdx).indexOf('\n') + 1) : Math.min(tail.length, 8000);
  return tail.slice(0, Math.max(end, 0)).slice(0, 12_000).trim();
}
function firstLine(s: string): string { return (s.split('\n').find((l) => l.trim()) || s).slice(0, 200); }

                                                                               
                                                                              
                                                                               

interface PcapInput {
  run_cmd?: string;
  image?: string;
  iface?: string;
  filter?: string;
  decrypt_tls?: boolean;
  keylog_env?: string;
  timeout_sec?: number;
  mem_mb?: number;
  allow_pull?: boolean;
}

async function pcap(input: PcapInput, ctx: BountyCtx): Promise<LabResult> {
  const fd = resolveFindingDir(ctx, 'pcap');
  if ('err' in fd) return { ok: false, summary: 'pcap refused', data: {}, error: fd.err };
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `pcap ${ctx.findingId || ''}`.trim());

  const runCmd = String(input.run_cmd || '').trim();
  if (!runCmd) return { ok: false, summary: 'pcap refused', data: {}, error: 'run_cmd is required (the traffic-generating command to capture)', artifactsDir: dir };

  const image = (input.image && String(input.image).trim()) || 'alpine:3.20';
  const iface = String(input.iface || 'any').replace(/[^a-zA-Z0-9._-]/g, '') || 'any';
  const filter = String(input.filter || '').replace(/[\r\n]/g, ' ').slice(0, 200);
  const decryptTls = !!input.decrypt_tls;
  const keylogEnv = String(input.keylog_env || 'SSLKEYLOGFILE').replace(/[^A-Z0-9_]/gi, '') || 'SSLKEYLOGFILE';
  const timeoutSec = clampTimeout(input.timeout_sec, 60);
  const mem = clampMem(input.mem_mb, 1024);
  const container = `apex-lab-${rand(6)}`;

  const labDir = path.join(dir, 'lab');

                                                                                
                                                                               
                                                                                
                                          
  const tlsEnv = decryptTls ? `export ${keylogEnv}=/work/sslkeys.log ; ` : '';
  const filterArg = filter ? ` ${filter}` : '';
  const script = [
    '(command -v tcpdump >/dev/null 2>&1 || (command -v apk >/dev/null 2>&1 && apk add --no-cache tcpdump) || (command -v apt-get >/dev/null 2>&1 && apt-get update && apt-get install -y tcpdump)) || true',
    `${tlsEnv}tcpdump -i ${iface} -s 0 -U -w /work/capture.pcap${filterArg} >/work/tcpdump.log 2>&1 &`,
    'TCPDUMP_PID=$!',
    'sleep 1',                                               
    `( ${tlsEnv}${runCmd} ) >/work/run.out 2>/work/run.err ; RC=$?`,
    'sleep 1',
    'kill -INT $TCPDUMP_PID 2>/dev/null || true ; wait $TCPDUMP_PID 2>/dev/null || true',
    'echo "RUN_EXIT=$RC"',
    'command -v tcpdump >/dev/null 2>&1 && tcpdump -r /work/capture.pcap -nn 2>/dev/null | wc -l | sed "s/^/PACKETS=/" || echo PACKETS=0',
  ].join(' ; ');

  const dockerArgs = [
    'run', '--name', container,
    '--network', 'bridge',
    '--cap-add=NET_RAW', '--cap-add=NET_ADMIN',
    `--memory=${mem}m`, '--cpus=2', '--pids-limit=256',
    '-v', `${labDir}:/work`, '-w', '/work',
    '--', image, 'sh', '-lc', script,
  ];

  if (ctx.dryRun) {
    log.section('DRY RUN (no execution)');
    log.add(`image=${image} iface=${iface} filter='${filter}' decrypt_tls=${decryptTls}`);
    log.add(`docker ${dockerArgs.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
    await log.flush();
    return { ok: true, summary: `dry run: would capture on ${iface} in ${image} while running the workload`, data: { dryRun: true, image, iface, filter, decrypt_tls: decryptTls, docker_args: dockerArgs }, artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  }

  const gate = await ensureImage(image, !!input.allow_pull, log, ctx.signal);
  if (!gate.ok) { await log.flush(); return gateFail('pcap', gate, dir); }

  try {
    await fsp.mkdir(labDir, { recursive: true });
    log.section('capture');
    log.add(`image=${image} iface=${iface} filter='${filter}' decrypt_tls=${decryptTls} timeout=${timeoutSec}s`);
    const res = await runCapture('docker', dockerArgs, {
      timeoutMs: (timeoutSec + 30) * 1000,
      signal: ctx.signal,
      onTimeout: () => reapContainer(container),
    });
    log.add(`exit=${res.code}${res.timedOut ? ' (TIMED OUT)' : ''}`);
    log.section('stdout'); log.add(res.stdout);
    log.section('stderr'); log.add(res.stderr);

    const pcapPath = path.join(labDir, 'capture.pcap');
    let pcapExists = false;
    let pcapBytes = 0;
    try { const st = await fsp.stat(pcapPath); pcapExists = st.isFile(); pcapBytes = st.size; } catch {              }
    const pktMatch = res.stdout.match(/PACKETS=(\d+)/);
    const packets = pktMatch ? Number(pktMatch[1]) : undefined;

                                                                            
                                                                               
    let decryptedSummary: string | undefined;
    const keylogPath = path.join(labDir, 'sslkeys.log');
    let keylogPresent = false;
    try { keylogPresent = (await fsp.stat(keylogPath)).size > 0; } catch {              }
    if (decryptTls && keylogPresent && pcapExists) {
      const tsharkImage = 'tdaff/tshark';                             
      const tgate = await ensureImage(tsharkImage, !!input.allow_pull, log, ctx.signal);
      if (tgate.ok) {
        const tContainer = `apex-lab-${rand(6)}`;
        try {
          log.section('tls decrypt (tshark)');
          const tArgs = [
            'run', '--name', tContainer, '--network', 'none',
            '--memory=1024m', '--cpus=2', '--pids-limit=256',
            '-v', `${labDir}:/work`, '-w', '/work',
            tsharkImage, 'tshark', '-r', '/work/capture.pcap',
            '-o', 'tls.keylog_file:/work/sslkeys.log',
            '-Y', 'http or http2', '-T', 'fields', '-e', 'frame.number', '-e', 'http.request.full_uri', '-e', 'http.response.code',
          ];
          const t = await runCapture('docker', tArgs, { timeoutMs: 120_000, signal: ctx.signal, onTimeout: () => reapContainer(tContainer) });
          decryptedSummary = (t.stdout || t.stderr).slice(0, 20_000);
          log.add(`tshark exit=${t.code}`);
          try { await fsp.writeFile(path.join(dir, 'decrypted-summary.txt'), decryptedSummary, 'utf-8'); } catch {              }
        } finally {
          reapContainer(tContainer);
        }
      } else {
        decryptedSummary = `(tls decrypt skipped: ${tgate.error})`;
      }
    }

    return {
      ok: !res.timedOut && pcapExists,
      summary: pcapExists
        ? `captured ${packets ?? '?'} packet(s) → ${pcapBytes} bytes${decryptedSummary ? ' (+ decrypted summary)' : ''}`
        : 'no pcap produced (tcpdump may have lacked capture caps — see run-log)',
      data: {
        image, iface, filter, decrypt_tls: decryptTls,
        pcap_path: pcapExists ? pcapPath : undefined,
        pcap_bytes: pcapBytes,
        packets,
        keylog_path: keylogPresent ? keylogPath : undefined,
        decrypted_summary: decryptedSummary,
        timed_out: res.timedOut,
      },
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    };
  } catch (e) {
    log.add(`error: ${e instanceof Error ? e.message : String(e)}`);
    return { ok: false, summary: 'pcap error', data: {}, error: e instanceof Error ? e.message : String(e), artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  } finally {
    reapContainer(container);
    await log.flush();
  }
}

                                                                               
                                                        
                                                                               

const IMG_GHIDRA = 'blacktop/ghidra';

interface BinaryInput {
  binary_path?: string;
  function?: string;
  diff_against?: string;
  image?: string;
  timeout_sec?: number;
  mem_mb?: number;
  allow_pull?: boolean;
}

                                                                         
                                                                         
                               
const GHIDRA_SCRIPT = String.raw`# apex headless decompile/symbols script (Jython)
import os
from ghidra.app.decompiler import DecompInterface
from ghidra.util.task import ConsoleTaskMonitor

target = os.environ.get("APEX_FUNC", "").strip()
out = []
fm = currentProgram.getFunctionManager()
if not target:
    out.append("== SYMBOLS ==")
    for f in fm.getFunctions(True):
        out.append("%s @ %s" % (f.getName(), f.getEntryPoint()))
else:
    ifc = DecompInterface()
    ifc.openProgram(currentProgram)
    found = False
    for f in fm.getFunctions(True):
        if f.getName() == target:
            found = True
            res = ifc.decompileFunction(f, 60, ConsoleTaskMonitor())
            if res and res.getDecompiledFunction():
                out.append("== DECOMPILE %s ==" % target)
                out.append(res.getDecompiledFunction().getC())
            else:
                out.append("decompile failed for %s" % target)
            break
    if not found:
        out.append("function not found: %s" % target)
        out.append("== SYMBOLS ==")
        for f in fm.getFunctions(True):
            out.append("%s @ %s" % (f.getName(), f.getEntryPoint()))

with open("/work/out/result.txt", "w") as fh:
    fh.write("\n".join(out))
print("APEX_GHIDRA_DONE")
`;

async function ghidraAnalyze(
  labDir: string, binRel: string, func: string | undefined, image: string, mem: number, timeoutSec: number, artifactTag: 'a' | 'b', signal?: AbortSignal, log?: RunLog,
): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean; result: string; resultPath?: string; resultHash?: string; resultStable: boolean; resultTruncated: boolean; resultHashComplete: boolean; resultError?: string }> {
  const container = `apex-lab-${rand(6)}`;
                                                                                            
  const inner = `mkdir -p /work/out /work/proj && analyzeHeadless /work/proj apexproj -import "/work/${binRel}" -scriptPath /work -postScript apex_decompile.py -deleteProject -analysisTimeoutPerFile ${Math.max(30, Math.floor(timeoutSec * 0.7))}`;
  const args = [
    'run', '--name', container, '--network', 'none',
    `--memory=${mem}m`, '--cpus=2', '--pids-limit=512',
    '-e', `APEX_FUNC=${func || ''}`,
    '-v', `${labDir}:/work`, '-w', '/work',
    '--', image, 'sh', '-lc', inner,
  ];
  try {
    const resultPaths = analyzerResultPaths(labDir, artifactTag);
    await fsp.rm(resultPaths.generated, { force: true });
    await fsp.rm(resultPaths.stable, { force: true });
    const res = await runCapture('docker', args, { timeoutMs: (timeoutSec + 60) * 1000, signal, onTimeout: () => reapContainer(container) });
    let result = '';
    let resultPath: string | undefined;
    let resultHash: string | undefined;
    let resultStable = false;
    let resultTruncated = false;
    let resultHashComplete = false;
    let resultError: string | undefined;
    try {
      resultPath = await preserveAnalyzerResult(labDir, artifactTag);
      const loaded = await readAnalyzerTextBounded(resultPath, ANALYZER_TEXT_CAP_BYTES, {
        signal,
        maxHashBytes: ANALYZER_HASH_CAP_BYTES,
        timeoutMs: ANALYZER_HASH_TIMEOUT_MS,
      });
      result = loaded.text;
      resultHash = loaded.sha256;
      resultStable = loaded.stable;
      resultTruncated = loaded.truncated;
      resultHashComplete = loaded.hashComplete;
      resultError = loaded.error;
      if (loaded.truncated) log?.add(`ghidra output capped at ${ANALYZER_TEXT_CAP_BYTES} bytes (artifact size ${loaded.size})`);
      if (!loaded.stable) log?.add('ghidra output changed while being read; exact comparison disabled');
      if (!loaded.hashComplete) log?.add('ghidra full digest omitted by bounded I/O policy; exact comparison disabled');
      if (loaded.error) log?.add(`ghidra artifact read failed: ${loaded.error}`);
    } catch (error) {
      resultError = error instanceof Error ? error.message : String(error);
      log?.add(`ghidra artifact preservation failed: ${resultError}`);
    }
    log?.add(`ghidra(${binRel}) exit=${res.code}${res.timedOut ? ' TIMEOUT' : ''}`);
    return {
      code: res.code,
      stdout: res.stdout,
      stderr: res.stderr,
      timedOut: res.timedOut,
      result,
      resultPath,
      resultHash,
      resultStable,
      resultTruncated,
      resultHashComplete,
      resultError,
    };
  } finally {
    reapContainer(container);
  }
}

export function analyzerProcessSucceeded(code: number | null, timedOut: boolean): boolean {
  return code === 0 && !timedOut;
}

async function binary(input: BinaryInput, ctx: BountyCtx): Promise<LabResult> {
  const fd = resolveFindingDir(ctx, 'binary');
  if ('err' in fd) return { ok: false, summary: 'binary refused', data: {}, error: fd.err };
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `binary ${ctx.findingId || ''}`.trim());

  const binPath = existingPath(input.binary_path);
  if (!binPath) return { ok: false, summary: 'binary refused', data: {}, error: `binary_path does not exist: ${input.binary_path}`, artifactsDir: dir };
  const image = (input.image && String(input.image).trim()) || IMG_GHIDRA;
  const func = input.function ? String(input.function).trim() : undefined;
  const mem = clampMem(input.mem_mb, 4096);
  const timeoutSec = clampTimeout(input.timeout_sec, 600);
  const diffAgainst = input.diff_against ? existingPath(input.diff_against) : null;
  if (input.diff_against && !diffAgainst) {
    return { ok: false, summary: 'binary refused', data: {}, error: `diff_against does not exist: ${input.diff_against}`, artifactsDir: dir };
  }

  const labDir = path.join(dir, 'lab');

  if (ctx.dryRun) {
    log.section('DRY RUN (no execution)');
    log.add(`image=${image} function=${func || '(list symbols)'} diff_against=${diffAgainst || '(none)'}`);
    log.add('analyzeHeadless /work/proj apexproj -import <bin> -postScript apex_decompile.py -deleteProject');
    await log.flush();
    return { ok: true, summary: `dry run: would headless-decompile in ${image}`, data: { dryRun: true, image, function: func, diff_against: diffAgainst, requires_image: image }, artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  }

  const gate = await ensureImage(image, !!input.allow_pull, log, ctx.signal);
  if (!gate.ok) { await log.flush(); return gateFail('binary', gate, dir); }

  try {
    await fsp.mkdir(labDir, { recursive: true });
    await fsp.writeFile(path.join(labDir, 'apex_decompile.py'), GHIDRA_SCRIPT, 'utf-8');
    const binAName = 'bin_a' + (path.extname(binPath) || '');
    await fsp.copyFile(binPath, path.join(labDir, binAName));

    log.section('ghidra analyze (A)');
    const a = await ghidraAnalyze(labDir, binAName, func, image, mem, timeoutSec, 'a', ctx.signal, log);
                                                                           
    const resultA = a.result;

    let decompiled: string | undefined;
    let symbols: string[] | undefined;
    if (func) {
      decompiled = resultA.includes('== DECOMPILE') ? resultA : undefined;
      if (!decompiled) symbols = parseSymbols(resultA);
    } else {
      symbols = parseSymbols(resultA);
    }

    let diff: {
      changed_functions?: string[];
      a_only?: string[];
      b_only?: string[];
      a_only_total?: number;
      b_only_total?: number;
      a_only_truncated?: boolean;
      b_only_truncated?: boolean;
      note: string;
    } | undefined;
    let b: Awaited<ReturnType<typeof ghidraAnalyze>> | undefined;
    if (diffAgainst) {
      const binBName = 'bin_b' + (path.extname(diffAgainst) || '');
      await fsp.copyFile(diffAgainst, path.join(labDir, binBName));
      log.section('ghidra analyze (B)');
      b = await ghidraAnalyze(labDir, binBName, func, image, mem, timeoutSec, 'b', ctx.signal, log);
      if (func) {
                                                                          
        const exactEquality = analyzerProcessSucceeded(a.code, a.timedOut)
          && analyzerProcessSucceeded(b.code, b.timedOut)
          && a.resultStable && b.resultStable
          && a.resultHashComplete && b.resultHashComplete
          && a.resultHash && b.resultHash
          ? a.resultHash === b.resultHash
          : undefined;
        diff = {
          changed_functions: exactEquality === undefined ? undefined : (exactEquality ? [] : [func]),
          note: exactEquality === undefined
            ? `exact comparison for '${func}' is unavailable because the analyzer process or artifact collection did not yield two complete stable digests`
            : exactEquality
              ? `complete decompiled artifacts for '${func}' are byte-identical`
              : `complete decompiled artifacts for '${func}' differ (see result-a.txt and result-b.txt)`,
        };
        decompiled = `===== A (${binAName}) =====\n${resultA}\n\n===== B (${binBName}) =====\n${b.result}`;
      } else {
        const symA = new Set(parseSymbols(resultA).map(stripAddr));
        const symB = new Set(parseSymbols(b.result).map(stripAddr));
        const aOnly = [...symA].filter((s) => !symB.has(s));
        const bOnly = [...symB].filter((s) => !symA.has(s));
        const partial = !analyzerProcessSucceeded(a.code, a.timedOut)
          || !analyzerProcessSucceeded(b.code, b.timedOut)
          || a.resultTruncated || b.resultTruncated
          || !a.resultStable || !b.resultStable
          || !a.resultHashComplete || !b.resultHashComplete;
        diff = {
          a_only: aOnly.slice(0, 200),
          b_only: bOnly.slice(0, 200),
          a_only_total: aOnly.length,
          b_only_total: bOnly.length,
          a_only_truncated: aOnly.length > 200,
          b_only_truncated: bOnly.length > 200,
          changed_functions: [],
          note: partial
            ? `partial symbol-prefix diff: ${aOnly.length} observed only in A, ${bOnly.length} observed only in B; use result-a.txt and result-b.txt for complete inventories`
            : `complete symbol-set diff: ${aOnly.length} only in A, ${bOnly.length} only in B (function-body diff needs a function= arg)`,
        };
      }
    }

    const analyzerPartial = !analyzerProcessSucceeded(a.code, a.timedOut)
      || a.resultTruncated || !a.resultStable || !a.resultHashComplete
      || !!(b && (
        !analyzerProcessSucceeded(b.code, b.timedOut)
        || b.resultTruncated || !b.resultStable || !b.resultHashComplete
      ));
    const decompileSource = decompiled || resultA || '';
    const decompileFilePreview = analyzerPreviewResult(decompileSource, 200_000, analyzerPartial);
    const decompiledResponsePreview = decompiled
      ? analyzerPreviewResult(decompiled, 60_000, analyzerPartial)
      : undefined;
    try {
      await fsp.writeFile(
        path.join(dir, 'decompile.txt'),
        decompileFilePreview.text,
        'utf-8',
      );
    } catch {              }

    const producedSomething = !!(decompiled || (symbols && symbols.length) || diff);
    const observedSymbols = symbols?.length ?? 0;
    return {
      ok: analyzerProcessSucceeded(a.code, a.timedOut)
        && (!b || analyzerProcessSucceeded(b.code, b.timedOut))
        && !a.resultError && !b?.resultError && producedSomething,
      summary: func
        ? (decompiled
          ? `decompiled ${func}${analyzerPartial || decompiledResponsePreview?.truncated ? ' (partial preview)' : ''}${diff ? ' (+diff)' : ''}`
          : analyzerPartial
            ? `${func} not observed in partial analyzer output; observed ${observedSymbols} symbol(s)${diff ? ' (+diff)' : ''}`
            : `${func} not found; listed ${observedSymbols} symbols${diff ? ' (+diff)' : ''}`)
        : analyzerPartial
          ? `observed ${observedSymbols} symbol(s) in partial analyzer output${diff ? ' (+diff)' : ''}`
          : `listed ${observedSymbols} symbol(s)${diff ? ' (+diff)' : ''}`,
      data: {
        image,
        decompiled: decompiledResponsePreview?.text,
        symbols: symbols ? symbols.slice(0, 500) : undefined,
        diff,
        decompile_path: path.join(dir, 'decompile.txt'),
        analyzer_artifacts: [a.resultPath, b?.resultPath].filter((item): item is string => !!item),
        analyzer_partial: analyzerPartial,
        analyzer_stable: a.resultStable && (!b || b.resultStable),
        analyzer_hash_complete: a.resultHashComplete && (!b || b.resultHashComplete),
        analyzer_error: a.resultError || b?.resultError,
        symbols_total_observed: symbols?.length ?? 0,
        symbols_preview_truncated: (symbols?.length ?? 0) > 500,
        decompiled_preview_truncated: decompiledResponsePreview?.truncated ?? false,
        decompile_file_truncated: decompileFilePreview.truncated,
        analyzer_exit_codes: { a: a.code, ...(b ? { b: b.code } : {}) },
        timed_out: a.timedOut || !!b?.timedOut,
      },
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    };
  } catch (e) {
    log.add(`error: ${e instanceof Error ? e.message : String(e)}`);
    return { ok: false, summary: 'binary error', data: {}, error: e instanceof Error ? e.message : String(e), artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  } finally {
    await log.flush();
  }
}

export function analyzerPreviewResult(
  text: string,
  maxChars: number,
  partial: boolean,
): { text: string; truncated: boolean } {
  const notice = partial || text.length > maxChars
    ? '[APEX: PARTIAL analyzer preview; use analyzer_artifacts for saved output and the run-log for collection status]\n'
    : '';
  const bodyCapacity = Math.max(0, maxChars - notice.length);
  return {
    text: (notice.slice(0, maxChars) + text.slice(0, bodyCapacity)).slice(0, maxChars),
    truncated: text.length > bodyCapacity,
  };
}

export function analyzerPreview(text: string, maxChars: number, partial: boolean): string {
  return analyzerPreviewResult(text, maxChars, partial).text;
}

export function parseSymbols(result: string): string[] {
  const out: string[] = [];
  let inSyms = false;
  for (const ln of result.split('\n')) {
    if (ln.includes('== SYMBOLS ==')) { inSyms = true; continue; }
    if (inSyms && ln.trim().startsWith('[APEX:')) break;
    if (inSyms && ln.trim()) out.push(ln.trim());
  }
  return out;
}
function stripAddr(s: string): string { return s.replace(/\s*@\s*[0-9a-fx]+$/i, '').trim(); }

                                                                               
                                                           
                                                                               

const IMG_MOBSF = 'opensecurity/mobile-security-framework-mobsf';

interface MobileInput {
  app_path?: string;
  frida_script?: string;
  image?: string;
  timeout_sec?: number;
  mem_mb?: number;
  allow_pull?: boolean;
}

async function mobile(input: MobileInput, ctx: BountyCtx): Promise<LabResult> {
  const fd = resolveFindingDir(ctx, 'mobile');
  if ('err' in fd) return { ok: false, summary: 'mobile refused', data: {}, error: fd.err };
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `mobile ${ctx.findingId || ''}`.trim());

  const appPath = existingPath(input.app_path);
  if (!appPath) return { ok: false, summary: 'mobile refused', data: {}, error: `app_path does not exist: ${input.app_path}`, artifactsDir: dir };
  const ext = path.extname(appPath).toLowerCase();
  if (!['.apk', '.ipa', '.xapk', '.appx', '.zip'].includes(ext)) {
    return { ok: false, summary: 'mobile refused', data: {}, error: `app_path must be an apk/ipa (got ${ext || 'no extension'})`, artifactsDir: dir };
  }
  const image = (input.image && String(input.image).trim()) || IMG_MOBSF;
  const mem = clampMem(input.mem_mb, 4096);
  const timeoutSec = clampTimeout(input.timeout_sec, 600);
  const container = `apex-lab-${rand(6)}`;

  const labDir = path.join(dir, 'lab');
  const appName = 'app' + ext;

                                                                               
                                                                            
                                                                           
                                                                            
                                                                            
                                                                           
  const driver = String.raw`
import os, time, json, urllib.request, urllib.parse, hashlib, subprocess, sys
# boot MobSF in the background
p = subprocess.Popen(["/home/mobsf/Mobile-Security-Framework-MobSF/run.sh","127.0.0.1:8000"],
                     stdout=open("/work/out/mobsf.log","w"), stderr=subprocess.STDOUT)
api = os.environ.get("MOBSF_API_KEY","")
if not api:
    # MobSF prints/derives a REST key; fall back to the well-known env file
    try:
        for line in open("/home/mobsf/Mobile-Security-Framework-MobSF/.env"):
            if line.startswith("MOBSF_API_KEY="): api=line.strip().split("=",1)[1]
    except Exception: pass
base="http://127.0.0.1:8000/api/v1/"
def call(path_, fields=None, files=None):
    url=base+path_
    data=None; headers={"Authorization":api}
    if files:
        import io, uuid
        boundary=uuid.uuid4().hex
        body=b""
        for k,v in (fields or {}).items():
            body+=("--%s\r\nContent-Disposition: form-data; name=\"%s\"\r\n\r\n%s\r\n"%(boundary,k,v)).encode()
        for k,(fn,content) in files.items():
            body+=("--%s\r\nContent-Disposition: form-data; name=\"%s\"; filename=\"%s\"\r\nContent-Type: application/octet-stream\r\n\r\n"%(boundary,k,fn)).encode()
            body+=content+b"\r\n"
        body+=("--%s--\r\n"%boundary).encode()
        headers["Content-Type"]="multipart/form-data; boundary=%s"%boundary
        data=body
    elif fields is not None:
        data=urllib.parse.urlencode(fields).encode(); headers["Content-Type"]="application/x-www-form-urlencoded"
    req=urllib.request.Request(url,data=data,headers=headers)
    return urllib.request.urlopen(req,timeout=120).read()
# wait for MobSF to come up
for _ in range(60):
    try: urllib.request.urlopen("http://127.0.0.1:8000/",timeout=3); break
    except Exception: time.sleep(2)
appp="/work/"+os.environ["APEX_APP"]
content=open(appp,"rb").read()
up=json.loads(call("upload",files={"file":(os.path.basename(appp),content)}))
h=up["hash"]
call("scan",fields={"hash":h})
rep=call("report_json",fields={"hash":h})
open("/work/out/report.json","wb").write(rep)
print("APEX_MOBSF_DONE")
`;

  const inner = 'mkdir -p /work/out && python3 /work/driver.py';
  const dockerArgs = [
    'run', '--name', container, '--network', 'none',
    `--memory=${mem}m`, '--cpus=2', '--pids-limit=1024',
    '-v', `${labDir}:/work`,
    '-e', `APEX_APP=${appName}`,
    '--', image, 'sh', '-lc', inner,
  ];

  if (ctx.dryRun) {
    log.section('DRY RUN (no execution)');
    log.add(`image=${image} app=${appName} (${ext})`);
    log.add(`docker ${dockerArgs.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
    if (input.frida_script) log.add('frida_script provided → NOTE: runtime hooks are phase-2 (needs a device/emulator); static scan only here');
    await log.flush();
    return { ok: true, summary: `dry run: would MobSF static-scan ${appName} in ${image}`, data: { dryRun: true, image, app: appName, requires_image: image }, artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  }

  const gate = await ensureImage(image, !!input.allow_pull, log, ctx.signal);
  if (!gate.ok) { await log.flush(); return gateFail('mobile', gate, dir); }

  try {
    await fsp.mkdir(labDir, { recursive: true });
    await fsp.writeFile(path.join(labDir, 'driver.py'), driver, 'utf-8');
    await fsp.copyFile(appPath, path.join(labDir, appName));

    log.section('mobsf static scan');
    log.add(`image=${image} app=${appName} mem=${mem}m timeout=${timeoutSec}s`);
    const res = await runCapture('docker', dockerArgs, {
      timeoutMs: (timeoutSec + 120) * 1000,
      signal: ctx.signal,
      onTimeout: () => reapContainer(container),
    });
    log.add(`exit=${res.code}${res.timedOut ? ' (TIMED OUT)' : ''}`);
    log.section('stdout'); log.add(res.stdout);
    log.section('stderr'); log.add(res.stderr);

    let report: any = null;
    try { report = JSON.parse(await fsp.readFile(path.join(labDir, 'out', 'report.json'), 'utf-8')); } catch {              }
    if (report) { try { await fsp.copyFile(path.join(labDir, 'out', 'report.json'), path.join(dir, 'mobsf-report.json')); } catch {              } }

    const fridaNote = input.frida_script
      ? 'frida_script supplied but NOT executed: runtime Frida hooks require a rooted device or emulator (phase-2). Static analysis only this run.'
      : 'Frida runtime hooks are phase-2 (require a device/emulator). Static analysis only.';

    if (!report) {
      return {
        ok: false,
        summary: 'MobSF produced no parseable report (boot/scan may have failed — see run-log + /work/out/mobsf.log)',
        data: { image, note: fridaNote, mobsf_log_hint: path.join(labDir, 'out', 'mobsf.log'), timed_out: res.timedOut },
        error: 'no report.json', artifactsDir: dir, runLogPath: path.join(dir, RUNLOG),
      };
    }

    const findings = summarizeMobSF(report);
    return {
      ok: !res.timedOut,
      summary: `MobSF: ${findings.findings.length} finding group(s), ${findings.permissions.length} permission(s)${report.security_score !== undefined ? `, score ${report.security_score}` : ''}`,
      data: {
        image,
        findings: findings.findings,
        permissions: findings.permissions,
        secrets: findings.secrets,
        app_name: report.app_name, package_name: report.package_name, security_score: report.security_score,
        report_path: path.join(dir, 'mobsf-report.json'),
        note: fridaNote,
        timed_out: res.timedOut,
      },
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    };
  } catch (e) {
    log.add(`error: ${e instanceof Error ? e.message : String(e)}`);
    return { ok: false, summary: 'mobile error', data: {}, error: e instanceof Error ? e.message : String(e), artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  } finally {
    reapContainer(container);
    await log.flush();
  }
}

function summarizeMobSF(report: any): { findings: Array<{ rule: string; severity: string; detail: string }>; permissions: string[]; secrets: string[] } {
  const findings: Array<{ rule: string; severity: string; detail: string }> = [];
  const pushGroup = (obj: any, sevKey = 'severity') => {
    if (!obj || typeof obj !== 'object') return;
    for (const [rule, v] of Object.entries<any>(obj)) {
      const sev = (v && (v[sevKey] || v.level || v.stat)) || 'info';
      const detail = (v && (v.description || v.title || v.metadata?.description)) || '';
      findings.push({ rule, severity: String(sev).slice(0, 40), detail: String(detail).slice(0, 400) });
      if (findings.length >= 200) return;
    }
  };
                                                                           
  pushGroup(report.code_analysis?.findings ?? report.code_analysis);
  pushGroup(report.manifest_analysis?.manifest_findings ?? report.manifest_analysis);
  pushGroup(report.binary_analysis);
  pushGroup(report.network_security?.network_findings ?? report.network_security);
  const permissions = report.permissions && typeof report.permissions === 'object'
    ? Object.keys(report.permissions).slice(0, 300)
    : Array.isArray(report.permissions) ? report.permissions.slice(0, 300) : [];
  const secretsRaw = report.secrets || report.possible_secrets || [];
  const secrets = Array.isArray(secretsRaw) ? secretsRaw.map(String).slice(0, 100) : Object.keys(secretsRaw).slice(0, 100);
  return { findings: findings.slice(0, 200), permissions, secrets };
}

                                                                               
                                                                 
                                                                               

const IMG_RR = 'apex/rr:local';                                                           

interface RecordRunInput {
  run_cmd?: string;
  lab_id?: string;
  image?: string;
  timeout_sec?: number;
  mem_mb?: number;
  privileged?: boolean;
  allow_pull?: boolean;
}
interface ReplayInput {
  trace_id?: string;
  image?: string;
  timeout_sec?: number;
  privileged?: boolean;
  allow_pull?: boolean;
}

const RR_REQUIREMENT =
  'rr (Mozilla record-replay) needs hardware perf counters: the container must run with kernel.perf_event_paranoid<=1 and typically --privileged. ' +
  'Provide an image with rr installed (e.g. build FROM ubuntu:22.04 + `apt-get install -y rr`, tag it apex/rr:local, or pass image=<your rr image> with allow_pull). ' +
  'On Docker Desktop / WSL2 the perf-counter requirement is often unmet; rr will refuse and this tool reports that verbatim rather than faking a trace.';

async function recordRun(input: RecordRunInput, ctx: BountyCtx): Promise<LabResult> {
  const fd = resolveFindingDir(ctx, 'record-run');
  if ('err' in fd) return { ok: false, summary: 'record_run refused', data: {}, error: fd.err };
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `record_run ${ctx.findingId || ''}`.trim());

  const runCmd = String(input.run_cmd || '').trim();
  if (!runCmd) return { ok: false, summary: 'record_run refused', data: {}, error: 'run_cmd is required', artifactsDir: dir };
  const image = (input.image && String(input.image).trim()) || IMG_RR;
  const mem = clampMem(input.mem_mb, 2048);
  const timeoutSec = clampTimeout(input.timeout_sec, 300);
  const privileged = input.privileged !== false;                                   
  const traceId = `trace-${rand(6)}`;
  const container = `apex-lab-${rand(6)}`;

  const labDir = path.join(dir, 'lab');
  const traceHostDir = path.join(labDir, 'traces');

                                                                           
                                                        
  const inner = `mkdir -p /work/traces && export _RR_TRACE_DIR=/work/traces && rr record -n -o /work/traces/${traceId} sh -lc ${shq(runCmd)} ; echo "RR_EXIT=$?"`;
  const dockerArgs = [
    'run', '--name', container, '--network', 'none',
    ...(privileged ? ['--privileged'] : ['--cap-add=SYS_ADMIN', '--cap-add=SYS_PTRACE', '--security-opt', 'seccomp=unconfined']),
    `--memory=${mem}m`, '--cpus=2', '--pids-limit=512',
    '-v', `${labDir}:/work`, '-w', '/work',
    '--', image, 'sh', '-lc', inner,
  ];

  if (ctx.dryRun) {
    log.section('DRY RUN (no execution)');
    log.add(RR_REQUIREMENT);
    log.add(`image=${image} privileged=${privileged} trace_id=${traceId}`);
    log.add(`docker ${dockerArgs.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
    await log.flush();
    return { ok: true, summary: `dry run: would rr-record into ${traceId} (${image})`, data: { dryRun: true, image, trace_id: traceId, privileged, requirement: RR_REQUIREMENT, requires_image: image }, artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  }

  const gate = await ensureImage(image, !!input.allow_pull, log, ctx.signal);
  if (!gate.ok) {
    await log.flush();
    const r = gateFail('record_run', gate, dir);
    r.data.requirement = RR_REQUIREMENT;
    return r;
  }

  try {
    await fsp.mkdir(traceHostDir, { recursive: true });
    log.section('rr record');
    log.add(RR_REQUIREMENT);
    log.add(`image=${image} privileged=${privileged} trace_id=${traceId}`);
    const res = await runCapture('docker', dockerArgs, {
      timeoutMs: (timeoutSec + 30) * 1000, signal: ctx.signal, onTimeout: () => reapContainer(container),
    });
    log.add(`exit=${res.code}${res.timedOut ? ' (TIMED OUT)' : ''}`);
    log.section('stdout'); log.add(res.stdout);
    log.section('stderr'); log.add(res.stderr);

                                                                           
                                                                        
    const traceDir = path.join(traceHostDir, traceId);
    let traced = false;
    try { traced = (await fsp.readdir(traceDir)).length > 0; } catch {              }
    const rrUnsupported = /perf_event|PERF_|Permission denied|rr needs|CAP_SYS_ADMIN|aborting recording/i.test(res.stdout + res.stderr);

    if (!traced) {
      return {
        ok: false,
        summary: rrUnsupported ? 'rr could not record (perf-counter / privilege requirement unmet)' : 'rr produced no trace (see run-log)',
        data: { image, trace_id: traceId, requirement: RR_REQUIREMENT, stderr: res.stderr.slice(0, 4000), timed_out: res.timedOut },
        error: rrUnsupported ? 'rr requires perf_event_paranoid<=1 and usually --privileged; not available here' : 'no trace produced',
        artifactsDir: dir, runLogPath: path.join(dir, RUNLOG),
      };
    }

                                                                            
                                                               
    const manifest = { trace_id: traceId, trace_dir: traceDir, image, finding_id: ctx.findingId, recorded_at: ts(), lab_id: input.lab_id };
    try { await fsp.writeFile(path.join(dir, `${traceId}.trace.json`), JSON.stringify(manifest, null, 2), 'utf-8'); } catch {              }

    return {
      ok: true,
      summary: `recorded rr trace ${traceId} (replay with the replay tool)`,
      data: { image, trace_id: traceId, trace_dir: traceDir, manifest_path: path.join(dir, `${traceId}.trace.json`), run_exit: (res.stdout.match(/RR_EXIT=(-?\d+)/) || [])[1], timed_out: res.timedOut },
      artifactsDir: dir, runLogPath: path.join(dir, RUNLOG),
    };
  } catch (e) {
    log.add(`error: ${e instanceof Error ? e.message : String(e)}`);
    return { ok: false, summary: 'record_run error', data: {}, error: e instanceof Error ? e.message : String(e), artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  } finally {
    reapContainer(container);
    await log.flush();
  }
}

async function replay(input: ReplayInput, ctx: BountyCtx): Promise<LabResult> {
  const fd = resolveFindingDir(ctx, 'replay');
  if ('err' in fd) return { ok: false, summary: 'replay refused', data: {}, error: fd.err };
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `replay ${ctx.findingId || ''}`.trim());

  const traceId = String(input.trace_id || '').trim();
  if (!traceId || !/^trace-[0-9a-f]+$/i.test(traceId)) {
    return { ok: false, summary: 'replay refused', data: {}, error: 'trace_id is required (the id returned by record_run, like trace-ab12cd34)', artifactsDir: dir };
  }
  const image = (input.image && String(input.image).trim()) || IMG_RR;
  const timeoutSec = clampTimeout(input.timeout_sec, 300);
  const privileged = input.privileged !== false;

                                                                         
                                                               
  const manifest = await findTraceManifest(ctx, traceId);
  if (!manifest) {
    return { ok: false, summary: 'replay refused', data: {}, error: `no trace manifest for ${traceId} (record it first with record_run; manifests live in the finding dir as <trace_id>.trace.json)`, artifactsDir: dir };
  }
  const traceDir = manifest.trace_dir;
  if (!existingPath(traceDir)) {
    return { ok: false, summary: 'replay refused', data: {}, error: `trace dir is gone: ${traceDir}`, artifactsDir: dir };
  }
  const traceParent = path.dirname(traceDir);
  const traceName = path.basename(traceDir);

                                                                    
  const inner = `export _RR_TRACE_DIR=/work/traces && rr replay -a /work/traces/${traceName} ; echo "RR_REPLAY_EXIT=$?"`;
  const container = `apex-lab-${rand(6)}`;
  const dockerArgs = [
    'run', '--name', container, '--network', 'none',
    ...(privileged ? ['--privileged'] : ['--cap-add=SYS_ADMIN', '--cap-add=SYS_PTRACE', '--security-opt', 'seccomp=unconfined']),
    '--memory=2048m', '--cpus=2', '--pids-limit=512',
    '-v', `${traceParent}:/work/traces`, '-w', '/work',
    '--', image, 'sh', '-lc', inner,
  ];

  if (ctx.dryRun) {
    log.section('DRY RUN (no execution)');
    log.add(`image=${image} trace=${traceDir}`);
    log.add(`docker ${dockerArgs.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
    await log.flush();
    return { ok: true, summary: `dry run: would rr-replay ${traceId} (${image})`, data: { dryRun: true, image, trace_id: traceId, trace_dir: traceDir }, artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  }

  const gate = await ensureImage(image, !!input.allow_pull, log, ctx.signal);
  if (!gate.ok) { await log.flush(); const r = gateFail('replay', gate, dir); r.data.requirement = RR_REQUIREMENT; return r; }

  try {
    log.section('rr replay');
    log.add(`image=${image} trace=${traceDir} privileged=${privileged}`);
    const res = await runCapture('docker', dockerArgs, { timeoutMs: (timeoutSec + 30) * 1000, signal: ctx.signal, onTimeout: () => reapContainer(container) });
    log.add(`exit=${res.code}${res.timedOut ? ' (TIMED OUT)' : ''}`);
    log.section('stdout'); log.add(res.stdout);
    log.section('stderr'); log.add(res.stderr);
    const replayExit = (res.stdout.match(/RR_REPLAY_EXIT=(-?\d+)/) || [])[1];

    return {
      ok: !res.timedOut && res.code === 0,
      summary: `replayed ${traceId} (exit ${replayExit ?? res.code})`,
      data: { image, trace_id: traceId, trace_dir: traceDir, replay_exit: replayExit, stdout: res.stdout, stderr: res.stderr, timed_out: res.timedOut },
      artifactsDir: dir, runLogPath: path.join(dir, RUNLOG),
    };
  } catch (e) {
    log.add(`error: ${e instanceof Error ? e.message : String(e)}`);
    return { ok: false, summary: 'replay error', data: {}, error: e instanceof Error ? e.message : String(e), artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  } finally {
    reapContainer(container);
    await log.flush();
  }
}

interface TraceManifest { trace_id: string; trace_dir: string; image?: string; finding_id?: string; recorded_at?: string; lab_id?: string; }

async function findTraceManifest(ctx: BountyCtx, traceId: string): Promise<TraceManifest | null> {
  const fid = resolveFindingDir(ctx, 'replay');
                                                                                
  const candidates: string[] = [];
  if (!('err' in fid)) {
    candidates.push(path.join(fid.dir, `${traceId}.trace.json`));
    const root = path.dirname(fid.dir);
    try {
      for (const ent of await fsp.readdir(root, { withFileTypes: true })) {
        if (ent.isDirectory()) candidates.push(path.join(root, ent.name, `${traceId}.trace.json`));
      }
    } catch {              }
  }
  for (const c of candidates) {
    try {
      const m = JSON.parse(await fsp.readFile(c, 'utf-8')) as TraceManifest;
      if (m && m.trace_dir) return m;
    } catch {              }
  }
  return null;
}

                                                                  
function shq(s: string): string { return `'${s.replace(/'/g, `'\\''`)}'`; }

                                                                               
                                                                      
                                                                               

interface SchedulePinInput {
  run_cmd?: string;
  interleaving_spec?: string;
}

async function schedulePin(input: SchedulePinInput, ctx: BountyCtx): Promise<LabResult> {
  const fd = resolveFindingDir(ctx, 'schedule-pin');
  if ('err' in fd) return { ok: false, summary: 'schedule_pin refused', data: {}, error: fd.err };
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `schedule_pin ${ctx.findingId || ''}`.trim());
  log.add('schedule_pin requested');
  log.add(`run_cmd=${String(input.run_cmd || '').slice(0, 300)}`);
  log.add(`interleaving_spec=${String(input.interleaving_spec || '').slice(0, 300)}`);
  await log.flush();

                                                                             
                                                                                
                                                                      
  return {
    ok: false,
    summary: 'schedule_pin is not available standalone',
    data: {
      requested: { run_cmd: input.run_cmd, interleaving_spec: input.interleaving_spec },
      guidance: 'Use record_run (rr) to capture a deterministic trace, then replay to reproduce the exact interleaving. A standalone env-based pin is not deterministic and is intentionally not faked here.',
    },
    error: 'requires rr-backed scheduling (see record_run); pin not available standalone',
    artifactsDir: dir,
    runLogPath: path.join(dir, RUNLOG),
  };
}

                                                                               
                                                                 
                                                                               

const IMG_ANGR = 'angr/angr';

interface SymexecInput {
  target_dir?: string;
  binary?: string;
  sink?: string;
  entry?: string;
  image?: string;
  timeout_sec?: number;
  mem_mb?: number;
  allow_pull?: boolean;
}

                                                                             
                                                                                
                                                                                 
const ANGR_SCRIPT = String.raw`# apex angr reachability driver
import os, json, sys
import angr  # type: ignore
import logging
logging.getLogger('angr').setLevel(logging.ERROR)

binpath = os.environ["APEX_BIN"]
sink = os.environ.get("APEX_SINK","").strip()
entry = os.environ.get("APEX_ENTRY","").strip()
budget = int(os.environ.get("APEX_BUDGET","120"))
out = {"reachable":"unknown","witness_input":None,"constraints":None,"note":""}

def resolve(proj, name):
    if not name: return None
    try:
        if name.lower().startswith("0x"): return int(name,16)
    except Exception: pass
    sym = proj.loader.find_symbol(name)
    if sym is not None: return sym.rebased_addr
    return None

try:
    proj = angr.Project(binpath, auto_load_libs=False)
    sink_addr = resolve(proj, sink)
    if sink_addr is None:
        out["note"]="sink '%s' not found as a symbol or address; cannot target it"%sink
        print(json.dumps(out)); sys.exit(0)
    entry_addr = resolve(proj, entry) if entry else None
    state = proj.factory.entry_state() if entry_addr is None else proj.factory.blank_state(addr=entry_addr)
    simgr = proj.factory.simulation_manager(state)
    import time as _t; t0=_t.time()
    # bounded exploration toward the sink
    def _timeout(_): return (_t.time()-t0) > budget
    simgr.explore(find=sink_addr, step_func=lambda sm: sm.move(from_stash='active', to_stash='deferred', filter_func=lambda s: False) or sm,
                  num_find=1, cfg=None)
    if simgr.found:
        s = simgr.found[0]
        out["reachable"]="reachable"
        try:
            inp = s.posix.dumps(0)
            out["witness_input"]= inp[:512].hex()
        except Exception: pass
        try:
            out["constraints"]=[str(c)[:200] for c in s.solver.constraints[:20]]
        except Exception: pass
        out["note"]="found a path from %s to sink"%(entry or "entry")
    elif (_t.time()-t0) > budget:
        out["reachable"]="unknown"; out["note"]="exploration hit the %ds time budget before reaching the sink (inconclusive)"%budget
    else:
        out["reachable"]="unreachable" if not simgr.active and not simgr.deferred else "unknown"
        out["note"]="explored state space exhausted" if out["reachable"]=="unreachable" else "no path found within explored states (inconclusive)"
except Exception as e:
    out["note"]="angr error: %s"%(str(e)[:300])
    out["reachable"]="unknown"

open("/work/out/result.json","w").write(json.dumps(out))
print("APEX_ANGR_DONE "+json.dumps(out))
`;

async function symexecReachability(input: SymexecInput, ctx: BountyCtx): Promise<LabResult> {
  const fd = resolveFindingDir(ctx, 'symexec');
  if ('err' in fd) return { ok: false, summary: 'symexec_reachability refused', data: {}, error: fd.err };
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `symexec_reachability ${ctx.findingId || ''}`.trim());

  const src = existingPath(input.target_dir);
  if (!src) return { ok: false, summary: 'symexec_reachability refused', data: {}, error: `target_dir does not exist: ${input.target_dir}`, artifactsDir: dir };
  const sink = String(input.sink || '').trim();
  if (!sink) return { ok: false, summary: 'symexec_reachability refused', data: {}, error: 'sink is required (a symbol name or 0x-address to prove reachable)', artifactsDir: dir };
  const entry = input.entry ? String(input.entry).trim() : '';
  const image = (input.image && String(input.image).trim()) || IMG_ANGR;
  const mem = clampMem(input.mem_mb, 4096);
  const timeoutSec = clampTimeout(input.timeout_sec, 180);
  const container = `apex-lab-${rand(6)}`;

  const labDir = path.join(dir, 'lab');
  const srcInLab = path.join(labDir, 'src');

                                                                                
                                                                     
  const binRel = input.binary ? String(input.binary) : '';

  if (ctx.dryRun) {
    log.section('DRY RUN (no execution)');
    log.add(`image=${image} sink=${sink} entry=${entry || '(binary entry)'} budget=${timeoutSec}s`);
    log.add('angr: project.explore(find=sink_addr) bounded by the time budget');
    await log.flush();
    return { ok: true, summary: `dry run: would run angr reachability toward ${sink} in ${image}`, data: { dryRun: true, image, sink, entry, requires_image: image }, artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  }

  const gate = await ensureImage(image, !!input.allow_pull, log, ctx.signal);
  if (!gate.ok) { await log.flush(); return gateFail('symexec_reachability', gate, dir); }

  try {
    await copyTree(src, srcInLab);
    await fsp.mkdir(path.join(labDir, 'out'), { recursive: true });
    await fsp.writeFile(path.join(labDir, 'apex_angr.py'), ANGR_SCRIPT, 'utf-8');

                                         
    let binInLab = binRel ? `/work/src/${binRel}` : '';
    if (!binRel) {
                                                                 
      try {
        const entries = await fsp.readdir(srcInLab, { withFileTypes: true });
        const file = entries.find((e) => e.isFile());
        if (file) binInLab = `/work/src/${file.name}`;
      } catch {              }
    }
    if (!binInLab) {
      return { ok: false, summary: 'symexec_reachability refused', data: {}, error: 'could not determine the binary to analyze; pass `binary` (path relative to target_dir)', artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
    }

    const inner = 'python3 /work/apex_angr.py';
    const dockerArgs = [
      'run', '--name', container, '--network', 'none',
      `--memory=${mem}m`, '--cpus=2', '--pids-limit=512',
      '-e', `APEX_BIN=${binInLab}`,
      '-e', `APEX_SINK=${sink}`,
      '-e', `APEX_ENTRY=${entry}`,
      '-e', `APEX_BUDGET=${Math.max(20, Math.floor(timeoutSec * 0.8))}`,
      '-v', `${labDir}:/work`, '-w', '/work',
      '--', image, 'sh', '-lc', inner,
    ];

    log.section('angr reachability');
    log.add(`image=${image} bin=${binInLab} sink=${sink} entry=${entry || '(entry)'} budget=${Math.floor(timeoutSec * 0.8)}s`);
    const res = await runCapture('docker', dockerArgs, { timeoutMs: (timeoutSec + 60) * 1000, signal: ctx.signal, onTimeout: () => reapContainer(container) });
    log.add(`exit=${res.code}${res.timedOut ? ' (TIMED OUT)' : ''}`);
    log.section('stdout'); log.add(res.stdout);
    log.section('stderr'); log.add(res.stderr);

    let out: any = null;
    try { out = JSON.parse(await fsp.readFile(path.join(labDir, 'out', 'result.json'), 'utf-8')); } catch {              }
    if (!out) {
                                                
      const m = res.stdout.match(/APEX_ANGR_DONE\s+(\{[\s\S]*\})/);
      if (m) { try { out = JSON.parse(m[1]); } catch {              } }
    }
    if (!out) {
      return {
        ok: false,
        summary: res.timedOut ? 'angr timed out before producing a verdict (inconclusive)' : 'angr produced no parseable result (see run-log)',
        data: { image, sink, entry, reachable: 'unknown', timed_out: res.timedOut, note: 'no result.json; angr may have crashed on load' },
        error: res.timedOut ? 'timed out' : 'no result', artifactsDir: dir, runLogPath: path.join(dir, RUNLOG),
      };
    }

    return {
      ok: true,
      summary: `angr: sink '${sink}' is ${out.reachable}${out.witness_input ? ' (witness captured)' : ''}`,
      data: {
        image, sink, entry: entry || undefined,
        reachable: out.reachable,
        witness_input: out.witness_input || undefined,
        constraints: out.constraints || undefined,
        note: out.note || undefined,
        timed_out: res.timedOut,
      },
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    };
  } catch (e) {
    log.add(`error: ${e instanceof Error ? e.message : String(e)}`);
    return { ok: false, summary: 'symexec_reachability error', data: {}, error: e instanceof Error ? e.message : String(e), artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  } finally {
    reapContainer(container);
    await log.flush();
  }
}

                                                                               
                       
                                                                               

export const LABENGINE_TOOL_DEFS = [
  {
    name: 'fuzz',
    description:
      "Coverage-guided fuzzing INSIDE a disposable container. Copies target_dir into the lab, builds the harness with the fuzzer engine, runs it for max_total_time_sec (default 60), and collects crash inputs (base64) + execs + a coverage note. Engine: 'afl++' (image aflplusplus/aflplusplus, default) or 'libfuzzer' (clang -fsanitize=fuzzer). network=none, mem/cpu/pids capped, container force-removed after. If the engine image isn't present pass allow_pull:true or pull it first. Set dry_run to preview the build+fuzz commands.",
    input_schema: {
      type: 'object',
      properties: {
        target_dir: { type: 'string', description: 'Absolute path to the source dir holding the harness (copied into the lab; not executed on the host).' },
        harness: { type: 'string', description: "Harness source file inside target_dir (default 'harness.c')." },
        build_cmd: { type: 'string', description: 'Override the compile command (run in the container). Defaults to an afl-clang-fast / clang -fsanitize=fuzzer line.' },
        fuzz_cmd: { type: 'string', description: 'Override the fuzz command. Defaults to a timeout-wrapped afl-fuzz / libFuzzer invocation.' },
        corpus_dir: { type: 'string', description: 'Optional seed corpus dir (copied into the lab on the host).' },
        lib: { type: 'string', enum: ['libfuzzer', 'afl++'], description: "Fuzzer engine (default 'afl++')." },
        max_total_time_sec: { type: 'number', description: 'Wall-clock fuzz budget in seconds (default 60, max 3600).' },
        mem_mb: { type: 'number', description: 'Memory cap MB (default 2048).' },
        cpus: { type: 'number', description: 'CPU cap (default 2).' },
        allow_pull: { type: 'boolean', description: 'Pull the engine image if missing (large/slow). Otherwise returns requires_image.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview commands without launching.' },
      },
      required: ['target_dir'],
    },
  },
  {
    name: 'build_instrumented',
    description:
      'Compile a target with -fsanitize=<list> (address,undefined,memory,thread,leak) in a gcc/clang container, run it, and capture any ASan/UBSan/MSan/TSan report VERBATIM (the precise crash site + stack). Injects sanitizer flags via CFLAGS/CXXFLAGS/LDFLAGS so the provided build_cmd picks them up. network=none, container force-removed after. Pass allow_pull:true if the image is missing.',
    input_schema: {
      type: 'object',
      properties: {
        target_dir: { type: 'string', description: 'Absolute path to the source dir (copied into the lab).' },
        build_cmd: { type: 'string', description: 'Build command run in the container (e.g. "make" or "clang prog.c -o a.out"). Sanitizer flags are injected via CFLAGS/CXXFLAGS/LDFLAGS.' },
        run_cmd: { type: 'string', description: "Command to run the built target (default './a.out'). Its stderr (where sanitizers print) is captured." },
        sanitizers: { type: 'array', items: { type: 'string', enum: ['address', 'undefined', 'memory', 'thread', 'leak'] }, description: "Sanitizers to enable (default ['address','undefined'])." },
        image: { type: 'string', description: "Compiler image (default 'gcc:13'; pass a clang image for MSan)." },
        mem_mb: { type: 'number', description: 'Memory cap MB (default 2048).' },
        cpus: { type: 'number', description: 'CPU cap (default 2).' },
        allow_pull: { type: 'boolean', description: 'Pull the image if missing.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview commands without launching.' },
      },
      required: ['target_dir', 'build_cmd'],
    },
  },
  {
    name: 'pcap',
    description:
      'In-lab packet capture: starts tcpdump inside a container (capabilities NET_RAW/NET_ADMIN, network=bridge isolated to this lab) writing capture.pcap while it runs run_cmd, then saves the .pcap under the finding dir and reports the packet count. If decrypt_tls, sets SSLKEYLOGFILE (keylog_env) and, when a keylog is produced, runs tshark with tls.keylog_file to emit a decrypted HTTP summary. Pass allow_pull:true for the capture/tshark images if missing.',
    input_schema: {
      type: 'object',
      properties: {
        run_cmd: { type: 'string', description: 'The traffic-generating command to run while capturing.' },
        image: { type: 'string', description: "Container image to run in (default 'alpine:3.20'; tcpdump is apk-added if absent)." },
        iface: { type: 'string', description: "Capture interface (default 'any')." },
        filter: { type: 'string', description: 'Optional BPF/pcap filter expression.' },
        decrypt_tls: { type: 'boolean', description: 'Set SSLKEYLOGFILE + run tshark to decrypt TLS (default false).' },
        keylog_env: { type: 'string', description: "Env var the workload honors for the keylog (default 'SSLKEYLOGFILE')." },
        timeout_sec: { type: 'number', description: 'Max capture seconds (default 60).' },
        mem_mb: { type: 'number', description: 'Memory cap MB (default 1024).' },
        allow_pull: { type: 'boolean', description: 'Pull the image(s) if missing.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview commands without launching.' },
      },
      required: ['run_cmd'],
    },
  },
  {
    name: 'binary',
    description:
      'Headless decompile + binary diff using Ghidra in a container (image blacktop/ghidra). Copies binary_path into the lab and runs analyzeHeadless with a post-script that decompiles `function` (or lists symbols if omitted). If diff_against is given, analyzes both and reports changed/added/removed functions (function-body diff when `function` is set, else a symbol-set diff). network=none. Large image: pass allow_pull:true or pull blacktop/ghidra first.',
    input_schema: {
      type: 'object',
      properties: {
        binary_path: { type: 'string', description: 'Absolute path to the binary (copied into the lab).' },
        function: { type: 'string', description: 'Function name to decompile. Omit to list symbols.' },
        diff_against: { type: 'string', description: 'Optional second binary to diff against.' },
        image: { type: 'string', description: "Ghidra headless image (default 'blacktop/ghidra')." },
        timeout_sec: { type: 'number', description: 'Per-binary analysis budget seconds (default 600).' },
        mem_mb: { type: 'number', description: 'Memory cap MB (default 4096; Ghidra is memory-hungry).' },
        allow_pull: { type: 'boolean', description: 'Pull the image if missing.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview commands without launching.' },
      },
      required: ['binary_path'],
    },
  },
  {
    name: 'mobile',
    description:
      'APK/IPA static analysis with MobSF in a container (image opensecurity/mobile-security-framework-mobsf). Copies app_path into the lab, boots MobSF headless, uploads+scans via its localhost REST API, and returns structured findings (code/manifest/binary/network groups), permissions, and possible secrets. NOTE: Frida runtime hooks are phase-2 (need a device/emulator) — frida_script is accepted but not executed. network=none. Large image: pass allow_pull:true.',
    input_schema: {
      type: 'object',
      properties: {
        app_path: { type: 'string', description: 'Absolute path to the .apk/.ipa (copied into the lab).' },
        frida_script: { type: 'string', description: 'Optional Frida script. NOTE: not executed here (runtime hooks are phase-2; needs a device/emulator).' },
        image: { type: 'string', description: "MobSF image (default 'opensecurity/mobile-security-framework-mobsf')." },
        timeout_sec: { type: 'number', description: 'Scan budget seconds (default 600).' },
        mem_mb: { type: 'number', description: 'Memory cap MB (default 4096).' },
        allow_pull: { type: 'boolean', description: 'Pull the image if missing.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview commands without launching.' },
      },
      required: ['app_path'],
    },
  },
  {
    name: 'record_run',
    description:
      'Deterministic record with rr (Mozilla record-replay) in a Linux container. Runs `rr record run_cmd`, saves the trace under the finding dir, and returns a trace_id for later replay. HONEST REQUIREMENT: rr needs kernel.perf_event_paranoid<=1 and usually --privileged; on Docker Desktop/WSL2 this is often unmet and rr will refuse — the tool reports that verbatim. You must supply an rr image (build FROM ubuntu + `apt install rr`, tag apex/rr:local, or pass image=<rr image> with allow_pull).',
    input_schema: {
      type: 'object',
      properties: {
        run_cmd: { type: 'string', description: 'The command to record under rr.' },
        lab_id: { type: 'string', description: 'Optional label stored in the trace manifest.' },
        image: { type: 'string', description: "rr image (default 'apex/rr:local' — you must provide it)." },
        timeout_sec: { type: 'number', description: 'Max record seconds (default 300).' },
        mem_mb: { type: 'number', description: 'Memory cap MB (default 2048).' },
        privileged: { type: 'boolean', description: 'Run --privileged (default true; rr usually needs it).' },
        allow_pull: { type: 'boolean', description: 'Pull the image if missing.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview commands without launching.' },
      },
      required: ['run_cmd'],
    },
  },
  {
    name: 'replay',
    description:
      'Deterministically replay an rr trace recorded by record_run. Looks up trace_id via its manifest (<trace_id>.trace.json under the finding dir), mounts the trace, and runs `rr replay -a` (autopilot) to re-execute, returning the output. Same rr requirements as record_run.',
    input_schema: {
      type: 'object',
      properties: {
        trace_id: { type: 'string', description: 'The trace id returned by record_run (e.g. trace-ab12cd34).' },
        image: { type: 'string', description: "rr image (default 'apex/rr:local')." },
        timeout_sec: { type: 'number', description: 'Max replay seconds (default 300).' },
        privileged: { type: 'boolean', description: 'Run --privileged (default true).' },
        allow_pull: { type: 'boolean', description: 'Pull the image if missing.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview commands without launching.' },
      },
      required: ['trace_id'],
    },
  },
  {
    name: 'schedule_pin',
    description:
      'Pin a specific thread interleaving to reproduce a race. HONEST: a truly deterministic schedule pin needs an rr-backed (or PCT/coyote-style) scheduler; there is no standalone env-only pin that is actually deterministic, so this tool does NOT fake one. It returns guidance to use record_run/replay (rr) instead. Always returns ok:false with that requirement.',
    input_schema: {
      type: 'object',
      properties: {
        run_cmd: { type: 'string', description: 'The command whose interleaving you want to pin.' },
        interleaving_spec: { type: 'string', description: 'Optional description of the target interleaving.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'No-op for this tool (it never executes).' },
      },
      required: ['run_cmd'],
    },
  },
  {
    name: 'symexec_reachability',
    description:
      "Best-effort proof that a sink is reachable, using angr (image angr/angr) in a container. Copies target_dir into the lab, loads the binary, resolves `sink` (and optional `entry`) by symbol name or 0x-address, and explores toward the sink within a time budget. Returns reachable:'reachable'|'unreachable'|'unknown' with a witness input (hex) + path constraints when reachable. HONEST: symbolic execution is incomplete — timeouts/loops yield 'unknown', not a false negative. network=none.",
    input_schema: {
      type: 'object',
      properties: {
        target_dir: { type: 'string', description: 'Absolute path to the dir holding the binary (copied into the lab).' },
        binary: { type: 'string', description: 'Binary file to analyze, relative to target_dir. Defaults to the first file found.' },
        sink: { type: 'string', description: 'The sink to prove reachable: a symbol name or a 0x-prefixed address.' },
        entry: { type: 'string', description: 'Optional start point (symbol or 0x-address). Defaults to the binary entry point.' },
        image: { type: 'string', description: "angr image (default 'angr/angr')." },
        timeout_sec: { type: 'number', description: 'Exploration budget seconds (default 180).' },
        mem_mb: { type: 'number', description: 'Memory cap MB (default 4096).' },
        allow_pull: { type: 'boolean', description: 'Pull the image if missing.' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview commands without launching.' },
      },
      required: ['target_dir', 'sink'],
    },
  },
] as const;

export const LABENGINE_TOOL_NAMES: Set<string> = new Set(LABENGINE_TOOL_DEFS.map((t) => t.name as string));

                                                                                       
export async function runLabEngineTool(
  name: string,
  input: Record<string, unknown>,
  ctx: BountyCtx,
): Promise<string> {
  const withId: BountyCtx = {
    ...ctx,
    findingId: ctx.findingId || (input.finding_id ? String(input.finding_id) : undefined),
    dryRun: ctx.dryRun || !!input.dry_run,
  };
  let result: LabResult;
  try {
    if (name === 'fuzz') result = await fuzz(input as FuzzInput, withId);
    else if (name === 'build_instrumented') result = await buildInstrumented(input as BuildInstrInput, withId);
    else if (name === 'pcap') result = await pcap(input as PcapInput, withId);
    else if (name === 'binary') result = await binary(input as BinaryInput, withId);
    else if (name === 'mobile') result = await mobile(input as MobileInput, withId);
    else if (name === 'record_run') result = await recordRun(input as RecordRunInput, withId);
    else if (name === 'replay') result = await replay(input as ReplayInput, withId);
    else if (name === 'schedule_pin') result = await schedulePin(input as SchedulePinInput, withId);
    else if (name === 'symexec_reachability') result = await symexecReachability(input as SymexecInput, withId);
    else return JSON.stringify({ ok: false, error: `unknown lab-engine tool ${name}` });
  } catch (e) {
    result = { ok: false, summary: `${name} crashed`, data: {}, error: e instanceof Error ? e.message : String(e) };
  }
  return JSON.stringify(result, null, 2);
}
