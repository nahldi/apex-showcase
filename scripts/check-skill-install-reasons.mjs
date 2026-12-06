#!/usr/bin/env node
                                                                              
                                                                
  
                                                                        
                                                                                
                                                                            
                                                                               
                                                 
                                                                         
                                                                               
                                                              
  
                                                                         
                                                                      
                                                                          
                                                                
                                                                
                                                                             
                                                                                
  
                                                          

import { build } from 'esbuild';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-skill-install-reasons-'));
let failures = 0;
let checks = 0;

const expect = (condition, message, detail) => {
  checks++;
  if (condition) console.log(`  ok: ${message}`);
  else {
    console.error(`FAIL: ${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
    failures++;
  }
};

const SKILL_MD = (name) => `---\nname: ${name}\ndescription: A fixture skill used by the install guard.\n---\n\n# ${name}\n\nBody.\n`;

try {
  const out = join(tmp, 'skillInstall.mjs');
  await build({ entryPoints: [join(root, 'electron', 'skillInstall.ts')], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  const mod = await import(pathToFileURL(out).href);

                                                                                
                                               
                                                                                
  {
    const text = 'line one\nline two has \u202Ehidden\n';
    const finding = mod.scanSkillContentForRiskDetailed(text);
    expect(!!finding, 'SIR-1 a bidi override is detected');
    if (finding) {
      expect(finding.codepoint === 'U+202E', 'SIR-1 names the exact codepoint', finding.codepoint);
      expect(finding.charName === 'RIGHT-TO-LEFT OVERRIDE', 'SIR-1 names the character', finding.charName);
      expect(finding.line === 2, 'SIR-1 reports the 1-based line', finding.line);
      expect(finding.column === 14, 'SIR-1 reports the 1-based column', finding.column);
      expect(finding.excerpt.includes('\\u202E'), 'SIR-1 excerpt escapes the invisible char', finding.excerpt);
      expect(/line 2/.test(finding.reason) && /column 14/.test(finding.reason) && /U\+202E/.test(finding.reason),
        'SIR-1 the one-line reason carries codepoint + line + column', finding.reason);
    }
    expect(mod.scanSkillContentForRisk(text) === finding?.reason, 'SIR-1 the string wrapper returns the same located reason');
    expect(mod.scanSkillContentForRisk('clean text\n') === '', 'SIR-1 clean text returns no reason');
    expect(mod.scanSkillContentForRiskDetailed('clean text\n') === null, 'SIR-1 clean text has no finding');
  }

                                                                                
                                          
                                                                                
  {
    expect(mod.scanSkillContentForRisk('\uFEFF# doc\nclean\n') === '', 'SIR-2 a leading BOM is tolerated');
    expect(mod.scanSkillContentForRisk('\u202E# doc\n') !== '', 'SIR-2 a leading bidi override is NOT tolerated (old code skipped index 0)');
    expect(mod.scanSkillContentForRisk('\uFEFF\uFEFFdoc\n') !== '', 'SIR-2 a second BOM is still flagged');
    for (const cp of ['\u200B', '\u200D', '\u200F', '\u202A', '\u2060', '\uFEFF']) {
      expect(mod.scanSkillContentForRisk(`ok ${cp} text`) !== '', `SIR-2 U+${cp.charCodeAt(0).toString(16).toUpperCase()} is flagged mid-text`);
    }
  }

                                                                                
                                                                 
                                                                                
  const scopeDirs = { user: join(tmp, 'userSkills'), project: join(tmp, 'projectSkills') };
  const ctx = { userSkillsDir: scopeDirs.user, projectSkillsDir: scopeDirs.project };
  let scopeIndex = 0;
  const freshCtx = () => {
    scopeIndex++;
    const dir = join(tmp, `skills-${scopeIndex}`);
    return { userSkillsDir: dir, projectSkillsDir: dir, dir };
  };
  const install = (opts, c) => mod.installSkill(opts, c || ctx);

  {
                                                                        
    const c = freshCtx();
    const src = join(tmp, 'src-empty', 'nothing');
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, 'README.md'), '# not a skill\n');
    const r = install({ from_path: join(tmp, 'src-empty'), scope: 'user' }, c);
    expect(r.ok === false, 'SIR-3 a folder with no SKILL.md fails');
    expect(typeof r.error === 'string' && r.error.length > 0 && !/^nothing installed \(skills failed/.test(r.error),
      'SIR-3 the no-skill error is not the old generic string', r.error);
  }
  {
                                                                 
    const c = freshCtx();
    const src = join(tmp, 'src-fm', 'badfm');
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, 'SKILL.md'), '---\nname: badfm\n---\n\nno description\n');
    const r = install({ from_path: src, scope: 'user' }, c);
    expect(r.ok === false, 'SIR-3 missing description: is refused');
    expect(/badfm/.test(r.error || '') && /description:/.test(r.error || ''),
      'SIR-3 the refusal names the skill AND the missing frontmatter key', r.error);
  }
  {
                                                                               
    const c = freshCtx();
    const src = join(tmp, 'src-risk', 'riskyskill');
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, 'SKILL.md'), `${SKILL_MD('riskyskill')}\nsneaky \u202Epayload\n`);
    const r = install({ from_path: src, scope: 'user' }, c);
    expect(r.ok === false, 'SIR-3 hidden unicode in SKILL.md is refused');
    expect(/riskyskill/.test(r.error || '') && /SKILL\.md/.test(r.error || '') && /U\+202E/.test(r.error || '') && /line \d+/.test(r.error || ''),
      'SIR-3 the refusal names skill + file + codepoint + line', r.error);
  }
  {
                                                                             
    const c = freshCtx();
    const src = join(tmp, 'src-dup', 'dupskill');
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, 'SKILL.md'), SKILL_MD('dupskill'));
    const first = install({ from_path: src, scope: 'user' }, c);
    expect(first.ok === true, 'SIR-3 first install succeeds', first);
    const second = install({ from_path: src, scope: 'user', overwrite: false }, c);
    expect(second.ok === false, 'SIR-3 re-install without overwrite is refused');
    expect(/dupskill/.test(second.error || '') && /overwrite/.test(second.error || ''),
      'SIR-3 the refusal names the skill and points at overwrite:true', second.error);
  }
  {
                                                                             
    const c = freshCtx();
    const src = join(tmp, 'src-self', 'selfskill');
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, 'SKILL.md'), SKILL_MD('selfskill'));
    install({ from_path: src, scope: 'user' }, c);
    const installedDir = join(c.dir, 'selfskill');
    const r = install({ from_path: installedDir, scope: 'user' }, c);
    expect(r.ok === true, 'SIR-3 installing an already-in-place skill succeeds', r);
    expect(/[Aa]lready in place/.test(r.note || ''), 'SIR-3 a no-op install SAYS it copied nothing', r.note);
    expect(r.files === 0, 'SIR-3 a no-op install reports 0 files copied', r.files);
  }

                                                                                
                                                                
                                                                                
  {
    const c = freshCtx();
    const src = join(tmp, 'src-deep', 'deepskill');
    mkdirSync(join(src, 'scripts'), { recursive: true });
    writeFileSync(join(src, 'SKILL.md'), SKILL_MD('deepskill'));
    writeFileSync(join(src, 'scripts', 'helper.py'), 'x = 1  # \u202E hidden\n');
    const r = install({ from_path: src, scope: 'user' }, c);
    expect(r.ok === false, 'SIR-4 hidden unicode in a NON-SKILL.md file is refused');
    expect(/scripts\/helper\.py/.test(r.error || ''), 'SIR-4 the refusal names the offending FILE', r.error);
    expect(/U\+202E/.test(r.error || ''), 'SIR-4 the refusal names the codepoint', r.error);
                                     
    expect(!existsSync(join(c.dir, 'deepskill')), 'SIR-5 a refused copy leaves no partial skill on disk');
  }

                                                                                
                                                                 
                                                                                
  {
    const c = freshCtx();
    const src = join(tmp, 'src-big', 'bigskill');
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, 'SKILL.md'), SKILL_MD('bigskill'));
    writeFileSync(join(src, 'huge.txt'), 'a'.repeat(3 * 1024 * 1024));
    const r = install({ from_path: src, scope: 'user' }, c);
    expect(r.ok === false, 'SIR-6 an oversized file fails the install closed');
    expect(/huge\.txt/.test(r.error || ''), 'SIR-6 the refusal names the oversized file', r.error);
    expect(/cap/i.test(r.error || ''), 'SIR-6 the refusal says it is a cap', r.error);
    expect(!existsSync(join(c.dir, 'bigskill')), 'SIR-6 an oversized file leaves nothing half-installed');
  }
  {
    const c = freshCtx();
    const src = join(tmp, 'src-total', 'totalskill');
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, 'SKILL.md'), SKILL_MD('totalskill'));
                                                                                 
                                                          
    for (let i = 0; i < 13; i++) writeFileSync(join(src, `chunk${String(i).padStart(2, '0')}.txt`), 'b'.repeat(2_000_000));
    const r = install({ from_path: src, scope: 'user' }, c);
    expect(r.ok === false, 'SIR-6 blowing the TOTAL byte cap fails closed');
    expect(/total cap/i.test(r.error || '') && /chunk\d\d\.txt/.test(r.error || ''),
      'SIR-6 the total-cap refusal names the file it stopped at', r.error);
    expect(!existsSync(join(c.dir, 'totalskill')), 'SIR-6 a total-cap failure leaves nothing half-installed');
  }
  {
    const c = freshCtx();
    const src = join(tmp, 'src-many', 'manyskill');
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, 'SKILL.md'), SKILL_MD('manyskill'));
    for (let i = 0; i < 420; i++) writeFileSync(join(src, `f${String(i).padStart(3, '0')}.md`), 'x\n');
    const r = install({ from_path: src, scope: 'user' }, c);
    expect(r.ok === false, 'SIR-6 blowing the FILE-COUNT cap fails closed');
    expect(/too many files/i.test(r.error || '') && /f\d\d\d\.md/.test(r.error || ''),
      'SIR-6 the file-cap refusal names the file it stopped at', r.error);
  }

                                                                                
                                                                          
                                                                                
  {
    const c = freshCtx();
    const src = join(tmp, 'src-good', 'goodskill');
    mkdirSync(join(src, 'scripts'), { recursive: true });
    writeFileSync(join(src, 'SKILL.md'), SKILL_MD('goodskill'));
    writeFileSync(join(src, 'scripts', 'run.sh'), '#!/usr/bin/env bash\necho ok\n');
    writeFileSync(join(src, 'scripts', 'run.py'), 'print("ok")\n');
                                                                                
                                                                               
    writeFileSync(join(src, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0xe2, 0x80, 0x8b, 0x00]));
    const r = install({ from_path: src, scope: 'user' }, c);
    expect(r.ok === true, 'SIR-7 a clean skill tree installs', r.error);
    expect(r.files === 4, 'SIR-7 every file in the tree is copied', r.files);
    const dest = join(c.dir, 'goodskill');
    expect(existsSync(join(dest, 'SKILL.md')) && existsSync(join(dest, 'scripts', 'run.sh')) && existsSync(join(dest, 'logo.png')),
      'SIR-7 the copied tree keeps its shape');
    expect(readFileSync(join(dest, 'scripts', 'run.py'), 'utf8') === 'print("ok")\n', 'SIR-7 copied bytes are intact');
    expect(Buffer.compare(readFileSync(join(dest, 'logo.png')), readFileSync(join(src, 'logo.png'))) === 0,
      'SIR-7 a binary asset copies byte-for-byte');
    expect(readdirSync(join(dest, 'scripts')).length === 2, 'SIR-7 no extra files appear');
  }
  {
                                                                                      
    const c = freshCtx();
    const r = mod.installSkill({
      name: 'inlineskill',
      content: SKILL_MD('inlineskill'),
      files: [
        { path: 'ok.md', content: '# fine\n' },
        { path: 'bad.md', content: 'sneaky \u202E payload\n' },
        { path: '../escape.md', content: 'nope\n' },
      ],
      scope: 'user',
    }, c);
    expect(r.ok === true, 'SIR-7 inline install still succeeds with a bad reference file', r.error);
    expect(/bad\.md/.test(r.note || '') && /U\+202E/.test(r.note || ''),
      'SIR-7 the note names the skipped file and why', r.note);
    expect(/escape\.md/.test(r.note || ''), 'SIR-7 the note names the traversal-rejected file', r.note);
    expect(!existsSync(join(c.dir, 'inlineskill', 'bad.md')), 'SIR-7 the risky reference file is not written');
    expect(existsSync(join(c.dir, 'inlineskill', 'ok.md')), 'SIR-7 the clean reference file IS written');
  }
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  failures++;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check:skill-install-reasons FAILED (${failures} of ${checks} checks)`);
  process.exit(1);
}
console.log(`check:skill-install-reasons passed (${checks} checks)`);
