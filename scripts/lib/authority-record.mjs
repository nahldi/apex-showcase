                                                                   
  
                                                                             
                                                                              
                                                                               
                                                                               
                                                                                
                                                                               
                                                                                 
                                                                    
  
                                                                             
                                                                             
                                                                                
                                                                              
                                                                              
                                                                            
  
                                                                              
                                                                                  
                                                                           
                                                                                   

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const AUTHORITY_SCHEMA = 'authority_record_v1';
export const AUTHORITY_RECORD_PATH = path.join('build', 'generated', 'authority-record.json');
export const AUTHORITY_TRANSITIONS_PATH = path.join('build', 'generated', 'authority-transitions.jsonl');
const CDT_OFFSET_MS = 5 * 60 * 60 * 1000;

                                                                                  
export function toCdtTimestamp(value = Date.now()) {
  const time = value instanceof Date
    ? value.getTime()
    : typeof value === 'number'
      ? value
      : Date.parse(String(value));
  if (!Number.isFinite(time)) throw new Error('authority-record: invalid CDT timestamp input');
  return `${new Date(time - CDT_OFFSET_MS).toISOString().slice(0, -1)}-05:00`;
}

                                                                     
                                                                             
                                                                              
                                                                      
export const PROCESS_IDENTITY = Object.freeze({
  production: Object.freeze({ processName: 'Apex', allowedActions: Object.freeze([]) }),
  development: Object.freeze({ processName: 'Apex Dev', allowedActions: Object.freeze(['stop', 'launch']) }),
});

                                                                                 
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export function computeRecordDigest(record) {
  const { selfDigest: _ignored, ...rest } = record || {};
  return crypto.createHash('sha256').update(canonicalJson(rest), 'utf8').digest('hex');
}

   
                                                                                 
                                                                                
                   
   
export function unknownInstalled(reason) {
  return { state: 'unknown', reason: String(reason || 'no runtime receipt has been recorded') };
}

function normalizeTimestampField(value, field) {
  if (!value || value[field] == null) return value;
  return { ...value, [field]: toCdtTimestamp(value[field]) };
}

   
                                            
  
                                                                                
                                                                                  
                                                                                 
                                                                     
   
export function buildAuthorityRecord(input = {}) {
  const prior = input.prior || null;
  const published = normalizeTimestampField(input.published ?? prior?.published ?? null, 'receiptAt');
  const repository = normalizeTimestampField(input.repository ?? null, 'observedAt');
  const installed = normalizeTimestampField(
    input.installed ?? unknownInstalled('no runtime receipt has been recorded since the last authority write'),
    'observedAt',
  );
  const record = {
    schema: AUTHORITY_SCHEMA,
    generation: Number.isInteger(prior?.generation) ? prior.generation + 1 : 1,
    priorDigest: prior ? computeRecordDigest(prior) : null,
    transition: String(input.transition || 'update'),
    observedAt: toCdtTimestamp(input.observedAt ?? Date.now()),
    observer: String(input.observer || 'unknown'),
    published,
    repository,
    staged: input.staged ?? prior?.staged ?? null,
    installed,
    processIdentity: PROCESS_IDENTITY,
  };
  record.selfDigest = computeRecordDigest(record);
  return record;
}

export function readAuthorityRecord(rootDir) {
  const file = path.join(rootDir, AUTHORITY_RECORD_PATH);
  if (!fs.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && parsed.schema === AUTHORITY_SCHEMA ? parsed : null;
  } catch {
                                                                                
                                                                         
    return null;
  }
}

function atomicWrite(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, filePath);
}

   
                                                                                
                                                                              
                                                                                
                                                                                 
                                
   
export function sameAuthorityState(a, b) {
  if (!a || !b) return false;
  const substantive = (r) => canonicalJson({
    published: r.published ?? null,
    repository: r.repository ? { head: r.repository.head ?? null, branch: r.repository.branch ?? null } : null,
    staged: r.staged ?? null,
    installed: r.installed ?? null,
    processIdentity: r.processIdentity ?? null,
  });
  return substantive(a) === substantive(b);
}

export function writeAuthorityRecord(rootDir, record) {
  const file = path.join(rootDir, AUTHORITY_RECORD_PATH);
  atomicWrite(file, `${JSON.stringify(record, null, 2)}\n`);
                                                                                      
  const receipt = {
    at: record.observedAt,
    generation: record.generation,
    transition: record.transition,
    observer: record.observer,
    digest: record.selfDigest,
    priorDigest: record.priorDigest,
    publishedVersion: record.published?.version ?? null,
    installedState: record.installed?.state ?? 'unknown',
  };
  const log = path.join(rootDir, AUTHORITY_TRANSITIONS_PATH);
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.appendFileSync(log, `${JSON.stringify(receipt)}\n`, 'utf8');
  return record;
}

   
                                                                        
                                                                            
                                                        
   
export function renderInstalledClause(record) {
  const installed = record?.installed;
  if (installed && installed.state === 'known' && installed.version) {
    return `Operator-installed runtime: v${installed.version} (observed ${installed.observedAt || 'unknown time'}).`;
  }
  return 'Operator-installed runtime: UNKNOWN. A published or staged version is not evidence of what the operator is running; ask or read a fresh runtime receipt before claiming it.';
}

   
                                                                                  
                                                                                  
                                                                            
                                                                                  
                                                                                
                                                                              
   
                                                                               
                                                                           
                                                                              
                                                         
const AUTHORITY_LABEL = /\b(?:CURRENT\s+(?:HEAD|QUEUE|SHIPPED|STATE|STATUS)|READ FIRST|SINGLE SOURCE OF TRUTH|AUTHORITATIVE)\b/i;
const VERSION_CLAIM = /\bv(\d+\.\d+\.\d+)\b/g;

export function findPrecedenceViolations(text, record, options = {}) {
  const managedRanges = [];
  const markerPairs = options.managedMarkers || [];
  const normalized = String(text).replace(/\r\n/g, '\n');
  for (const [start, end] of markerPairs) {
    let from = 0;
    for (;;) {
      const s = normalized.indexOf(start, from);
      if (s === -1) break;
      const e = normalized.indexOf(end, s);
      if (e === -1) break;
      managedRanges.push([s, e + end.length]);
      from = e + end.length;
    }
  }
  const inManaged = (idx) => managedRanges.some(([s, e]) => idx >= s && idx < e);
  const published = record?.published?.version;
  if (!published) return [];

  const violations = [];
  let offset = 0;
  for (const line of normalized.split('\n')) {
    const lineStart = offset;
    offset += line.length + 1;
    if (inManaged(lineStart)) continue;
    if (!AUTHORITY_LABEL.test(line)) continue;
    VERSION_CLAIM.lastIndex = 0;
    let match;
    while ((match = VERSION_CLAIM.exec(line)) !== null) {
      if (match[1] !== published) {
        violations.push({ version: match[1], line: line.trim().slice(0, 160) });
        break;
      }
    }
  }
  return violations;
}
