                                                             
  
                                                                               
                                                                              
                                                                          
                                                                               
                              
  
                    
                                                                                   
                                                                                 
                              
                                                                                 
                                                                           
                                                                     
                                                                                
                                                                              
                                                                             
                                                                               
                            

const SCAN_CAP = 64_000;
export interface SecretMaskOptions { scanCap?: number }

                                                                              
const PLACEHOLDER =
  /^(?:x{6,}|0{6,}|your[_-]?|example|placeholder|changeme|redacted|todo|none|null|undefined|true|false|test|dummy|sample|<.*>|\$\{.*\}|process\.env|import\.meta|\*{4,}|•{2,})/i;

                                                                               
                                                                           
const ALREADY_MASKED_PREFIX = /^(?:sk-(?:proj-)?|github_pat_|[rs]k_live_)$/i;

                                                                               
function tail4(value: string): string {
  const clean = value.replace(/[^A-Za-z0-9]/g, '');
  return clean.length >= 4 ? clean.slice(-4) : '';
}
function keepPrefix(value: string, prefix: string): string {
  return `${prefix}…••••${tail4(value)}`;
}
function shortenGeneric(v: string): string {
  const head = v.slice(0, 2);
  const t = v.length > 8 ? v.slice(-4) : '';
  return `${head}…••••${t}`;
}

function credentialKeyParts(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

const CREDENTIAL_KEY_QUALIFIER = /^(?:id|key|value|v?\d+|prod(?:uction)?|dev(?:elopment)?|stag(?:e|ing)|local|test(?:ing)?|qa|sandbox|preview)$/;

                                                                                
function isCredentialKey(key: string): boolean {
  const parts = credentialKeyParts(key);
  if (!parts.length) return false;

  const trailingMetadata = (from: number): boolean =>
    parts.slice(from).every((part) => CREDENTIAL_KEY_QUALIFIER.test(part));

  for (let i = 0; i < parts.length; i++) {
    if (/^(?:secret|token|password|passwd|pwd|authorization)$/.test(parts[i]) && trailingMetadata(i + 1)) return true;
  }

  for (let i = 0; i + 1 < parts.length; i++) {
    const pair = `${parts[i]}_${parts[i + 1]}`;
    if (/^(?:api_key|access_key|private_key|session_key|client_secret|auth_token|refresh_token|session_token|bearer_token)$/.test(pair)
      && trailingMetadata(i + 2)) return true;
  }

  const compact = parts.join('');
  return /^(?:(?:api|auth|access|refresh|client|private|session|github|gitlab|slack|openai|anthropic|bearer|database|db)(?:key|token|secret|password)|apikey)$/.test(compact);
}

interface Rule {
  re: RegExp;
                                                                           
                                                          
  mask: (m: string, g: string[]) => string;
}

                                                                               
                                                                                           
                                   
const RULES: Rule[] = [
                                                                           
  {
    re: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY(?: BLOCK)?-----[\s\S]{0,8000}?-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY(?: BLOCK)?-----/g,
    mask: () => '-----BEGIN PRIVATE KEY----- ••••[redacted]•••• -----END PRIVATE KEY-----',
  },
  { re: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY(?: BLOCK)?-----(?!\s*••••)/g, mask: () => '-----BEGIN PRIVATE KEY----- ••••[redacted]••••' },
                                          
  { re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, mask: (m) => keepPrefix(m, 'eyJ') },
                                         
  { re: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g, mask: (m) => keepPrefix(m, 'sk-ant-') },
                                   
  { re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{16,}(?![A-Za-z0-9_-])/g, mask: (m) => keepPrefix(m, m.startsWith('sk-proj-') ? 'sk-proj-' : 'sk-') },
                       
  { re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, mask: (m) => keepPrefix(m, m.slice(0, 4)) },
  { re: /\b((?:AWS_)?(?:SECRET_ACCESS_KEY|SESSION_TOKEN)\s*[:=]\s*["']?)([A-Za-z0-9/+=]{16,})/gi, mask: (_m, g) => `${g[0]}${shortenGeneric(g[1])}` },
                                                          
  { re: /\bgithub_pat_[A-Za-z0-9_]{60,}\b/g, mask: (m) => keepPrefix(m, 'github_pat_') },
  { re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/g, mask: (m) => keepPrefix(m, m.slice(0, 4)) },
                
  { re: /\bglpat-[A-Za-z0-9_-]{20}\b/g, mask: (m) => keepPrefix(m, 'glpat-') },
                    
  { re: /\bAIza[0-9A-Za-z_-]{35}\b/g, mask: (m) => keepPrefix(m, 'AIza') },
                  
  { re: /\bxox[A-Za-z]-[A-Za-z0-9-]{10,}\b/g, mask: (m) => keepPrefix(m, m.slice(0, 5)) },
  { re: /\bxai-[A-Za-z0-9_-]{12,}\b/g, mask: (m) => keepPrefix(m, 'xai-') },
                      
  { re: /\b[rs]k_live_[0-9a-zA-Z]{16,}\b/g, mask: (m) => keepPrefix(m, m.slice(0, 8)) },
              
  { re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g, mask: (m) => keepPrefix(m, 'SG.') },
               
  { re: /\bnpm_[A-Za-z0-9]{36}\b/g, mask: (m) => keepPrefix(m, 'npm_') },
                                          
  {
    re: /\b([Bb]earer)\s+([A-Za-z0-9._~+/=-]{12,})/g,
    mask: (_m, g) => `${g[0]} ${keepPrefix(g[1], g[1].slice(0, 3))}`,
  },
                                                                        
                                                                         
                                                                            
  {
    re: /(["']?([A-Za-z_][A-Za-z0-9_.-]{0,127})["']?\s*[:=]\s*["']?)([A-Za-z0-9+/=_.-]{8,120})/g,
    mask: (m, g) => {
      const pre = g[0];
      const key = g[1];
      const val = g[2];
      if (!isCredentialKey(key) || !val || val.length < 8 || PLACEHOLDER.test(val) || ALREADY_MASKED_PREFIX.test(val)) return m;
      return pre + shortenGeneric(val);
    },
  },
];

   
                                                                      
                                                                           
                                                                 
   
export function maskSecrets(text: string, options: SecretMaskOptions = {}): { masked: string; count: number; truncated: boolean } {
  if (!text || typeof text !== 'string') return { masked: text ?? '', count: 0, truncated: false };
  const scanCap = Number.isFinite(options.scanCap) ? Math.max(1, Math.floor(Number(options.scanCap))) : SCAN_CAP;
  const truncated = text.length > scanCap;
  const head = truncated ? text.slice(0, scanCap) : text;
  let count = 0;
  let out = head;
  for (const rule of RULES) {
    out = out.replace(rule.re, (...args) => {
      const m = args[0] as string;
      const groups = args.slice(1, -2) as string[];
      const replaced = rule.mask(m, groups);
      if (replaced !== m) count++;
      return replaced;
    });
  }
                                                                                 
                                                                                
                                                 
  if (truncated) {
    out += `\n…[${(text.length - scanCap).toLocaleString()} more characters not shown: beyond the secret-scan limit]`;
  }
  return { masked: out, count, truncated };
}

                                                           
export function hasSecrets(text: string): boolean {
  return maskSecrets(text).count > 0;
}
