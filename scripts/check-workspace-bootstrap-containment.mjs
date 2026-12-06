import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

let main = fs.readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const fixtureArg = process.argv.find((value) => value.startsWith('--fixture='));
const fixture = fixtureArg ? fixtureArg.slice('--fixture='.length) : '';
if (fixture === 'unsafe-bootstrap-writer') {
  main = main.replace(
    'secureWriteWorkspaceApexFile(storage, bootPath, workspaceBootstrapTemplate(resolved), { mustCreate: true });',
    'atomicWriteSync(bootPath, workspaceBootstrapTemplate(resolved));',
  );
} else if (fixture) {
  throw new Error(`unknown fixture: ${fixture}`);
}
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

need(/function inspectWorkspaceApexStorage\(/.test(main), 'workspace .apex containment inspector missing');
const resolver = main.match(/function resolveNearestWorkspaceDir\([\s\S]*?\n\}/)?.[0] || '';
need(/inspectWorkspaceApexStorage\(dir, false\)/.test(resolver), 'nearest-workspace resolver must reject junction-backed .apex markers');
need(/function ensureWorkspaceBootstrap\([\s\S]*?inspectWorkspaceApexStorage\(resolved, write\)/.test(main), 'bootstrap create/read must pass containment inspection');
need(/function ensureWorkspaceBootstrap\([\s\S]*?secureWriteWorkspaceApexFile\(storage, bootPath, workspaceBootstrapTemplate\(resolved\), \{ mustCreate: true \}\)/.test(main), 'new bootstrap must use the contained secure writer');
const importer = main.match(/function workspaceBootstrapImport\([\s\S]*?\n\}/)?.[0] || '';
need(/inspectWorkspaceApexStorage\(scan\.workspace, false\)/.test(importer), 'workspace import must revalidate .apex and leaf targets');
need(/secureWriteWorkspaceApexFile\(beforeWrite, beforeWrite\.bootPath,/.test(importer), 'workspace import must use the revalidated contained writer');
const rules = main.match(/function buildUntrustedWorkspaceRulesBlock\([\s\S]*?\n\}/)?.[0] || '';
need(/inspectWorkspaceApexStorage\(workspaceDir, false\)/.test(rules), 'workspace-rule reads must validate the manifest leaf before reading');

try {
  const key = main.match(/function codexMigrationPathKey\([\s\S]*?\n\}/)?.[0] || '';
  const inspect = main.match(/function inspectWorkspaceApexStorage\([\s\S]*?\n\}/)?.[0] || '';
  need(Boolean(key && inspect), 'could not extract workspace containment helper');
  if (key && inspect) {
    const source = `const WORKSPACE_BOOTSTRAP_FILE='AGENTS.md', WORKSPACE_IMPORT_MANIFEST='workspace-imports.json';\nfunction compareMutationPolicyPath(p){return String(path.resolve(String(p))).toLowerCase();}\nfunction canonicalMutationPolicyForRoots(roots){return { trustedRoots: roots.slice() };}\nfunction validatedCanonicalMutationRoots(policy){return policy.trustedRoots.map((r) => fs.realpathSync.native(r));}\n${key}\n${inspect}\n;globalThis.__inspect=inspectWorkspaceApexStorage;`;
    const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 } }).outputText;
    const context = { fs, path, process, globalThis: {} }; context.globalThis = context;
    vm.createContext(context); new vm.Script(js).runInContext(context);
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-workspace-containment-'));
    try {
      const outside = path.join(temp, 'outside');
      const junctionWs = path.join(temp, 'junction-ws');
      fs.mkdirSync(outside); fs.mkdirSync(junctionWs);
      fs.symlinkSync(outside, path.join(junctionWs, '.apex'), 'junction');
      need(context.__inspect(junctionWs, false).ok === false, '.apex junction must never qualify as a workspace marker/storage root');

      const safeWs = path.join(temp, 'safe-ws');
      fs.mkdirSync(path.join(safeWs, '.apex'), { recursive:true });
      fs.writeFileSync(path.join(outside, 'AGENTS.md'), 'outside');
      let leafFixtureMade = false;
      try {
        fs.symlinkSync(path.join(outside, 'AGENTS.md'), path.join(safeWs, '.apex', 'AGENTS.md'), 'file');
        leafFixtureMade = true;
      } catch {
                                                                               
                                                                              
                                                      
        const outsideLeaf = path.join(outside, 'leaf-dir');
        fs.mkdirSync(outsideLeaf);
        fs.symlinkSync(outsideLeaf, path.join(safeWs, '.apex', 'AGENTS.md'), 'junction');
        leafFixtureMade = true;
      }
      if (leafFixtureMade) need(context.__inspect(safeWs, false).ok === false, 'AGENTS.md leaf reparse point must reject before read/write');
      try { fs.unlinkSync(path.join(safeWs, '.apex', 'AGENTS.md')); } catch {}
      fs.writeFileSync(path.join(safeWs, '.apex', 'AGENTS.md'), 'safe');
      const result = context.__inspect(safeWs, false);
      need(result.ok === true && path.resolve(result.bootPath) === path.resolve(path.join(safeWs, '.apex', 'AGENTS.md')),
        'safe in-workspace .apex storage must remain usable');
    } finally { fs.rmSync(temp, { recursive:true, force:true }); }
  }
} catch (error) {
  failures.push(`executable workspace containment fixture threw: ${error instanceof Error ? error.message : String(error)}`);
}

if (failures.length) {
  console.error('check-workspace-bootstrap-containment: FAIL');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}
console.log('check-workspace-bootstrap-containment: OK');
