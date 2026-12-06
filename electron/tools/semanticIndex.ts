                                                                        
                                                                            
                               
                                                                              
                                                                                  








import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const STOP = new Set('a an the of to in on for and or but is are was were be been being this that these those it its as at by with from into over under not no do does did has have had i you he she we they will would can could should'.split(' '));

export function tokenize(text: string): string[] {
  const out: string[] = [];
  const m = (text || '').toLowerCase().match(/[a-z0-9_]+/g);
  if (!m) return out;
  for (const t of m) {
    if (t.length < 2 || t.length > 40) continue;
    if (STOP.has(t)) continue;
    out.push(t);
  }
  return out;
}

                                                                      
function trigrams(token: string): string[] {
  const s = `^${token}$`;
  const g: string[] = [];
  for (let i = 0; i < s.length - 2; i++) g.push(s.slice(i, i + 3));
  return g;
}

export interface Doc { id: string; text: string; meta?: Record<string, unknown>; }
export interface Ranked { id: string; score: number; meta?: Record<string, unknown>; snippet: string; }

const K1 = 1.5;
const B = 0.75;

                                                                               
                                                                            
                                                                                  
                                                                              
                                                      
const MAX_FUZZY_SCORE = 0.5;

   
                                                  
  
                                                                              
                                                                                
                                                                             
                                                                           
                                                                 
  
                                                                                
   
export interface PreparedCorpus {
  docs: Doc[];
  lens: Int32Array;
  avgdl: number;
  df: Map<string, number>;
  postings: Map<string, Int32Array>;
}

function finalizePostings(draft: Map<string, number[]>): Map<string, Int32Array> {
  const out = new Map<string, Int32Array>();
  for (const [term, list] of draft) out.set(term, Int32Array.from(list));
  return out;
}

function accumulateDoc(
  doc: Doc,
  index: number,
  draft: Map<string, number[]>,
  lens: Int32Array,
  df: Map<string, number>,
): number {
  const toks = tokenize(doc.text);
  const tf = new Map<string, number>();
  for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
  lens[index] = toks.length || 1;
  for (const [term, freq] of tf) {
    df.set(term, (df.get(term) || 0) + 1);
    const list = draft.get(term);
    if (list) list.push(index, freq);
    else draft.set(term, [index, freq]);
  }
  return lens[index];
}

                                                                                                  
export function prepareCorpus(docs: Doc[]): PreparedCorpus {
  const lens = new Int32Array(docs.length);
  const df = new Map<string, number>();
  const draft = new Map<string, number[]>();
  let total = 0;
  for (let i = 0; i < docs.length; i++) total += accumulateDoc(docs[i], i, draft, lens, df);
  return { docs, lens, avgdl: docs.length ? total / docs.length : 1, df, postings: finalizePostings(draft) };
}

   
                                                                           
                                                                           
                                                                               
                                                                      
   
export async function prepareCorpusAsync(docs: Doc[], sliceSize = 250): Promise<PreparedCorpus> {
  const lens = new Int32Array(docs.length);
  const df = new Map<string, number>();
  const draft = new Map<string, number[]>();
  let total = 0;
  for (let i = 0; i < docs.length; i++) {
    total += accumulateDoc(docs[i], i, draft, lens, df);
    if (i % sliceSize === sliceSize - 1) await new Promise<void>((r) => setImmediate(r));
  }
  return { docs, lens, avgdl: docs.length ? total / docs.length : 1, df, postings: finalizePostings(draft) };
}

   
                                                                             
                                                                      
  
                                                                              
                                                        
                                                                            
                                          
   
function fuzzyOverlaps(corpus: PreparedCorpus, qTrigrams: Set<string>, scores: Float64Array): Int32Array {
  const list = [...qTrigrams];
  const words = Math.max(1, Math.ceil(list.length / 32));
  const bitOf = new Map<string, number>();
  for (let i = 0; i < list.length; i++) bitOf.set(list[i], i);
  const masks = new Int32Array(corpus.docs.length * words);
  const termMask = new Int32Array(words);
  for (const [term, postings] of corpus.postings) {
    termMask.fill(0);
    let any = false;
    const s = `^${term}$`;
    for (let i = 0; i + 3 <= s.length; i++) {
      const bit = bitOf.get(s.slice(i, i + 3));
      if (bit === undefined) continue;
      termMask[bit >>> 5] |= 1 << (bit & 31);
      any = true;
    }
    if (!any) continue;
    for (let p = 0; p < postings.length; p += 2) {
      const doc = postings[p];
      if (scores[doc] !== 0) continue;                                              
      const base = doc * words;
      for (let w = 0; w < words; w++) masks[base + w] |= termMask[w];
    }
  }
  const overlaps = new Int32Array(corpus.docs.length);
  for (let d = 0; d < corpus.docs.length; d++) {
    if (scores[d] !== 0) continue;
    const base = d * words;
    let n = 0;
    for (let w = 0; w < words; w++) {
      let v = masks[base + w];
      while (v) { v &= v - 1; n++; }
    }
    overlaps[d] = n;
  }
  return overlaps;
}

                                                                                       
export function rankPrepared(corpus: PreparedCorpus, query: string, topK = 10): Ranked[] {
  const qTokens = tokenize(query);
  const N = corpus.docs.length;
  if (qTokens.length === 0 || N === 0) return [];
  const { lens, avgdl, df, postings } = corpus;
  const scores = new Float64Array(N);

                                                                                 
                                          
  for (const t of qTokens) {
    const list = postings.get(t);
    if (!list) continue;
    const n = df.get(t) || 0;
    const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
    for (let p = 0; p < list.length; p += 2) {
      const doc = list[p];
      const f = list[p + 1];
      scores[doc] += idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * (lens[doc] / avgdl)));
    }
  }

                                                                                 
                                                                             
                                                                    
  let strongExact = 0;
  for (let d = 0; d < N && strongExact < topK; d++) if (scores[d] > MAX_FUZZY_SCORE) strongExact++;
  if (strongExact < topK) {
    const qTrigrams = new Set(qTokens.flatMap(trigrams));
    const overlaps = fuzzyOverlaps(corpus, qTrigrams, scores);
    const denom = Math.max(1, qTrigrams.size);
    for (let d = 0; d < N; d++) if (scores[d] === 0) scores[d] = (overlaps[d] / denom) * MAX_FUZZY_SCORE;
  }

  const hits: Array<{ i: number; score: number }> = [];
  for (let d = 0; d < N; d++) if (scores[d] > 0) hits.push({ i: d, score: scores[d] });
  hits.sort((a, b) => b.score - a.score);
                                                                                
                                                                
  return hits.slice(0, topK).map(({ i, score }) => {
    const d = corpus.docs[i];
    return { id: d.id, score, meta: d.meta, snippet: snippetOf(d.text, qTokens) };
  });
}

                                                                         
export function bm25Rank(docs: Doc[], query: string, topK = 10): Ranked[] {
  if (docs.length === 0) return [];
  return rankPrepared(prepareCorpus(docs), query, topK);
}

function snippetOf(text: string, qTokens: string[]): string {
  const lines = text.split('\n');
                                                  
  let best = 0, bestI = 0;
  for (let i = 0; i < lines.length; i++) {
    const lc = lines[i].toLowerCase();
    let h = 0;
    for (const t of qTokens) if (lc.includes(t)) h++;
    if (h > best) { best = h; bestI = i; }
  }
  const start = Math.max(0, bestI - 1);
  return lines.slice(start, start + 3).join('\n').trim().slice(0, 300);
}

                                          

                                                                              
                                                                                    
const WS_MEM_SEP = '\u0000';

export function searchMemory(kvPath: string, episodesPath: string, query: string, k = 10, workspaceKey?: string): Ranked[] {
  const docs: Doc[] = [];
  try {
    const kvRaw = JSON.parse(fs.readFileSync(kvPath, 'utf-8')) as any;
                                                                               
                                                                              
                                                                             
                                                                            
                                                                               
    if (kvRaw && kvRaw.version === 2 && kvRaw.scopes && typeof kvRaw.scopes === 'object') {
      for (const scope of ['user', 'project', 'local'] as const) {
        const entries = kvRaw.scopes[scope];
        if (!entries || typeof entries !== 'object') continue;
        for (const [storeKey, v] of Object.entries(entries as Record<string, any>)) {
                                                                      
                                                                                 
                                                                             
                                                                           
                                                             
          let displayKey = storeKey;
          if (scope !== 'user') {
            const sepIdx = storeKey.indexOf(WS_MEM_SEP);
            if (sepIdx !== -1) {
              const ns = storeKey.slice(0, sepIdx);
              displayKey = storeKey.slice(sepIdx + 1);
              if (workspaceKey && ns !== workspaceKey) continue;
            }
          }
                                                                                  
                                                                             
          const key = displayKey;
          const meta = `${v?.category || ''} ${v?.source || ''}`.trim();
          docs.push({
            id: `kv:${scope}:${key}`,
            text: `${key}\n${key}\n${meta}\n${v?.value || ''}`,
            meta: {
              kind: 'kv', scope, key, ts: v?.ts,
              source: v?.source, category: v?.category, confidence: v?.confidence,
              sourceEpisodeIds: Array.isArray(v?.sourceEpisodeIds) ? v.sourceEpisodeIds : undefined,
            },
          });
        }
      }
    } else if (kvRaw && typeof kvRaw === 'object') {
                                                                              
                                              
      for (const [key, v] of Object.entries(kvRaw as Record<string, { value?: string; ts?: number }>)) {
        if (!v || typeof v !== 'object') continue;
        docs.push({ id: `kv:${key}`, text: `${key}\n${key}\n${v?.value || ''}`, meta: { kind: 'kv', key, ts: v?.ts } });
      }
    }
  } catch {}
  try {
    const raw = fs.readFileSync(episodesPath, 'utf-8');
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const ep = JSON.parse(line);
        const tags = Array.isArray(ep.tags) ? ep.tags.join(' ') : '';
                                                             
        docs.push({ id: `ep:${ep.id}`, text: `${ep.title}\n${ep.title}\n${tags}\n${ep.summary || ''}\n${ep.outcome || ''}`, meta: { kind: 'episode', id: ep.id, title: ep.title, ts: ep.ts, sessionId: ep.sessionId } });
      } catch {}
    }
  } catch {}
  return bm25Rank(docs, query, k);
}

                                                        

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'release', '.next', 'out', 'vendor', '__pycache__', '.apexbounty', '.turbo', 'coverage']);
const CHUNK_LINES = 40;
const MAX_FILES = 3000;
const MAX_FILE_BYTES = 500_000;
const CACHE_TTL_MS = 60_000;

const wsCache = new Map<string, { builtAt: number; chunks: Doc[]; corpus: PreparedCorpus }>();

async function buildWorkspaceChunks(root: string): Promise<Doc[]> {
  const chunks: Doc[] = [];
  let files = 0;
  const stack = [root];
  while (stack.length) {
    const cur = stack.pop()!;
    let entries: fs.Dirent[];
    try { entries = await fsp.readdir(cur, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        if (!SKIP_DIRS.has(ent.name)) stack.push(full);
        continue;
      }
      if (files >= MAX_FILES) break;
      let st: fs.Stats;
      try { st = await fsp.stat(full); } catch { continue; }
      if (st.size > MAX_FILE_BYTES || st.size === 0) continue;
      let buf: Buffer;
      try { buf = await fsp.readFile(full); } catch { continue; }
                                                          
      if (buf.subarray(0, 1024).includes(0)) continue;
      files++;
      const text = buf.toString('utf-8');
      const lines = text.split('\n');
      const rel = path.relative(root, full);
      for (let i = 0; i < lines.length; i += CHUNK_LINES) {
        const chunkText = lines.slice(i, i + CHUNK_LINES).join('\n');
        if (!chunkText.trim()) continue;
        chunks.push({ id: `${rel}:${i + 1}`, text: chunkText, meta: { file: rel, startLine: i + 1 } });
      }
    }
  }
  return chunks;
}

export async function searchWorkspace(root: string, query: string, k = 10): Promise<{ ranked: Ranked[]; indexed: number; cached: boolean }> {
  const abs = path.resolve(root);
  const cached = wsCache.get(abs);
  let entry: { builtAt: number; chunks: Doc[]; corpus: PreparedCorpus };
  let wasCached = false;
  if (cached && Date.now() - cached.builtAt < CACHE_TTL_MS) {
    entry = cached;
    wasCached = true;
  } else {
    const chunks = await buildWorkspaceChunks(abs);
                                                                                  
                                                                        
    entry = { builtAt: Date.now(), chunks, corpus: await prepareCorpusAsync(chunks) };
    wsCache.set(abs, entry);
    for (const [key, value] of wsCache) {
      if (key !== abs && Date.now() - value.builtAt >= CACHE_TTL_MS) wsCache.delete(key);
    }
  }
  return { ranked: rankPrepared(entry.corpus, query, k), indexed: entry.chunks.length, cached: wasCached };
}

                                 

export interface SemanticCtx { workspaceDir?: string; workspaceKey?: string; kvPath: string; episodesPath: string; }

export const SEMANTIC_TOOL_DEFS = [
  {
    name: 'memory_search_semantic',
    description: "Search the agent's long-term memory (saved KV memory + episodic memories) by meaning/keywords with BM25 ranking + fuzzy matching — better recall than exact-key lookup. Returns ranked hits with a snippet. Use to recall something you stored or learned in a past session.",
    input_schema: { type: 'object', properties: {
      query: { type: 'string', description: 'What to recall (natural language or keywords).' },
      k: { type: 'number', description: 'Max results (default 8).' },
    }, required: ['query'] },
  },
  {
    name: 'workspace_search_semantic',
    description: 'Search the current session workspace files by meaning/keywords (BM25 over ~40-line chunks, fuzzy-tolerant). Returns ranked file:line hits with a snippet. Skips node_modules/.git/dist etc. Index is built lazily and cached ~60s (no background watcher). Use to locate relevant code without knowing exact filenames.',
    input_schema: { type: 'object', properties: {
      query: { type: 'string', description: 'What to find.' },
      k: { type: 'number', description: 'Max results (default 10).' },
      path: { type: 'string', description: 'Optional dir to search instead of the session workspace.' },
    }, required: ['query'] },
  },
] as const;

export const SEMANTIC_TOOL_NAMES: Set<string> = new Set(SEMANTIC_TOOL_DEFS.map((t) => t.name as string));

export async function runSemanticTool(name: string, input: Record<string, unknown>, ctx: SemanticCtx): Promise<string> {
  const query = String(input.query || '');
  if (!query.trim()) return JSON.stringify({ ok: false, error: 'query required' });
  try {
    if (name === 'memory_search_semantic') {
      const k = Math.min(50, Math.max(1, Number(input.k) || 8));
      const ranked = searchMemory(ctx.kvPath, ctx.episodesPath, query, k, ctx.workspaceKey);
      return JSON.stringify({ ok: true, count: ranked.length, results: ranked.map((r) => ({ score: Number(r.score.toFixed(3)), ...r.meta, snippet: r.snippet })) }, null, 2);
    }
    if (name === 'workspace_search_semantic') {
      const k = Math.min(50, Math.max(1, Number(input.k) || 10));
      const dir = input.path ? String(input.path) : (ctx.workspaceDir || '');
      if (!dir) return JSON.stringify({ ok: false, error: 'no workspace set; pass path' });
      const { ranked, indexed, cached } = await searchWorkspace(dir, query, k);
      return JSON.stringify({ ok: true, indexed_chunks: indexed, cached, count: ranked.length, results: ranked.map((r) => ({ score: Number(r.score.toFixed(3)), file: (r.meta as any)?.file, line: (r.meta as any)?.startLine, snippet: r.snippet })) }, null, 2);
    }
    return JSON.stringify({ ok: false, error: `unknown semantic tool ${name}` });
  } catch (e) {
    return JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}
