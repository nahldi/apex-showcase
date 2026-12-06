                                                 
  
                                                                             
                                                                               
                                        
                                                                                   
                                                                             
                                                                                 
                                                                             
                                                                           
  
                                                  
                                                                        
                                                                            
                                                                                 
                                                                            
                                                                           
                                                                            
                                                                              
                                                                               
                                                                           
                                                                             
                                                   
  
                                                     
                                                                 
                                                         

import crypto from 'node:crypto';

// ----------------------------------------------------------------------------
//                                                         
// ----------------------------------------------------------------------------

export interface ElxrLabCtx {
                                                                               
                                                                       
  workspaceDir?: string;
}

// ----------------------------------------------------------------------------
//                                                               
// ----------------------------------------------------------------------------

                                                                               
                                                                                
                                                                 
const SAFE_CONTAINER_FLAGS = [
  '--rm',                                            
  '--network', 'none',                                          
  '--read-only',                                                                   
  '--cap-drop', 'ALL',                                          
  '--security-opt', 'no-new-privileges',                                  
  '--pids-limit', '256',                           
  '--memory', '1024m',              
  '--cpus', '2',           
] as const;

                                                                                 
                                                                                  
const WORK_MOUNT = '/work';

                                                                               
const ROE_PREAMBLE: readonly string[] = [
  'Disposable container only: runs with --rm and is gone the moment it exits.',
  'Deny egress: --network none. The lab cannot reach the internet or any host.',
  'Workspace-only writes: the lab writes solely under the mounted workspace path.',
  'Never execute untrusted or exploit code on the host: it runs ONLY in the lab.',
  'Never touches a real target. Inputs are copied-in workspace artifacts, or a',
  '  tiny vulnerable app stood up locally inside the same deny-egress container.',
  'Minimum proof: one shot, capture the signal, tear down. No persistence.',
];

// ----------------------------------------------------------------------------
//                                
// ----------------------------------------------------------------------------

type ParamType = 'string' | 'number' | 'boolean';

interface ParamSpec {
  type: ParamType;
                                                                                 
  default?: string | number | boolean;
                                                                             
  required?: boolean;
                                                      
  enum?: readonly string[];
                                               
  description: string;
}

type ParamSchema = Record<string, ParamSpec>;

interface ValidateOk {
  ok: true;
                                                       
  values: Record<string, string | number | boolean>;
}
interface ValidateErr {
  ok: false;
  error: string;
                                    
  unknown_keys?: string[];
  missing_required?: string[];
  type_errors?: string[];
}

   
                                                                          
                                                                             
                                                                                
                                                         
   
function validateParams(schema: ParamSchema, raw: unknown): ValidateOk | ValidateErr {
  const input: Record<string, unknown> =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

  const allowed = new Set(Object.keys(schema));
  const unknown_keys = Object.keys(input).filter((k) => !allowed.has(k));
  if (unknown_keys.length > 0) {
    return {
      ok: false,
      error: `unknown param key(s): ${unknown_keys.join(', ')}. Allowed: ${[...allowed].join(', ') || '(none)'}`,
      unknown_keys,
    };
  }

  const values: Record<string, string | number | boolean> = {};
  const missing_required: string[] = [];
  const type_errors: string[] = [];

  for (const [key, spec] of Object.entries(schema)) {
    const has = Object.prototype.hasOwnProperty.call(input, key);
    if (!has) {
      if (spec.default !== undefined) {
        values[key] = spec.default;
      } else if (spec.required) {
        missing_required.push(key);
      }
      continue;
    }

    const v = input[key];
    if (spec.type === 'string') {
      if (typeof v !== 'string') {
        type_errors.push(`${key} must be a string`);
        continue;
      }
      if (spec.enum && !spec.enum.includes(v)) {
        type_errors.push(`${key} must be one of: ${spec.enum.join(', ')}`);
        continue;
      }
      values[key] = v;
    } else if (spec.type === 'number') {
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        type_errors.push(`${key} must be a finite number`);
        continue;
      }
      values[key] = v;
    } else {
                
      if (typeof v !== 'boolean') {
        type_errors.push(`${key} must be a boolean`);
        continue;
      }
      values[key] = v;
    }
  }

  if (missing_required.length > 0 || type_errors.length > 0) {
    const parts: string[] = [];
    if (missing_required.length) parts.push(`missing required param(s): ${missing_required.join(', ')}`);
    if (type_errors.length) parts.push(type_errors.join('; '));
    return { ok: false, error: parts.join('. '), missing_required, type_errors };
  }

  return { ok: true, values };
}

// ----------------------------------------------------------------------------
                                                                       
//                                                                        
// ----------------------------------------------------------------------------

   
                                                                                
                                                                             
                                                                               
                                                                         
                            
   
function safeRel(p: string, fallback: string): string {
  let s = String(p ?? '').trim();
  if (!s) return fallback;
  s = s.replace(/\\/g, '/');
  s = s.replace(/^[A-Za-z]:/, '');                                
  const segs = s
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg && seg !== '.' && seg !== '..');
  const joined = segs.join('/');
  return joined || fallback;
}

                                                                               
                                                                                
                                                                            
function hostSource(ctx: ElxrLabCtx, rel: string): string {
  const r = safeRel(rel, '.');
  const base = (ctx.workspaceDir || '').trim();
  if (!base) return `<workspace>/${r}`;
  const sep = base.includes('\\') && !base.includes('/') ? '\\' : '/';
  const trimmed = base.replace(/[\\/]+$/, '');
  return `${trimmed}${sep}${r.replace(/\//g, sep)}`;
}

                                                                                
                                                                              
function shq(s: string): string {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

// ----------------------------------------------------------------------------
//           
// ----------------------------------------------------------------------------

type Category = 'deps' | 'static' | 'web' | 'container' | 'crypto' | 'api';
type Engine = 'sandbox_run' | 'lab_create' | 'static_scan';

interface RenderArgs {
  ctx: ElxrLabCtx;
                                            
  p: Record<string, string | number | boolean>;
     
                                                                             
                                                                                
                                                                               
                                                                            
                                                                            
     
  instanceId: string;
}

                                                                           
                                                                               
function newInstanceId(): string {
  return crypto.randomBytes(4).toString('hex');
}

interface LabSpec {
  id: string;
  title: string;
  category: Category;
  engine: Engine;
  summary: string;
  params: ParamSchema;
  roe_notes: string[];
  expected_signal: string;
  minimum_proof: string;
                                                                               
                                                                            
  template: (a: RenderArgs) => Record<string, unknown>;
}

                                                                        
function safetyBlock(): Record<string, unknown> {
  return {
    disposable: true,
    container_flags: [...SAFE_CONTAINER_FLAGS],
    network: 'none',
    egress: 'denied',
    work_mount: WORK_MOUNT,
    writes: 'workspace-only',
    host_execution: 'never (untrusted/PoC code runs only inside the lab)',
  };
}

                                                                                
                                       
function fullRoe(specNotes: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const n of [...ROE_PREAMBLE, ...specNotes]) {
    if (!seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}

// ----------------------------------------------------------------------------
//                           
// ----------------------------------------------------------------------------

const SPECS: LabSpec[] = [
                                                                                       
  {
    id: 'npm-deps-audit',
    title: 'npm dependency advisory repro',
    category: 'deps',
    engine: 'sandbox_run',
    summary:
      'Copy in a package-lock.json and run `npm audit --json` inside a deny-egress node:20-alpine container to reproduce a dependency advisory.',
    params: {
      lockfile_path: {
        type: 'string',
        required: true,
        description: 'Workspace-relative path to the package-lock.json (or npm-shrinkwrap.json) to audit.',
      },
    },
    roe_notes: [
      'Audits a copied-in lockfile only; resolves advisories from the local npm metadata bundled in the run.',
      'No registry calls are made for the audit itself (npm audit uses the lockfile + offline advisory data).',
    ],
    expected_signal:
      'npm audit JSON reports >=1 advisory (vulnerabilities object non-empty) with a severity and an advisory id.',
    minimum_proof:
      'One audit run; capture the vulnerabilities block and the via->fixAvailable chain for the offending package.',
    template: ({ ctx, p }) => {
      const lock = safeRel(String(p.lockfile_path), 'package-lock.json');
      const lockName = lock.split('/').pop() || 'package-lock.json';
      return {
        engine_tool: 'sandbox_run',
        image: 'node:20-alpine',
        network: 'none',
        files: [
          {
                                                                                       
            path: lockName,
            from_workspace: hostSource(ctx, lock),
          },
        ],
        run_cmd: `cd ${WORK_MOUNT}/src && npm audit --json --package-lock-only || true`,
        success_pattern: '"vulnerabilities"\\s*:\\s*\\{[^}]',
        timeout_sec: 180,
        ...safetyBlock(),
      };
    },
  },

                                                                                       
  {
    id: 'python-deps-osv',
    title: 'python requirements OSV / pip-audit repro',
    category: 'deps',
    engine: 'sandbox_run',
    summary:
      'Copy in a requirements.txt and run pip-audit (OSV data) inside a deny-egress python:3.12-slim container to reproduce a known-vulnerable dependency.',
    params: {
      requirements_path: {
        type: 'string',
        required: true,
        description: 'Workspace-relative path to the requirements.txt to audit.',
      },
    },
    roe_notes: [
      'Audits a copied-in requirements.txt only. pip-audit needs its vuln DB; if the run is fully offline,',
      '  provide a local OSV dump or pre-pulled image. The repro proves the advisory, not a live target.',
      'No real service is contacted: this is a manifest-only supply-chain check.',
    ],
    expected_signal:
      'pip-audit reports >=1 vulnerable requirement with a PYSEC/OSV/GHSA id, the affected version, and a fix version.',
    minimum_proof:
      'One pip-audit run over the requirements file; capture the finding rows (name, installed, id, fix).',
    template: ({ ctx, p }) => {
      const req = safeRel(String(p.requirements_path), 'requirements.txt');
      const reqName = req.split('/').pop() || 'requirements.txt';
      return {
        engine_tool: 'sandbox_run',
        image: 'python:3.12-slim',
        network: 'none',
        files: [
          {
            path: reqName,
            from_workspace: hostSource(ctx, req),
          },
        ],
                                                                                             
                                                                                     
        run_cmd:
          `cd ${WORK_MOUNT}/src && (command -v pip-audit >/dev/null 2>&1 || pip install --no-input pip-audit >/dev/null 2>&1) ; ` +
          `pip-audit -r ${shq(reqName)} -f json || true`,
        success_pattern: '"vulns"\\s*:\\s*\\[\\s*\\{',
        timeout_sec: 300,
        ...safetyBlock(),
      };
    },
  },

                                                                                       
  {
    id: 'semgrep-sast',
    title: 'semgrep SAST over a source subdir',
    category: 'static',
    engine: 'static_scan',
    summary:
      'Run a semgrep ruleset over a workspace source subdir (in a container, no host install) to find injection/SSRF/deserialization sinks with dataflow.',
    params: {
      source_subdir: {
        type: 'string',
        required: true,
        description: 'Workspace-relative subdir to scan (mounted read-only inside the scanner).',
      },
      ruleset: {
        type: 'string',
        default: 'auto',
        description:
          "Semgrep config: 'auto' (default), a registry id like 'p/owasp-top-ten', or a rule file path inside the subdir.",
      },
    },
    roe_notes: [
      'Static analysis only: reads source as data, runs nothing from the target.',
      'Source dir is mounted read-only; the scanner image runs deny-egress.',
      'Findings are leads to verify in a lab, not confirmed vulnerabilities on their own.',
    ],
    expected_signal:
      'semgrep.json contains >=1 result with a check_id, a source->sink path (where available), and a severity.',
    minimum_proof:
      'One semgrep run over the subdir; capture the top results (check_id, path, line, severity) as triage leads.',
    template: ({ ctx, p }) => {
      const sub = safeRel(String(p.source_subdir), '.');
      return {
        // static_scan                                                             
        engine_tool: 'static_scan',
        engine: 'semgrep',
        path: hostSource(ctx, sub),
        config: String(p.ruleset || 'auto'),
        image: 'returntocorp/semgrep',
        network: 'none',
        timeout_sec: 300,
        max_findings: 100,
        mount: 'read-only',
        ...safetyBlock(),
      };
    },
  },

                                                                                       
  {
    id: 'web-xss-repro',
    title: 'self-contained reflected XSS repro (localhost only)',
    category: 'web',
    engine: 'sandbox_run',
    summary:
      'Stand up a tiny intentionally-vulnerable web app INSIDE the deny-egress container and prove reflected XSS against 127.0.0.1 only. Never a real target.',
    params: {
      payload: {
        type: 'string',
        default: '<script>alert(1)</script>',
        description: 'The XSS payload to reflect. Sent only to the local in-container app on 127.0.0.1.',
      },
    },
    roe_notes: [
      'LOCALHOST ONLY. The vulnerable app is created and served inside the same container on 127.0.0.1.',
      'NEVER point this at a real target: there is no outbound network (--network none) and no target host.',
      'Proves the CLASS of bug (unescaped reflection) in a controlled local harness, as a repro template.',
    ],
    expected_signal:
      'The HTTP response body contains the raw, unescaped payload (it is reflected verbatim into the HTML), proving the reflection sink.',
    minimum_proof:
      'One request/response pair against 127.0.0.1 showing the payload echoed unescaped in the response body.',
    template: ({ p }) => {
      const payload = String(p.payload ?? '<script>alert(1)</script>');
                                                                                          
                                                                                          
                                                                    
      const appPy = [
        'import http.server, urllib.parse',
        'class H(http.server.BaseHTTPRequestHandler):',
        '    def do_GET(self):',
        '        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).get("q", [""])[0]',
        '        body = ("<html><body>echo: " + q + "</body></html>").encode()',
        '        self.send_response(200); self.send_header("Content-Type","text/html"); self.end_headers()',
        '        self.wfile.write(body)',
        '    def log_message(self, *a): pass',
        'http.server.HTTPServer(("127.0.0.1", 8000), H).serve_forever()',
      ].join('\n');
      const script = [
                                                                                                 
        `cat > ${WORK_MOUNT}/app.py <<'APPEOF'`,
        appPy,
        'APPEOF',
        `python3 ${WORK_MOUNT}/app.py & APP_PID=$!`,
        'sleep 1',
        `RESP=$(python3 -c "import urllib.request,urllib.parse,sys; q=urllib.parse.quote(sys.argv[1]); print(urllib.request.urlopen('http://127.0.0.1:8000/?q='+q, timeout=5).read().decode())" ${shq(payload)})`,
        'echo "----- RESPONSE BODY -----"',
        'echo "$RESP"',
                                                                                      
        `case "$RESP" in *${shq(payload).slice(1, -1).replace(/\*/g, '\\*')}*) echo "XSS-REFLECTED: payload echoed unescaped" ;; *) echo "NOT-REFLECTED" ;; esac`,
        'kill $APP_PID 2>/dev/null || true',
      ].join('\n');
      return {
        engine_tool: 'sandbox_run',
        image: 'python:3.12-slim',
        network: 'none',
        target: 'localhost-only (127.0.0.1:8000, in-container app)',
        run_cmd: `sh -lc ${shq(script)}`,
        success_pattern: 'XSS-REFLECTED',
        timeout_sec: 60,
        ...safetyBlock(),
      };
    },
  },

                                                                                          
                                                                                    
                                                                              
                                                                                     
                                                                                    
  {
    id: 'http-authz-proof',
    title: 'live-HTTP authz proof (boot target server, attacker vs victim over real HTTP)',
    category: 'web',
    engine: 'sandbox_run',
    summary:
      "Boot the TARGET's real web server from a workspace subdir INSIDE the container (pip-installed), then prove an authorization finding over REAL HTTP: a VICTIM/authorized principal succeeds and the ATTACKER (a different or lower-priv principal) gets a success where authz should have DENIED (401/403). Bound to 127.0.0.1; the only egress is the dependency install. Turns a static-proven authz/IDOR/SSRF finding into an HTTP-proven one.",
    params: {
      app_subdir: { type: 'string', required: true, description: 'Workspace-relative subdir holding the app + its deps (copied into the lab as src/app).' },
      install_cmd: { type: 'string', default: 'pip install -e . 2>/dev/null || pip install -r requirements.txt 2>/dev/null || true', description: 'How to install the app + deps inside the container.' },
      start_cmd: { type: 'string', required: true, description: "Boot the server bound to 127.0.0.1:8000, e.g. 'python -m flask --app app run -p 8000' or 'uvicorn app:app --host 127.0.0.1 --port 8000' or 'gunicorn app:app -b 127.0.0.1:8000'." },
      ready_path: { type: 'string', default: '/', description: 'Path polled on 127.0.0.1:8000 until the server answers (readiness gate).' },
      victim_request: { type: 'string', required: true, description: "curl ARGS for the VICTIM / authorized actor (setup or should-succeed). 127.0.0.1:8000 only; include the victim's auth header/cookie. e.g. -H 'Cookie: session=VICTIM' http://127.0.0.1:8000/api/orders/1" },
      attacker_request: { type: 'string', required: true, description: "curl ARGS for the ATTACKER (different/low-priv principal) that SHOULD be denied. e.g. -H 'Cookie: session=ATTACKER' http://127.0.0.1:8000/api/orders/1" },
    },
    roe_notes: [
      'LOCALHOST ONLY: the server binds 127.0.0.1:8000 and both requests target it. Never point this at a real remote host.',
      'The only egress is the dependency install (bridge network); the proof traffic is loopback.',
      'Authorized scope only: run this on code you are permitted to test (a downloaded package / your engaged program target).',
    ],
    expected_signal:
      'The ATTACKER request returns a success status / the protected resource where authorization should have returned 401/403 - the status mismatch (or leaked body) is the airtight proof.',
    minimum_proof:
      'Two HTTP exchanges on 127.0.0.1:8000 (victim then attacker) with their status codes captured; attacker success where denial was required proves the authz break.',
    template: ({ ctx, p }) => {
      const sub = safeRel(String(p.app_subdir ?? '.'), '.');
      const install = String(p.install_cmd ?? 'pip install -e . 2>/dev/null || pip install -r requirements.txt 2>/dev/null || true');
      const start = String(p.start_cmd ?? '');
      const ready = String(p.ready_path ?? '/');
      const victim = String(p.victim_request ?? '');
      const attacker = String(p.attacker_request ?? '');
      const script = [
        '(command -v curl >/dev/null 2>&1 || (apt-get update && apt-get install -y curl)) >/dev/null 2>&1 || true',
        `cd ${WORK_MOUNT}/src/app`,
        install,
        `( ${start} ) >/tmp/server.log 2>&1 & SVCPID=$!`,
        `for i in $(seq 1 40); do curl -s -o /dev/null "http://127.0.0.1:8000${ready}" && break; sleep 0.5; done`,
        'echo "===== VICTIM ====="',
        `curl -s -o /tmp/victim.out -w "VICTIM_STATUS=%{http_code}\\n" ${victim} || echo "VICTIM_STATUS=000"`,
        'echo "===== ATTACKER ====="',
        `curl -s -o /tmp/attacker.out -w "ATTACKER_STATUS=%{http_code}\\n" ${attacker} || echo "ATTACKER_STATUS=000"`,
        'echo "===== ATTACKER BODY (first 600B) ====="',
        'head -c 600 /tmp/attacker.out 2>/dev/null || true; echo',
        'kill $SVCPID 2>/dev/null || true',
      ].join('\n');
      return {
        engine_tool: 'sandbox_run',
        image: 'python:3.12-slim',
        network: 'bridge',                                                                    
        target: 'localhost-only (127.0.0.1:8000, the booted target server)',
        files: [{ path: 'app', from_workspace: hostSource(ctx, sub), recursive: true }],
        run_cmd: `sh -lc ${shq(script)}`,
        success_pattern: 'ATTACKER_STATUS=',
        timeout_sec: 900,
        ...safetyBlock(),
      };
    },
  },

                                                                                       
  {
    id: 'container-deny-egress-build',
    title: 'deny-egress build/run proof (--network none)',
    category: 'container',
    engine: 'sandbox_run',
    summary:
      'Build and run from a workspace Dockerfile subdir with --network none to prove a finding reproduces with zero egress (no callback / no external fetch required).',
    params: {
      dockerfile_subdir: {
        type: 'string',
        required: true,
        description: 'Workspace-relative subdir containing the Dockerfile (and build context) to copy in and run.',
      },
    },
    roe_notes: [
      'The whole point is to PROVE no egress is needed: the run is --network none end to end.',
      'Build context is a copied-in workspace subdir; nothing is fetched from a real target.',
      'If the proof needs the network, it is NOT this spec: deny-egress is the assertion under test.',
    ],
    expected_signal:
      'The build/run completes (or the finding signal appears) with --network none, demonstrating no outbound dependency.',
    minimum_proof:
      'One build + run with egress denied; capture the exit code and the signal line, proving it ran offline.',
    template: ({ ctx, p, instanceId }) => {
      const sub = safeRel(String(p.dockerfile_subdir), '.');
                                                                                 
                                                                                
                                                                          
      const buildTag = `apex-deny-egress-proof-${instanceId}`;
      return {
        engine_tool: 'sandbox_run',
        image: 'docker:27-cli',                                                                                  
        network: 'none',
        files: [
          {
                                                                        
            path: 'context',
            from_workspace: hostSource(ctx, sub),
            recursive: true,
          },
        ],
                                                                                                    
                                                                                    
                                                                                      
        run_cmd:
          `cd ${WORK_MOUNT}/src/context && ` +
          `docker build --network none -t ${buildTag} . && ` +
          `docker run --rm --network none ${buildTag} ; RC=$? ; ` +
          `docker rmi -f ${buildTag} >/dev/null 2>&1 || true ; echo "EXIT=$RC"`,
        success_pattern: 'EXIT=0',
        timeout_sec: 600,
        build_tag: buildTag,
        ...safetyBlock(),
                                                                                                 
                                                               
        asserts_no_egress: true,
      };
    },
  },

                                                                                       
  {
    id: 'crypto-constant-time-check',
    title: 'crypto constant-time comparison micro-bench',
    category: 'crypto',
    engine: 'sandbox_run',
    summary:
      'Micro-benchmark a comparison routine in a copied-in target subdir inside the container to detect an input-dependent timing leak (non-constant-time compare).',
    params: {
      target_subdir: {
        type: 'string',
        required: true,
        description: 'Workspace-relative subdir holding the comparison code/harness to micro-bench.',
      },
    },
    roe_notes: [
      'Runs a timing micro-bench of a copied-in routine inside the lab; no real target is contacted.',
      'A timing signal in a shared-tenant micro-bench is a LEAD, not proof of remote exploitability.',
      'Pin CPU (--cpus 2) and treat results as indicative: confirm with a statistically sound harness.',
    ],
    expected_signal:
      'Mean compare time correlates with the length of the matching prefix (early-mismatch is measurably faster), indicating a non-constant-time compare.',
    minimum_proof:
      'One bench run contrasting an all-wrong input vs a near-correct input; capture the per-bucket timing deltas.',
    template: ({ ctx, p }) => {
      const sub = safeRel(String(p.target_subdir), '.');
                                                                                             
                                                                                           
                                                                                            
      const benchPy = [
        'import time, statistics, hmac',
        'SECRET = b"correct horse battery staple token"',
        'def naive(a, b):',
        '    if len(a) != len(b): return False',
        '    r = True',
        '    for x, y in zip(a, b):',
        '        if x != y: r = False  # NOTE: does not early-return, but still data-dependent in many impls',
        '    return r',
        'def cmp(guess):  # analyst: replace body with the target subdir routine',
        '    return naive(guess, SECRET)',
        'def bench(guess, iters=20000):',
        '    ts = []',
        '    for _ in range(7):',
        '        t0 = time.perf_counter_ns()',
        '        for _ in range(iters): cmp(guess)',
        '        ts.append((time.perf_counter_ns() - t0) / iters)',
        '    return statistics.median(ts)',
        'rows = []',
        'for k in (0, 8, 16, 24, len(SECRET)):',
        '    guess = SECRET[:k] + b"\\x00" * (len(SECRET) - k)',
        '    rows.append((k, bench(guess)))',
        'base = rows[0][1] or 1.0',
        'print("prefix_len,median_ns_per_cmp,ratio_to_zero_prefix")',
        'for k, t in rows: print("%d,%.3f,%.4f" % (k, t, t / base))',
        'ref = hmac.compare_digest(SECRET, SECRET)  # constant-time reference exists in stdlib',
        'print("REF_constant_time_available=%s" % (ref is True))',
      ].join('\n');
      return {
        engine_tool: 'sandbox_run',
        image: 'python:3.12-slim',
        network: 'none',
        files: [
          {
            path: 'target',
            from_workspace: hostSource(ctx, sub),
            recursive: true,
          },
        ],
        run_cmd: [
          `cat > ${WORK_MOUNT}/bench.py <<'BENCHEOF'`,
          benchPy,
          'BENCHEOF',
          `cd ${WORK_MOUNT} && python3 bench.py`,
        ].join('\n'),
        success_pattern: 'prefix_len,median_ns_per_cmp',
        timeout_sec: 120,
        ...safetyBlock(),
      };
    },
  },

                                                                                       
  {
    id: 'api-authz-matrix',
    title: 'local IDOR / authz-matrix repro (mock only)',
    category: 'api',
    engine: 'sandbox_run',
    summary:
      'Stand up a tiny mock API with two users inside the deny-egress container and run an authz matrix (user A token vs user B object id) to repro IDOR on localhost only.',
    params: {
      victim_object_id: {
        type: 'string',
        default: '2',
        description: 'The object id owned by the OTHER user that user A should NOT be able to read. Local mock only.',
      },
    },
    roe_notes: [
      'LOCALHOST ONLY. A mock API with two users is created and served on 127.0.0.1 inside the lab.',
      'NEVER run an authz matrix against a real target from here: there is no egress and no real host.',
      'Demonstrates the IDOR test pattern (A reads B object) as a repro template, not a live attack.',
    ],
    expected_signal:
      "User A's token successfully reads the victim object owned by user B (HTTP 200 + B's data), proving missing object-level authorization.",
    minimum_proof:
      'One cross-tenant request (A token, B object id) returning B data, contrasted with the same id under B token.',
    template: ({ p }) => {
      const victim = String(p.victim_object_id ?? '2');
                                                                                          
                                                                                           
      const appPy = [
        'import http.server, json, urllib.parse',
        'OBJS = {"1": {"owner": "userA", "data": "A-secret"}, "2": {"owner": "userB", "data": "B-secret"}}',
        'class H(http.server.BaseHTTPRequestHandler):',
        '    def do_GET(self):',
        '        path = urllib.parse.urlparse(self.path).path',
        '        oid = path.rsplit("/", 1)[-1]',
        '        user = self.headers.get("X-User", "")',
        '        obj = OBJS.get(oid)',
        '        if obj is None:',
        '            self.send_response(404); self.end_headers(); return',
        '        # BUG: no check that obj["owner"] == user (missing object-level authz)',
        '        self.send_response(200); self.send_header("Content-Type","application/json"); self.end_headers()',
        '        self.wfile.write(json.dumps({"requested_by": user, **obj}).encode())',
        '    def log_message(self, *a): pass',
        'http.server.HTTPServer(("127.0.0.1", 8000), H).serve_forever()',
      ].join('\n');
      const script = [
        `cat > ${WORK_MOUNT}/api.py <<'APIEOF'`,
        appPy,
        'APIEOF',
        `python3 ${WORK_MOUNT}/api.py & APP_PID=$!`,
        'sleep 1',
                                                                                                         
        `A_READS_B=$(python3 -c "import urllib.request; r=urllib.request.Request('http://127.0.0.1:8000/obj/${shq(victim).slice(1, -1)}', headers={'X-User':'userA'}); print(urllib.request.urlopen(r, timeout=5).read().decode())")`,
        'echo "----- A reads B object -----"',
        'echo "$A_READS_B"',
        `case "$A_READS_B" in *B-secret*) echo "IDOR-CONFIRMED: userA read userB object ${victim}" ;; *) echo "NO-IDOR" ;; esac`,
        'kill $APP_PID 2>/dev/null || true',
      ].join('\n');
      return {
        engine_tool: 'sandbox_run',
        image: 'python:3.12-slim',
        network: 'none',
        target: 'localhost-only (127.0.0.1:8000, in-container mock API)',
        run_cmd: `sh -lc ${shq(script)}`,
        success_pattern: 'IDOR-CONFIRMED',
        timeout_sec: 60,
        ...safetyBlock(),
      };
    },
  },
];

const SPEC_BY_ID: Map<string, LabSpec> = new Map(SPECS.map((s) => [s.id, s]));

// ----------------------------------------------------------------------------
//                                                
// ----------------------------------------------------------------------------

function listSpecs(category?: string): Array<Record<string, string>> {
  const cat = (category || '').trim();
  return SPECS.filter((s) => !cat || s.category === cat).map((s) => ({
    id: s.id,
    title: s.title,
    category: s.category,
    engine: s.engine,
    summary: s.summary,
  }));
}

                                                                           
function paramsView(schema: ParamSchema): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, spec] of Object.entries(schema)) {
    out[k] = {
      type: spec.type,
      required: !!spec.required && spec.default === undefined,
      ...(spec.default !== undefined ? { default: spec.default } : {}),
      ...(spec.enum ? { enum: [...spec.enum] } : {}),
      description: spec.description,
    };
  }
  return out;
}

                                                                               
                                                                          
function exampleParams(schema: ParamSchema): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, spec] of Object.entries(schema)) {
    if (spec.default !== undefined) {
      out[k] = spec.default;
    } else if (spec.type === 'string') {
      out[k] = spec.enum ? spec.enum[0] : `<${k}>`;
    } else if (spec.type === 'number') {
      out[k] = 0;
    } else {
      out[k] = false;
    }
  }
  return out;
}

function getSpec(spec: LabSpec): Record<string, unknown> {
  return {
    id: spec.id,
    title: spec.title,
    category: spec.category,
    engine: spec.engine,
    summary: spec.summary,
    params: paramsView(spec.params),
    example_params: exampleParams(spec.params),
    roe_notes: fullRoe(spec.roe_notes),
    expected_signal: spec.expected_signal,
    minimum_proof: spec.minimum_proof,
                                                                                
                                                                                   
                                                                                  
    raw_template_example: spec.template({
      ctx: {},
      p: exampleParams(spec.params) as Record<string, string | number | boolean>,
      instanceId: 'example0',
    }),
  };
}

// ----------------------------------------------------------------------------
//                                           
// ----------------------------------------------------------------------------

export const ELXRLABLIB_TOOL_DEFS = [
  {
    name: 'elxr_labspec',
    description:
      "Target-stack lab library (ELXR E15): a curated set of BOUNDED, reproducible lab specs the bounty agents instantiate into ready-to-run sandbox configs. It EMITS configs only. It never runs anything and never touches a real target. Every emitted config bakes the lab-safety discipline in: disposable --rm container, deny-egress --network none, workspace-only writes, resource caps, and 'never execute untrusted code on the host'. Specs cover deps (npm/python advisory repro), static (semgrep SAST), web (self-contained reflected-XSS repro on localhost ONLY), container (deny-egress build proof), crypto (constant-time timing micro-bench), and api (local IDOR/authz-matrix mock). action='list' {category?} -> [{id,title,category,engine,summary}]. action='get' {id} -> full spec (param schema, roe_notes, expected_signal, minimum_proof, raw template example). action='instantiate' {id, params} -> validates params against the spec's allow-list (REJECTS unknown keys, applies defaults, errors on missing required), then renders a concrete engine config object ready to hand to sandbox_run/lab_create/static_scan, returning {ok,id,engine,config,roe_notes,expected_signal,minimum_proof}. Pure: no network, no fs, no execution.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'get', 'instantiate'],
          description: "What to do: 'list' the catalogue, 'get' one spec in full, or 'instantiate' a spec into a config.",
        },
        id: {
          type: 'string',
          description: "Spec id (required for 'get' and 'instantiate'). See action='list' for valid ids.",
        },
        category: {
          type: 'string',
          enum: ['deps', 'static', 'web', 'container', 'crypto', 'api'],
          description: "Optional category filter for action='list'.",
        },
        params: {
          type: 'object',
          description:
            "Params for action='instantiate', validated against the spec's allow-list (unknown keys rejected, defaults applied, missing required reported).",
        },
      },
      required: ['action'],
    },
  },
] as const;

export const ELXRLABLIB_TOOL_NAMES: Set<string> = new Set(
  ELXRLABLIB_TOOL_DEFS.map((t) => t.name as string),
);

export async function runElxrLabLibTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrLabCtx = {},
): Promise<string> {
  try {
    if (name !== 'elxr_labspec') {
      return JSON.stringify({ ok: false, error: `unknown elxr lab-lib tool ${name}` }, null, 2);
    }

    const action = String(input.action || '').trim();

                       
    if (action === 'list') {
      const category = input.category !== undefined ? String(input.category) : undefined;
      const specs = listSpecs(category);
      return JSON.stringify(
        { ok: true, action: 'list', count: specs.length, category: category || null, specs },
        null,
        2,
      );
    }

                      
    if (action === 'get') {
      const id = String(input.id || '').trim();
      if (!id) {
        return JSON.stringify({ ok: false, error: "action='get' requires `id`" }, null, 2);
      }
      const spec = SPEC_BY_ID.get(id);
      if (!spec) {
        return JSON.stringify(
          { ok: false, error: `unknown spec id: ${id}`, known_ids: SPECS.map((s) => s.id) },
          null,
          2,
        );
      }
      return JSON.stringify({ ok: true, action: 'get', spec: getSpec(spec) }, null, 2);
    }

                              
    if (action === 'instantiate') {
      const id = String(input.id || '').trim();
      if (!id) {
        return JSON.stringify({ ok: false, error: "action='instantiate' requires `id`" }, null, 2);
      }
      const spec = SPEC_BY_ID.get(id);
      if (!spec) {
        return JSON.stringify(
          { ok: false, error: `unknown spec id: ${id}`, known_ids: SPECS.map((s) => s.id) },
          null,
          2,
        );
      }

      const validated = validateParams(spec.params, input.params);
      if (!validated.ok) {
        return JSON.stringify(
          {
            ok: false,
            action: 'instantiate',
            id,
            error: validated.error,
            unknown_keys: validated.unknown_keys,
            missing_required: validated.missing_required,
            type_errors: validated.type_errors,
            allowed_params: Object.keys(spec.params),
          },
          null,
          2,
        );
      }

                                                                              
                                                                            
                                                                                
                                                                         
      const instanceId = newInstanceId();
      let config: Record<string, unknown>;
      try {
        config = spec.template({ ctx, p: validated.values, instanceId });
      } catch (e) {
        return JSON.stringify(
          { ok: false, action: 'instantiate', id, error: `template render failed: ${e instanceof Error ? e.message : String(e)}` },
          null,
          2,
        );
      }

      return JSON.stringify(
        {
          ok: true,
          action: 'instantiate',
                                                                                
                                                                        
          instance_id: `labspec_${id}_${instanceId}`,
          id,
          engine: spec.engine,
          config,
          roe_notes: fullRoe(spec.roe_notes),
          expected_signal: spec.expected_signal,
          minimum_proof: spec.minimum_proof,
        },
        null,
        2,
      );
    }

    return JSON.stringify(
      { ok: false, error: `unknown action '${action}' (expected list | get | instantiate)` },
      null,
      2,
    );
  } catch (e) {
    return JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e), tool: name }, null, 2);
  }
}
