#!/usr/bin/env node
                                                                               
                                                                            
                                                                            
                                                                
                                                                    
                                                       
                                                                   
                                                            
                                                     
                                                                              
                                                                        
                                                  
                                                                               
                                                                        
                                                                          

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import {
  mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, mkdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-skillinstall-'));
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

async function bundleImport(entryTs) {
  const outfile = join(tmp, `mod-${Math.random().toString(36).slice(2)}.mjs`);
  await build({
    entryPoints: [entryTs],
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

                                                                                      
let dirSeq = 0;
function freshDirs() {
  const base = join(tmp, `case-${dirSeq++}`);
  const userSkillsDir = join(base, 'user-skills');
  const projectSkillsDir = join(base, 'project-skills');
  mkdirSync(userSkillsDir, { recursive: true });
  mkdirSync(projectSkillsDir, { recursive: true });
  return { base, userSkillsDir, projectSkillsDir };
}

const VALID_MD = '---\nname: demo\ndescription: A demo skill for tests.\n---\n# Demo\nbody';

try {
  const { installSkill, sanitizeSkillDirName, parseSkillFrontmatter, scanSkillContentForRisk } =
    await bundleImport(join(root, 'electron', 'skillInstall.ts'));

                                               
  {
    const d = freshDirs();
    const r = installSkill({ name: 'demo', content: VALID_MD, scope: 'user' },
      { userSkillsDir: d.userSkillsDir, projectSkillsDir: d.projectSkillsDir });
    const mdPath = join(d.userSkillsDir, 'demo', 'SKILL.md');
    (r.ok === true && r.live === true && existsSync(mdPath) && readFileSync(mdPath, 'utf8') === VALID_MD)
      ? ok('SI-01 content mode installs demo/SKILL.md, ok+live')
      : fail('SI-01 content install failed: ' + JSON.stringify(r));
  }

                                                        
  {
    const d = freshDirs();
    const r = installSkill({ name: 'nofm', content: '# no frontmatter', scope: 'user' },
      { userSkillsDir: d.userSkillsDir });
    (r.ok === false && !existsSync(join(d.userSkillsDir, 'nofm')))
      ? ok('SI-02 missing frontmatter rejected, no dir created')
      : fail('SI-02 no-frontmatter content should fail with nothing written: ' + JSON.stringify(r));
  }

                                                        
  {
    const d = freshDirs();
    const md = '---\nname: onlyname\n---\n# body';
    const r = installSkill({ content: md, scope: 'user' }, { userSkillsDir: d.userSkillsDir });
    (r.ok === false && parseSkillFrontmatter(md).ok === false)
      ? ok('SI-03 frontmatter with name but no description rejected')
      : fail('SI-03 name-only frontmatter should fail: ' + JSON.stringify(r));
  }

                                                      
  {
    const d = freshDirs();
    const s1 = sanitizeSkillDirName('../evil');
    const s2 = sanitizeSkillDirName('..\\evil');
    const sanitizedSafe = (s) => !s.includes('..') && !s.includes('/') && !s.includes('\\');
    (sanitizedSafe(s1) && sanitizedSafe(s2))
      ? ok(`SI-04a sanitizeSkillDirName strips traversal ('../evil' -> '${s1}')`)
      : fail(`SI-04a sanitized name still dangerous: '${s1}' / '${s2}'`);
    const md = '---\nname: evil\ndescription: traversal test.\n---\n# x';
    const r = installSkill({ name: '../evil', content: md, scope: 'user' },
      { userSkillsDir: d.userSkillsDir });
    const escaped = existsSync(join(d.base, 'evil')) || existsSync(join(tmp, 'evil'));
    (r.ok === true && r.dir && r.dir.startsWith(d.userSkillsDir) && !escaped)
      ? ok('SI-04b traversal name install stays inside userSkillsDir')
      : fail('SI-04b traversal install escaped or failed: ' + JSON.stringify(r));
  }

                                                   
  {
    const d = freshDirs();
    const srcDir = join(d.base, 'pathmode');                                                
    mkdirSync(join(srcDir, 'references'), { recursive: true });
    writeFileSync(join(srcDir, 'SKILL.md'), '---\nname: pathmode\ndescription: Copied skill.\n---\n# P', 'utf8');
    writeFileSync(join(srcDir, 'references', 'a.md'), 'ref body', 'utf8');
    const r = installSkill({ from_path: srcDir, scope: 'user' }, { userSkillsDir: d.userSkillsDir });
    const dest = join(d.userSkillsDir, 'pathmode');
    (r.ok === true && existsSync(join(dest, 'SKILL.md')) && existsSync(join(dest, 'references', 'a.md')))
      ? ok('SI-05 from_path copies SKILL.md + references/a.md')
      : fail('SI-05 from_path install failed: ' + JSON.stringify(r));
  }

                                           
  {
    const d = freshDirs();
    const srcDir = join(d.base, 'empty-src');
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(join(srcDir, 'readme.txt'), 'not a skill', 'utf8');
    const r = installSkill({ from_path: srcDir, scope: 'user' }, { userSkillsDir: d.userSkillsDir });
    (r.ok === false)
      ? ok('SI-06 from_path with no SKILL.md fails')
      : fail('SI-06 should fail without SKILL.md: ' + JSON.stringify(r));
  }

                                                         
  {
    const d = freshDirs();
    const dirs = { userSkillsDir: d.userSkillsDir };
    const first = installSkill({ name: 'demo', content: VALID_MD, scope: 'user' }, dirs);
    if (!first.ok) fail('SI-07 setup install failed: ' + JSON.stringify(first));
    const skillDir = join(d.userSkillsDir, 'demo');
    writeFileSync(join(skillDir, '.disabled'), '', 'utf8');
    const refuse = installSkill({ name: 'demo', content: VALID_MD, scope: 'user', overwrite: false }, dirs);
    (refuse.ok === false)
      ? ok('SI-07a overwrite:false refuses an existing skill')
      : fail('SI-07a overwrite:false should refuse: ' + JSON.stringify(refuse));
    const md2 = '---\nname: demo\ndescription: Replaced body.\n---\n# v2';
    const replace = installSkill({ name: 'demo', content: md2, scope: 'user' }, dirs);
    (replace.ok === true
      && readFileSync(join(skillDir, 'SKILL.md'), 'utf8') === md2
      && existsSync(join(skillDir, '.disabled')))
      ? ok('SI-07b default overwrite replaces content and preserves .disabled')
      : fail('SI-07b overwrite should replace + keep .disabled: ' + JSON.stringify(replace));
  }

                                            
  {
    const d = freshDirs();
    const r = installSkill({ name: 'demo', content: VALID_MD, scope: 'project' },
      { userSkillsDir: d.userSkillsDir, projectSkillsDir: '' });
    (r.ok === false && /workspace/i.test(r.error || ''))
      ? ok('SI-08 project scope without a workspace fails mentioning workspace')
      : fail('SI-08 unset projectSkillsDir should fail with a workspace hint: ' + JSON.stringify(r));
  }

                                  
  {
    const d = freshDirs();
    const dirs = { userSkillsDir: d.userSkillsDir };
    const both = installSkill({ from_path: d.base, content: VALID_MD, scope: 'user' }, dirs);
    const neither = installSkill({ name: 'x', scope: 'user' }, dirs);
    (both.ok === false && neither.ok === false)
      ? ok('SI-09 both-sources and no-source both fail')
      : fail('SI-09 expected both/neither to fail: ' + JSON.stringify({ both, neither }));
  }

                                                      
  {
    const d = freshDirs();
    const risky = scanSkillContentForRisk('abc\u202Edef');
    const clean = scanSkillContentForRisk('a perfectly ordinary skill body');
    (typeof risky === 'string' && risky.length > 0 && clean === '')
      ? ok('SI-10a scanner flags bidi char with a reason; clean text passes')
      : fail(`SI-10a scanner wrong: risky='${risky}' clean='${clean}'`);
    const md = '---\nname: sneaky\ndescription: Hidden char.\n---\n# body \u200Bhidden';
    const r = installSkill({ content: md, scope: 'user' }, { userSkillsDir: d.userSkillsDir });
    (r.ok === false && !existsSync(join(d.userSkillsDir, 'sneaky')))
      ? ok('SI-10b content install with a zero-width char is refused')
      : fail('SI-10b zero-width content should be refused: ' + JSON.stringify(r));
  }

                                                                  
  {
    const d = freshDirs();
    const r = installSkill({
      name: 'extras', scope: 'user',
      content: '---\nname: extras\ndescription: Extra-file test.\n---\n# E',
      files: [
        { path: '../escape.md', content: 'should not land' },
        { path: 'references/good.md', content: 'fine' },
      ],
    }, { userSkillsDir: d.userSkillsDir });
    const skillDir = join(d.userSkillsDir, 'extras');
    const escaped = existsSync(join(d.userSkillsDir, 'escape.md')) || existsSync(join(d.base, 'escape.md'));
    (r.ok === true && !escaped
      && existsSync(join(skillDir, 'references', 'good.md'))
      && existsSync(join(skillDir, 'SKILL.md')))
      ? ok("SI-11 '..' extra file skipped; clean extra + SKILL.md written")
      : fail('SI-11 extra-files handling wrong: ' + JSON.stringify(r));
  }

                                                                                
  {
    const src = readFileSync(join(root, 'electron', 'skillInstall.ts'), 'utf8');
    if (!src.includes('if (!fm.ok)')) {
      fail("SI-12 mutation anchor 'if (!fm.ok)' not found in skillInstall.ts");
    } else {
      const mutatedTs = join(tmp, 'skillInstall.mutated.ts');
      writeFileSync(mutatedTs, src.replace('if (!fm.ok)', 'if (false)'), 'utf8');
      const mut = await bundleImport(mutatedTs);
      const d = freshDirs();
      const r = mut.installSkill({ name: 'mutant', content: '# no frontmatter', scope: 'user' },
        { userSkillsDir: d.userSkillsDir });
      (r.ok === true && existsSync(join(d.userSkillsDir, 'mutant', 'SKILL.md')))
        ? ok('SI-12 neutralized frontmatter gate flips SI-02 (check is load-bearing)')
        : fail('negative test useless: frontmatter mutation did not flip the result: ' + JSON.stringify(r));
    }
  }

  if (failures === 0) console.log('check-skill-install: all checks passed');
} catch (e) {
  fail('threw: ' + (e && e.stack || e));
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}
process.exit(failures === 0 ? 0 : 1);
