#!/usr/bin/env node
                                                                          
                                                                               
                                                                       
  
                        
                                                                               
                                                                                 
                                                                             
                                                                       
                                                                           
                                                               
                                                                  
                                                                              
                                                                           
                                       
                                                                               
                                                                              
                                                                         
                              
                                                                                  
                                                         
                                                                           
                                                                
                                                  
                                                                     

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);
const expect = (cond, m) => { cond ? ok(m) : fail(m); };

const tmp = mkdtempSync(join(tmpdir(), 'apex-braintool-'));
const WS = join(tmp, 'ws');                                                                            
const BRAIN = join(WS, '.apex', 'brain');
const CTX = { workspaceDir: WS };

try {
                                                                              
                                          
                                                                              
  const entry = join(root, 'electron', 'brainTool.ts');
  if (!existsSync(entry)) throw new Error('electron/brainTool.ts does not exist - the module under guard is missing');
  const outfile = join(tmp, 'brainTool.bundle.mjs');
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
    plugins: [{
      name: 'electron-shell-stub',
      setup(builder) {
        builder.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron-stub', namespace: 'brain-test' }));
        builder.onResolve({ filter: /^node:child_process$/ }, () => ({ path: 'child-process-stub', namespace: 'brain-test' }));
        builder.onLoad({ filter: /^electron-stub$/, namespace: 'brain-test' }, () => ({
          contents: `
            globalThis.__brainShellCalls = globalThis.__brainShellCalls || [];
            export const shell = {
              openExternal: async (uri) => { globalThis.__brainShellCalls.push(['openExternal', uri]); },
              openPath: async (folder) => { globalThis.__brainShellCalls.push(['openPath', folder]); return ''; },
            };
          `,
          loader: 'js',
        }));
        builder.onLoad({ filter: /^child-process-stub$/, namespace: 'brain-test' }, () => ({
          contents: `
            export const execFileSync = () => { throw new Error('Obsidian protocol is absent in the guard'); };
            export const spawn = () => { throw new Error('Obsidian executable is absent in the guard'); };
          `,
          loader: 'js',
        }));
      },
    }],
  });
  const mod = await import(pathToFileURL(outfile).href);
  if (typeof mod.runBrainTool !== 'function') throw new Error('export missing: runBrainTool');
  ok('bundled electron/brainTool.ts and imported runBrainTool');

                                                                            
                                                                 
  const call = async (input, ctx = CTX) => {
    const r = await mod.runBrainTool(input, ctx);
    if (typeof r !== 'string') throw new Error(`runBrainTool must return a string, got ${typeof r} for input ${JSON.stringify(input)}`);
    return r;
  };
                                              
  const callJson = async (input, label, ctx = CTX) => {
    const r = await call(input, ctx);
    if (r.startsWith('error:')) { fail(`${label}: expected success JSON, got "${r.slice(0, 120)}"`); return null; }
    try { return JSON.parse(r); } catch { fail(`${label}: result is neither error: nor valid JSON: "${r.slice(0, 120)}"`); return null; }
  };

                                                                                 
                                                                             
                                     







  {
    const s = await callJson({ action: 'status' }, 'BT-02 status(empty)');
    if (s) {
      expect(s.ok === true, 'BT-02 status(empty).ok === true');
      expect(s.exists === false, 'BT-02 status(empty).exists === false on a workspace with no brain');
      expect(typeof s.pages === 'number', 'BT-02 status(empty).pages is a number');
      expect(typeof s.schemaPresent === 'boolean', 'BT-02 status(empty).schemaPresent is a boolean');
    }
                                                                             
    await call({ action: 'query', q: 'anything' });
    await call({ action: 'lint' });
    expect(!existsSync(BRAIN), 'BT-02 status/query/lint create no .apex/brain directory');

                                                   
    await call({ action: 'log', text: 'guard bootstrap' });
    const s2 = await callJson({ action: 'status' }, 'BT-02 status(after write)');
    if (s2) {
      expect(s2.exists === true, 'BT-02 status.exists === true once a write action bootstrapped the brain');
      expect(s2.schemaPresent === true, 'BT-02 SCHEMA.md exists after bootstrap (brain-injection gate keys on it)');
    }
    const schemaPath = join(BRAIN, 'SCHEMA.md');
    expect(existsSync(schemaPath), 'BT-02 bootstrap writes SCHEMA.md');
    if (existsSync(schemaPath)) {
      const schema = readFileSync(schemaPath, 'utf8');
      for (const t of ['entity', 'concept', 'summary', 'synthesis']) {
        expect(schema.includes(`\`${t}\``), `BT-02 SCHEMA.md documents the ${t} page type`);
      }
      expect(!/\bsource\b\s*\|/.test(schema), 'BT-02 SCHEMA.md does not invent a "source" page type');
                                                    
      const edited = '# operator schema\n';
      writeFileSync(schemaPath, edited, 'utf8');
      await call({ action: 'log', text: 'second write' });
      expect(readFileSync(schemaPath, 'utf8') === edited, 'BT-02 bootstrap never clobbers an operator-edited SCHEMA.md');
    }

    const obsidian = join(BRAIN, '.obsidian');
    const configNames = [
      'app.json',
      'appearance.json',
      'core-plugins.json',
      'templates.json',
      'graph.json',
      'community-plugins.json',
      '.gitignore',
    ];
    expect(configNames.every((name) => existsSync(join(obsidian, name))), 'BT-02 status creates every Obsidian config file');
    const appConfig = JSON.parse(readFileSync(join(obsidian, 'app.json'), 'utf8'));
    const appearance = JSON.parse(readFileSync(join(obsidian, 'appearance.json'), 'utf8'));
    const corePlugins = JSON.parse(readFileSync(join(obsidian, 'core-plugins.json'), 'utf8'));
    expect(appConfig.newLinkFormat === 'relative' && appConfig.useMarkdownLinks === false, 'BT-02 app.json preserves wiki-link compatibility');
    expect(appearance.theme === 'obsidian' && appearance.baseFontSize === 16, 'BT-02 appearance.json selects the Obsidian theme');
    expect(corePlugins.graph === true && corePlugins.backlink === true, 'BT-02 graph + backlink core plugins enabled');
    expect(readFileSync(join(obsidian, '.gitignore'), 'utf8') === 'workspace.json\nworkspace-mobile.json\ncache\n', 'BT-02 vault-local .gitignore is exact');

    const appPath = join(obsidian, 'app.json');
    const operatorConfig = '{\"operator\":true}';
    writeFileSync(appPath, operatorConfig, 'utf8');
    await call({ action: 'query' });
    expect(readFileSync(appPath, 'utf8') === operatorConfig, 'BT-02 later brain ops never clobber operator-edited Obsidian config');
  }

                                                                              
                                                                               
                                   
                                                                              
  const SLUG1 = 'heliotrope-routing';
  const KEYWORD = 'heliotrope';
  {
    const r = await call({
      action: 'ingest', slug: SLUG1, title: 'Heliotrope Routing', type: 'concept',
      content: `The ${KEYWORD} routing concept: packets follow the sun. Distinctive body keyword for query ranking.`,
      tags: ['routing', 'test'], sources: ['raw/heliotrope-paper.md'],
    });
    expect(!r.startsWith('error:'), `BT-03 valid ingest does NOT error (got: ${r.slice(0, 100)})`);
    let j = null; try { j = JSON.parse(r); } catch {}
    if (!j) fail('BT-03 valid ingest returns JSON');
    else {
      expect(j.ok === true, 'BT-03 ingest.ok === true');
      expect(j.page === `wiki/${SLUG1}.md`, `BT-03 ingest.page === wiki/${SLUG1}.md (got ${j.page})`);
      expect(j.indexedPages === 1, `BT-03 ingest.indexedPages === 1 (got ${j.indexedPages})`);
    }
                                                     
    const pagePath = join(BRAIN, 'wiki', `${SLUG1}.md`);
    expect(existsSync(pagePath), `BT-03 ${SLUG1}.md written under .apex/brain/wiki/`);
    if (existsSync(pagePath)) {
      const src = readFileSync(pagePath, 'utf8').replace(/\r\n/g, '\n');
      expect(src.startsWith('---'), 'BT-03 page starts with YAML frontmatter fence');
                                                                                    
                                                                                           
      expect(/title:\s*.*Heliotrope Routing/.test(src) || /^#\s+Heliotrope Routing/m.test(src), 'BT-03 page persists the title (frontmatter title: or body H1)');
      expect(/type:\s*concept/.test(src), 'BT-03 frontmatter carries type: concept');
      expect(/created:\s*\d{4}-\d{2}-\d{2}/.test(src) && /updated:\s*\d{4}-\d{2}-\d{2}/.test(src), 'BT-03 frontmatter carries created + updated dates (YYYY-MM-DD)');
      expect(src.includes(KEYWORD), 'BT-03 page body carries the content');
    }
                                                                  
    const idxPath = join(BRAIN, 'index.md');
    expect(existsSync(idxPath), 'BT-03 index.md exists after ingest');
    if (existsSync(idxPath)) expect(readFileSync(idxPath, 'utf8').includes(SLUG1), `BT-03 index.md table lists ${SLUG1}`);
    const logPath = join(BRAIN, 'log.md');
    expect(existsSync(logPath) && readFileSync(logPath, 'utf8').includes(SLUG1), 'BT-03 log.md appended an ingest line naming the slug');
  }

                                                                              
                                                                        
                                                                              
  {
    const base = { action: 'ingest', title: 'X', content: 'body', sources: ['raw/x.md'] };
    const badType = await call({ ...base, slug: 'bad-type-page', type: 'bogus' });
    expect(badType.startsWith('error:'), `BT-04 type 'bogus' -> error: (got: ${badType.slice(0, 80)})`);
    expect(!existsSync(join(BRAIN, 'wiki', 'bad-type-page.md')), 'BT-04 rejected bad-type ingest wrote NO file');

    const escapes = ['../escape', '..\\escape', 'sub/dir', 'sub\\dir', '..'];
    for (const slug of escapes) {
      const r = await call({ ...base, slug, type: 'concept' });
      expect(r.startsWith('error:'), `BT-04 unsafe slug ${JSON.stringify(slug)} -> error:`);
    }
                                                                                     
    expect(!existsSync(join(WS, '.apex', 'escape.md')) && !existsSync(join(WS, 'escape.md')) && !existsSync(join(tmp, 'escape.md')),
      'BT-04 traversal slug left NO file outside .apex/brain');

    const big = await call({ ...base, slug: 'too-big', type: 'concept', content: 'x'.repeat(30000) });
    expect(big.startsWith('error:'), `BT-04 30000-char content -> error: (24000-byte cap; got: ${big.slice(0, 80)})`);
    expect(!existsSync(join(BRAIN, 'wiki', 'too-big.md')), 'BT-04 oversized ingest wrote NO file');

                           
    const noContent = await call({ action: 'ingest', slug: 'no-content', type: 'concept', title: 'T' });
    expect(noContent.startsWith('error:'), 'BT-04 ingest without content -> error:');

                                                                                 
                                                                                     
                                                                       
    const WS2 = join(tmp, 'ws2');
    const noTitle = await call({ action: 'ingest', slug: 'derived-title', type: 'concept', content: 'body only' }, { workspaceDir: WS2 });
    expect(!noTitle.startsWith('error:'), 'BT-04 ingest without title tolerated (title derived from slug)');
    if (!noTitle.startsWith('error:')) {
      const src2 = readFileSync(join(WS2, '.apex', 'brain', 'wiki', 'derived-title.md'), 'utf8');
      expect(/derived title/i.test(src2), 'BT-04 derived title (from slug) persisted in the page');
    }

                                                                                                       
    const idx = readFileSync(join(BRAIN, 'index.md'), 'utf8');
    expect(idx.includes(SLUG1) && !idx.includes('too-big') && !idx.includes('bad-type-page'), 'BT-04 index.md unpolluted by rejected ingests');
  }

                                                                              
                                                          
                                                                              
  const SLUG2 = 'dangling-notes';
  {
    const j = await callJson({
      action: 'ingest', slug: SLUG2, title: 'Dangling Notes', type: 'summary',
      content: 'Summary that cites [[wiki/does-not-exist.md]] which is not real.',
      tags: ['test'], sources: [],
    }, 'BT-03 ingest page 2');
    if (j) {
      expect(j.ok === true && j.page === `wiki/${SLUG2}.md`, 'BT-03 page 2 ingested');
      expect(j.indexedPages === 2, `BT-03 indexedPages === 2 after second ingest (got ${j.indexedPages})`);
    }
  }

                                                                              
                                                       
                                                                              
  {
    const l = await callJson({ action: 'lint' }, 'BT-06 lint');
    if (l) {
      expect(l.ok === true, 'BT-06 lint.ok === true');
      expect(Array.isArray(l.issues), 'BT-06 lint.issues is an array');
      expect(l.counts && typeof l.counts === 'object', 'BT-06 lint.counts present');
      const issues = Array.isArray(l.issues) ? l.issues : [];
      const forPage2 = (kind) => issues.some((i) => i && i.kind === kind && typeof i.page === 'string' && i.page.includes(SLUG2));
      expect(forPage2('broken-link'), `BT-06 lint reports broken-link on ${SLUG2} ([[wiki/does-not-exist.md]])`);
      expect(forPage2('missing-sources'), `BT-06 lint reports missing-sources on ${SLUG2}`);
                                                                        
      expect(!issues.some((i) => i && (i.kind === 'broken-link' || i.kind === 'missing-sources') && String(i.page).includes(SLUG1)),
        `BT-06 lint does NOT false-positive broken-link/missing-sources on healthy ${SLUG1}`);
    }
  }

                                                                              
                                                                         
                                                                              
  {
    const q = await callJson({ action: 'query', q: KEYWORD }, 'BT-05 query(keyword)');
    if (q) {
      expect(q.ok === true, 'BT-05 query.ok === true');
      expect(typeof q.index === 'string' && q.index.includes(SLUG1), 'BT-05 query returns the index.md catalog text');
      expect(Array.isArray(q.matches) && q.matches.some((m) => m && m.slug === SLUG1), `BT-05 query("${KEYWORD}") matches include ${SLUG1}`);
      const hit = (q.matches || []).find((m) => m && m.slug === SLUG1);
      if (hit) expect(typeof hit.title === 'string' && typeof hit.type === 'string' && typeof hit.score === 'number' && typeof hit.excerpt === 'string',
        'BT-05 match rows carry {slug,title,type,score,excerpt}');
    }
    const all = await callJson({ action: 'query' }, 'BT-05 query(no q)');
    if (all) {
      const slugs = (all.matches || []).map((m) => m && m.slug);
      expect(slugs.includes(SLUG1) && slugs.includes(SLUG2), 'BT-05 query without q returns ALL pages (both slugs)');
    }
  }

                                                                              
                                                      
                                                                              
  {
    const marker = `guard-log-${Date.now()}`;
    const lg = await callJson({ action: 'log', text: marker }, 'BT-07 log');
    if (lg) expect(lg.ok === true, 'BT-07 log.ok === true');
    expect(readFileSync(join(BRAIN, 'log.md'), 'utf8').includes(marker), 'BT-07 log.md carries the appended line');

    const s = await callJson({ action: 'status' }, 'BT-02 status(populated)');
    if (s) {
      expect(s.exists === true, 'BT-02 status(populated).exists === true');
      expect(s.pages === 2, `BT-02 status(populated).pages === 2 (got ${s.pages})`);
    }

    process.env.APEX_TEST_OBSIDIAN = 'none';
    const opened = await callJson({ action: 'open' }, 'BT-08 open');
    if (opened) {
      expect(opened.ok === true && opened.obsidianInstalled === false && opened.opened === false,
        'BT-08 absent Obsidian is detected before launch');
      expect(opened.vaultPath === BRAIN && opened.indexPath === join(BRAIN, 'index.md'), 'BT-08 open returns absolute vault + index paths');
      expect(opened.folderOpened === true, 'BT-08 missing-install fallback reports the folder opened');
      expect(opened.downloadUrl === 'https://obsidian.md/download', 'BT-08 missing-install result returns the official download URL');
      const calls = globalThis.__brainShellCalls || [];
      expect(calls.some(([kind, folder]) => kind === 'openPath' && folder === BRAIN),
        'BT-08 shell.openPath receives the brain vault path');
      expect(!calls.some(([kind]) => kind === 'openExternal'),
        'BT-08 missing-install path never fires the Obsidian protocol');
    }

    const obsidianCfg = join(tmp, 'obsidian-config');
    process.env.APEX_TEST_OBSIDIAN_CONFIG_DIR = obsidianCfg;
    process.env.APEX_TEST_OBSIDIAN = 'protocol';
    globalThis.__brainShellCalls.length = 0;
    const openedInstalled = await callJson({ action: 'open' }, 'BT-08b open');
    if (openedInstalled) {
      expect(openedInstalled.ok === true && openedInstalled.obsidianInstalled === true && openedInstalled.opened === true,
        'BT-08b installed Obsidian launches');
      expect(openedInstalled.method === 'protocol',
        'BT-08b uses the protocol launch when no exe path');
      const calls = globalThis.__brainShellCalls || [];
      expect(calls.some(([kind, uri]) => kind === 'openExternal' && uri === openedInstalled.obsidianUri),
        'BT-08b fires the obsidian:// URI via openExternal');
      const obsidianJson = JSON.parse(readFileSync(join(obsidianCfg, 'obsidian.json'), 'utf8'));
      expect(Object.values(obsidianJson.vaults || {}).some((entry) => entry?.path === BRAIN && entry?.open === true),
        'BT-08b registers the brain vault open in redirected obsidian.json');
    }
    delete process.env.APEX_TEST_OBSIDIAN;
    delete process.env.APEX_TEST_OBSIDIAN_CONFIG_DIR;

    const noWs = await call({ action: 'status' }, { workspaceDir: null });
    expect(noWs.startsWith('error:'), `BT-01 null workspaceDir -> error: (got: ${noWs.slice(0, 80)})`);
    const noWsIngest = await call({ action: 'ingest', slug: 'x', title: 'x', type: 'concept', content: 'x' }, { workspaceDir: null });
    expect(noWsIngest.startsWith('error:'), 'BT-01 null workspaceDir ingest -> error:');
  }

                                                                              
                                                                            
                                                                              
  {
    const wsEntries = existsSync(WS) ? readdirSync(WS) : [];
    expect(wsEntries.every((e) => e === '.apex'), `BT-04 workspace root holds only .apex (got: ${wsEntries.join(', ') || '<empty>'})`);
    const wikiEntries = readdirSync(join(BRAIN, 'wiki')).sort();
    expect(wikiEntries.join(',') === [`${SLUG2}.md`, `${SLUG1}.md`].sort().join(','),
      `BT-04 wiki/ holds exactly the two accepted pages (got: ${wikiEntries.join(', ')})`);
  }

} catch (err) {
  fail(`guard crashed: ${err && err.stack ? err.stack : err}`);
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}

if (failures) { console.error(`\ncheck:brain-tool ${failures} FAILURE(S)`); process.exit(1); }
console.log('\ncheck:brain-tool OK');
