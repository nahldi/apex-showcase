                                                                           
                                                                   
                                                                                
                                                                                 
                                                                                     
                                                                                
                                                                    
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
                                                                                 
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const chat = readFileSync(path.join(root, 'src/components/ChatPane.tsx'), 'utf8').replace(/\r\n/g, '\n');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

const fn = main.match(/function skillDescriptionFromMarkdown\(readme: string\): string \{[\s\S]*?\n\}/);
need(!!fn, 'skillDescriptionFromMarkdown must exist');
const body = fn ? fn[0] : '';

                                                          
need(/\/\^\[>\|\]\[\+-\]\?\$\//.test(body), 'parser must detect a folded/literal block scalar marker');
                                                    
need(/after\.startsWith\("'"\)/.test(body), 'parser must handle a single-quoted scalar');
need(/replace\(\/''\/g,\s*"'"\)/.test(body), "parser must unescape single-quoted YAML ('' -> ')");
                                                      
need(/after\.startsWith\('"'\)/.test(body), 'parser must handle a double-quoted scalar');
need(/replace\(\/\\\\\(\.\)\/g,\s*'\$1'\)/.test(body), 'parser must unescape double-quoted backslash escapes');

                                                
need(/<available_skills/.test(chat), 'renderer must inject an <available_skills> catalog');
need(/call skill_read/.test(chat), 'the catalog must instruct the model to call skill_read on a match');
need(/CATALOG_CAP\s*=\s*\d+/.test(chat), 'the catalog must be hard-capped to bound prompt size');
need(/more not shown[\s\S]*?skill_list/.test(chat), 'the catalog must state overflow honestly (never silently truncate)');
need(/const catalogSkills = skills\s*\.filter\(\(sk\) => sk\.enabled && sk\.description/.test(chat),
  'renderer catalog must include every enabled described skill without body/trigger filtering');
need(!/injectedSkillNames/.test(chat),
  'renderer catalog must not filter rows by renderer-inlined bodies; main owns body injection');
need(!/autoActivateSkillBlocks|matchSkillTriggers/.test(chat),
  'renderer must not host private trigger matching or body activation');
                                                                                  
need(/\.sort\(\(a, b\) => \(b\.mtime \|\| 0\) - \(a\.mtime \|\| 0\)\)/.test(chat), 'the catalog must sort by mtime desc so a recently added skill survives the cap');
need(/const legacyCatalogFields = \{ description: skillDescriptionFromMarkdown\(readme\), mtime \};[\s\S]{0,260}\.\.\.legacyCatalogFields/.test(main),
  'listInstalledSkills must preserve each skill mtime through the catalog row for recency sorting');

                                                                
need(/function boundedSkillTriggersFromFrontmatter\(/.test(main), 'main must parse bounded trigger frontmatter');
need(/function matchSkillTriggers\(/.test(main), 'main must own bounded trigger matching');
need(/function autoActivateSkillBlocks\([\s\S]{0,220}latestUserTextRaw\?: string/.test(main),
  'main auto-activation must accept the latest user text');
need(/autoActivateSkillBlocks\(payload\.sessionId, cxWs, payload\.system, payload\.latestUserText, activeSkillFingerprint\)/.test(main),
  'OpenAI/xAI composition must inject host-matched bodies with latest-user-text parity');
need(/autoActivateSkillBlocks\(payload\.sessionId, payload\.cwd, userSystem, payload\.latestUserText\)/.test(main),
  'Claude/headless/worker composition must inject host-matched bodies with latest-user-text parity');
need(/const existingOpen = `<skill name="\$\{skill\.name\}"`[\s\S]{0,700}if \(existingStart >= 0 \|\| legacyRendererStart >= 0\)/.test(main),
  'main body injection must dedupe any body already present in system text');

                                                                     
need(/function buildSkillCatalogBlock\(\): string \{/.test(main), 'main must define buildSkillCatalogBlock so every agent path can inject the catalog');
need(/SKILL_CATALOG_CAP\s*=\s*\d+/.test(main), 'the main-process catalog must be hard-capped');
need(/<available_skills note="Installed skills/.test(main), 'buildSkillCatalogBlock must emit the same <available_skills> directive as the renderer');
need(/compact names follow[\s\S]*?call skill_list for metadata/.test(main), 'the main catalog must state overflow honestly');
need(/\.sort\(\(a, b\) => priority\(b\) - priority\(a\) \|\| \(b\.mtime \|\| 0\) - \(a\.mtime \|\| 0\)/.test(main),
  'the main catalog must use mtime descending within activation priority before applying its cap');
need(/const hasCatalog = systemBlocks\.some\(\(b\) => b\.text && b\.text\.includes\('<available_skills'\)\)/.test(main),
  'Claude composition must skip a catalog already supplied by the renderer');
need(/if \(!hasCatalog\) \{[\s\S]*?buildSkillCatalogBlock/.test(main),
  'Claude composition must inject a catalog for non-renderer callers');
const enriched = (main.match(/function enrichedCodexPayload\(payload: ChatPayload\): ChatPayload \{[\s\S]*?\n\}/) || [''])[0];
need(/payload\.system\?\.includes\('<available_skills'\)/.test(enriched),
  'OpenAI/xAI composition must skip a catalog already supplied by the renderer');
need(/buildSkillCatalogBlock(?:ForSession)?\(/.test(enriched),
  'OpenAI/xAI composition must inject the installed skill catalog before provider routing returns');

                                                                                   
                                                                                    
                                                                 
need(/function listSkillBundledFiles\(skillName: string\): string\[\]/.test(main), 'main must define listSkillBundledFiles to surface a skill\'s bundled files');
need(/if \(op === 'read'\)[\s\S]*?skillsRoot[\s\S]*?return null;/.test(main), 'isPathProtected must allow READS under the skills store so bundled skill files are readable');
need(/<skill_files note="This skill bundles the files below/.test(main), 'skill_read must surface bundled files so the agent can follow a multi-file skill');

if (fails.length) {
  console.error('check-skill-any-host: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-skill-any-host: OK');
