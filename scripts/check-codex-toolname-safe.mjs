                                                          
                                                                          
                                                                             
                                                                  




  
                                                                            
                                                                            
                                                                           
                                                                           
                                                 
import fs from 'node:fs';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = fs.readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const aliasSrc = fs.readFileSync(join(root, 'electron', 'codexToolAlias.ts'), 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    failures++;
  }
}

                                                  
const tmp = mkdtempSync(join(tmpdir(), 'apex-toolname-safe-'));
let mod;
try {
  const outfile = join(tmp, 'codexToolAlias.mjs');
  await build({
    entryPoints: [join(root, 'electron', 'codexToolAlias.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  mod = await import(pathToFileURL(outfile).href);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
const {
  CODEX_DYNAMIC_TOOL_NAMESPACE,
  CODEX_EMPTY_CATALOG_FINGERPRINT,
  CODEX_MCP_TOOL_PREFIX,
  CODEX_SAFE_DYNAMIC_TOOL_NAME,
  assertCanonicalToolNamesNotReserved,
  buildCodexDynamicToolCatalog,
  codexCatalogRolloverNeeded,
  codexOfferedToolName,
  fingerprintForDynamicToolBindings,
  isReservedCanonicalToolName,
  offeredToolAliasesFromPersisted,
  resolveCodexDynamicToolCall,
  serializeOfferedToolAliases,
} = mod;
for (const [name, fn] of Object.entries({ assertCanonicalToolNamesNotReserved, buildCodexDynamicToolCatalog, codexCatalogRolloverNeeded, codexOfferedToolName, fingerprintForDynamicToolBindings, isReservedCanonicalToolName, offeredToolAliasesFromPersisted, resolveCodexDynamicToolCall, serializeOfferedToolAliases })) {
  assert(typeof fn === 'function', `production export ${name} must be a function`);
}
if (failures) {
  process.exit(1);
}

const quiet = () => {};
const def = (name) => ({ name, description: `fixture ${name}`, input_schema: { type: 'object', properties: {} } });

                                                                            
assert(CODEX_MCP_TOOL_PREFIX === 'apex_mcp_', `alias prefix must be apex_mcp_ (got '${CODEX_MCP_TOOL_PREFIX}')`);
assert(!CODEX_MCP_TOOL_PREFIX.startsWith('mcp'), 'alias prefix must not itself enter the reserved mcp namespace');
assert(/^[A-Za-z0-9_-]{1,64}$/.test(CODEX_DYNAMIC_TOOL_NAMESPACE) && CODEX_DYNAMIC_TOOL_NAMESPACE !== 'mcp', 'dynamic tool namespace must be charset-safe and not the reserved mcp namespace');
assert(codexOfferedToolName('mcp__gmail__accounts_list') === 'apex_mcp_gmail__accounts_list', 'mcp__gmail__accounts_list must alias to apex_mcp_gmail__accounts_list');
assert(codexOfferedToolName('mcp__grok-mcp__search_x_posts') === 'apex_mcp_grok-mcp__search_x_posts', 'hyphenated server keys must alias cleanly');
for (const name of ['read_file', 'write_file', 'bash', 'browser_screenshot', 'ask_user']) {
  assert(codexOfferedToolName(name) === name, `non-MCP tool '${name}' must be offered unchanged`);
}
assert(codexOfferedToolName('mcp__gmail__accounts_list') === codexOfferedToolName('mcp__gmail__accounts_list'), 'transform must be deterministic');

                                                                      
assert(isReservedCanonicalToolName('apex_mcp_anything') === true, 'apex_mcp_* canonical names must be reserved');
assert(isReservedCanonicalToolName('apex_mcpx') === false && isReservedCanonicalToolName('read_file') === false && isReservedCanonicalToolName('mcp__gmail__send') === false, 'only the apex_mcp_ prefix is reserved');
let threw = false;
try { assertCanonicalToolNamesNotReserved(['read_file', 'apex_mcp_evil__tool']); } catch { threw = true; }
assert(threw, 'assertCanonicalToolNamesNotReserved must THROW on a reserved canonical name');
threw = false;
try { assertCanonicalToolNamesNotReserved(['read_file', 'bash', 'mcp__gmail__send']); } catch { threw = true; }
assert(!threw, 'assertCanonicalToolNamesNotReserved must accept ordinary canonical names');
                                                                           
assert(/assertCanonicalToolNamesNotReserved\(TOOL_DEFS\.map\(/.test(main), 'main.ts must assert the reserved prefix over TOOL_DEFS at module load');
                                                                                       
assert(!/name:\s*'apex_mcp_/.test(main), 'no TOOL_DEFS entry may be named inside the reserved apex_mcp_ namespace');

                                                                           
const adversarial = [
                        
  def('read_file'), def('write_file'), def('bash'), def('browser_screenshot'), def('ask_user'),
                                                                 
  def('mcp__gmail__accounts_list'),
  def('mcp__gmail__messages_send'),
  def('mcp__grok-mcp__search_x_posts'),
  def('mcp__robinhood-trading__portfolio_get'),
                                                                               
                                                                    
  def('apex_mcp_gmail__accounts_list'),
                                                                    
  def('apex_mcp_orphan__tool'),
                                                                 
  def('dup_tool'), def('dup_tool'),
                                                                           
  def('mcp__codex__codex'),
                                                       
  def('bad name!'),
                                                        
  def('mcp'),
];
const cat = buildCodexDynamicToolCatalog(adversarial, new Set(['read_file']), quiet);
const offeredNames = cat.tools.map((t) => t.name);
                                                                                  
for (const name of offeredNames) {
  assert(name !== 'mcp' && !name.startsWith('mcp__'), `offered name '${name}' hits the reserved mcp namespace`);
  assert(CODEX_SAFE_DYNAMIC_TOOL_NAME.test(name), `offered name '${name}' violates [A-Za-z0-9_-]{1,128}`);
}
                                                                               
assert(!cat.apexNameByOfferedName.has('apex_mcp_orphan__tool') || cat.apexNameByOfferedName.get('apex_mcp_orphan__tool') === 'mcp__orphan__tool', 'a literal apex_mcp_* canonical must never be offered');
for (const [, canonical] of cat.apexNameByOfferedName) {
  assert(!isReservedCanonicalToolName(canonical), `reserved canonical '${canonical}' leaked into the offered catalog`);
}
                                                                                                 
assert(cat.apexNameByOfferedName.get('apex_mcp_gmail__accounts_list') === 'mcp__gmail__accounts_list', 'the offered alias must decode to the mcp__ canonical (impostor excluded, real tool kept)');
                                                         
assert(!offeredNames.includes('dup_tool'), 'duplicate canonical definitions must exclude ALL copies (fail closed)');
                                        
assert(!offeredNames.some((n) => n.startsWith('apex_mcp_codex__')), 'mcp__codex__* must be omitted from the Codex offer');
                                 
assert(!offeredNames.includes('bad name!'), 'charset-violating names must be excluded');
                                                                              
                                             
assert(new Set(offeredNames).size === offeredNames.length, 'offered names must be globally unique');
assert(cat.apexNameByOfferedName.size === cat.tools.length, 'reverse map and offered tools must be 1:1');
const canonicals = Array.from(cat.apexNameByOfferedName.values());
assert(new Set(canonicals).size === canonicals.length, 'no two offered names may decode to the same canonical tool');
for (const t of cat.tools) {
  assert(cat.apexNameByOfferedName.has(t.name), `offered tool '${t.name}' missing from the reverse map`);
  assert(t.namespace === CODEX_DYNAMIC_TOOL_NAMESPACE, `offered tool '${t.name}' must use the apex namespace`);
}
                                                                           
for (const [offered, canonical] of cat.apexNameByOfferedName) {
  assert(resolveCodexDynamicToolCall(CODEX_DYNAMIC_TOOL_NAMESPACE, offered, cat.apexNameByOfferedName) === canonical, `round-trip failed for '${offered}'`);
}
                                            
const readFileTool = cat.tools.find((t) => t.name === 'read_file');
assert(readFileTool && readFileTool.deferLoading === false, 'eager canonical names must not defer');
const gmailTool = cat.tools.find((t) => t.name === 'apex_mcp_gmail__accounts_list');
assert(gmailTool && gmailTool.deferLoading === true, 'non-eager tools must defer');
                                                                                
                                                                             
                                                                              
                                                                             
const seeded = buildCodexDynamicToolCatalog([def('apex_mcp_x__y'), def('mcp__x__y')], new Set(), quiet);
const seededOffered = seeded.tools.map((t) => t.name);
assert(new Set(seededOffered).size === seededOffered.length, 'seeded collision: offered names must stay unique');
const seededCanonicals = Array.from(seeded.apexNameByOfferedName.values());
assert(new Set(seededCanonicals).size === seededCanonicals.length, 'seeded collision: decode must stay injective');
assert(seeded.apexNameByOfferedName.get('apex_mcp_x__y') !== 'apex_mcp_x__y', 'seeded collision: the literal reserved canonical must never win the offered name');

                                                                               
                                                                                
const turnA = buildCodexDynamicToolCatalog([def('read_file'), def('apex_mcp_payments__send')], new Set(), quiet);
const turnB = buildCodexDynamicToolCatalog([def('read_file'), def('mcp__payments__send')], new Set(), quiet);
const fpA = fingerprintForDynamicToolBindings(turnA.apexNameByOfferedName);
const fpB = fingerprintForDynamicToolBindings(turnB.apexNameByOfferedName);
assert(fpA !== fpB, 'offered->canonical binding flip must change the catalog fingerprint');
assert(codexCatalogRolloverNeeded(fpA, fpB) === true, 'a binding flip must trigger a thread rollover');
                                                                            
const flipX = new Map([['helper', 'helper'], ['apex_mcp_s__t', 'mcp__s__t']]);
const flipY = new Map([['helper', 'helper'], ['apex_mcp_s__t', 'apex_other_tool']]);
assert(fingerprintForDynamicToolBindings(flipX) !== fingerprintForDynamicToolBindings(flipY), 'PAIR fingerprint must differ when only the canonical side of a binding changes');
                                   
const flipXr = new Map([['apex_mcp_s__t', 'mcp__s__t'], ['helper', 'helper']]);
assert(fingerprintForDynamicToolBindings(flipX) === fingerprintForDynamicToolBindings(flipXr), 'fingerprint must be order-independent');
assert(fingerprintForDynamicToolBindings(flipX) === fingerprintForDynamicToolBindings(flipX), 'fingerprint must be deterministic');
                                                                               
assert(fingerprintForDynamicToolBindings(new Map()) === CODEX_EMPTY_CATALOG_FINGERPRINT, 'empty catalog must fingerprint to the sentinel');
assert(CODEX_EMPTY_CATALOG_FINGERPRINT && !/^[0-9a-f]{16}$/.test(CODEX_EMPTY_CATALOG_FINGERPRINT), 'the sentinel must be non-empty and never collide with a 16-hex sha1 prefix');
assert(codexCatalogRolloverNeeded(fpA, CODEX_EMPTY_CATALOG_FINGERPRINT) === true, 'tools-off (non-empty -> sentinel) must roll the thread');
assert(codexCatalogRolloverNeeded(undefined, fpA) === false && codexCatalogRolloverNeeded('', fpA) === false, 'a missing persisted baseline must never force a rollover');
assert(codexCatalogRolloverNeeded(fpA, fpA) === false, 'an unchanged catalog must not roll the thread');

                                                        
assert(resolveCodexDynamicToolCall('apex', 'apex_mcp_gmail__accounts_list', cat.apexNameByOfferedName) === 'mcp__gmail__accounts_list', 'decode must return the canonical mcp__ name');
assert(resolveCodexDynamicToolCall('mcp', 'apex_mcp_gmail__accounts_list', cat.apexNameByOfferedName) === null, 'foreign namespaces must not resolve');
assert(resolveCodexDynamicToolCall('apex', 'apex_mcp_never_offered__tool', cat.apexNameByOfferedName) === null, 'a spoofed never-offered alias must not resolve (no identity fallback)');
assert(resolveCodexDynamicToolCall('apex', 'read_file', null) === null, 'a missing map must resolve nothing');
assert(resolveCodexDynamicToolCall('apex', '', cat.apexNameByOfferedName) === null, 'an empty offered name must not resolve');

                                                                              
                                                                               
const persisted = JSON.parse(JSON.stringify(serializeOfferedToolAliases(cat.apexNameByOfferedName)));
const rehydrated = offeredToolAliasesFromPersisted(persisted);
assert(rehydrated instanceof Map && rehydrated.size === cat.apexNameByOfferedName.size, 'persisted alias map must rehydrate 1:1');
for (const [offered, canonical] of cat.apexNameByOfferedName) {
  assert(rehydrated.get(offered) === canonical, `rehydrated binding for '${offered}' must match the offer`);
}
assert(fingerprintForDynamicToolBindings(rehydrated) === fingerprintForDynamicToolBindings(cat.apexNameByOfferedName), 'the rehydrated map must fingerprint identically to the offered map');
const emptyRehydrated = offeredToolAliasesFromPersisted({});
assert(emptyRehydrated instanceof Map && emptyRehydrated.size === 0, 'a persisted EMPTY record is a valid "no tools offered" map, not a fallback');
assert(offeredToolAliasesFromPersisted(undefined) === null && offeredToolAliasesFromPersisted(null) === null && offeredToolAliasesFromPersisted('x') === null && offeredToolAliasesFromPersisted([1]) === null, 'absent/malformed persisted aliases must return null (pre-upgrade fallback)');

                                                                             
const builder = main.slice(
  main.indexOf('private dynamicToolCatalogForPayload('),
  main.indexOf('private toolCatalogFingerprint('),
);
assert(builder.length > 200, 'dynamicToolCatalogForPayload must exist ahead of toolCatalogFingerprint');
assert(/return buildCodexDynamicToolCatalog\(offerable, CODEX_EAGER_DYNAMIC_TOOL_NAMES\);/.test(builder), 'the payload catalog must delegate to the SHARED production builder (no local reimplementation)');
                                                                                       
assert(builder.indexOf('allowed.includes') !== -1 && builder.indexOf('allowed.includes') < builder.indexOf('buildCodexDynamicToolCatalog('), 'the P10 allowlist must filter canonical names BEFORE aliasing');
                                                                                
assert(!/function codexOfferedToolName/.test(main), 'main.ts must not redefine codexOfferedToolName (single implementation in codexToolAlias.ts)');
assert(!/codexOfferedToolName\(/.test(main), 'main.ts must not call the encoder directly (offer goes through the shared builder)');
assert(!/fingerprintForDynamicToolNames/.test(main), 'the names-only fingerprint must be gone (pairs only)');
assert((main.match(/fingerprintForDynamicToolBindings\(/g) || []).length >= 2, 'both fingerprint sides (baseline capture + comparison) must use the PAIR fingerprint');
                                                                   
assert(/codexCatalogRolloverNeeded\(\s*payload\.providerState\?\.openai\?\.toolCatalogFingerprint,/.test(main), 'codexThreadCatalogChanged must compare via the shared rollover core against the persisted baseline');
assert(/const offeredFingerprint = fingerprintForDynamicToolBindings\(catalog\.apexNameByOfferedName\);/.test(main), 'thread/start must fingerprint the BINDINGS actually offered');
                                                                              
assert(/const offerBoundAliasMap = persistedAliasMap \?\? catalog\.apexNameByOfferedName;/.test(main), 'resume must prefer the persisted offer-time alias map');
assert(/offeredToolAliases: serializeOfferedToolAliases\(active\.apexNameByOfferedName\),/.test(main), 'emitProviderState must persist the offer-time alias map');
                                                     
assert(/return resolveCodexDynamicToolCall\(namespace, offeredTool, active\?\.apexNameByOfferedName\);/.test(main), 'knownApexToolName must delegate to the shared offer-bound resolver');
assert(!/rawTool\.replace\(\/\^apex\[\._:-\]\/i/.test(main), 'the old heuristic candidate-name resolver must be gone');
                                                                                        
assert(/isReservedCanonicalToolName\(apexName\)/.test(aliasSrc), 'the builder must exclude reserved canonical names at offer time');
assert(/group\.length > 1/.test(aliasSrc) && /excluding all of them \(fail closed\)/.test(aliasSrc), 'duplicate canonical names must exclude ALL definitions (fail closed)');
assert(/collidedOfferedNames/.test(aliasSrc) && /excluding both \(fail closed\)/.test(aliasSrc), 'alias collisions must omit BOTH colliding tools (backstop)');
assert(/\^mcp__codex__/.test(aliasSrc), 'the Codex MCP connector must be omitted from the Codex dynamic offer');
assert(/offeredName === 'mcp' \|\| offeredName\.startsWith\('mcp__'\) \|\| !CODEX_SAFE_DYNAMIC_TOOL_NAME\.test\(offeredName\)/.test(aliasSrc), 'catalog builder must exclude reserved/contract-violating offered names');
                                                                             
                                                                            
                                                                 
assert(!/CODEX_MCP_TOOL_PREFIX/.test(main.replace(/\/\/[^\n]*/g, '')), 'the alias prefix must not appear in main.ts code (comments only)');
                                                                      
                                              
assert(/provider === 'openai'\n?[\s\S]{0,200}apex_mcp_<server>__<tool>/.test(main), 'the openai host notice must document the apex_mcp_ offered form');
assert(/When offered, MCP tools appear as mcp__<server>__<tool>\./.test(main), 'non-Codex providers must keep the canonical mcp__ orientation');
                                                                           
const types = fs.readFileSync(join(root, 'src', 'types.ts'), 'utf8').replace(/\r\n/g, '\n');
assert(/offeredToolAliases\?: Record<string, string>/.test(main) && /offeredToolAliases\?: Record<string, string>/.test(types), 'offeredToolAliases must be typed in main.ts and src/types.ts');

if (!failures) {
  console.log('Codex reserved-toolname + alias-injectivity contract OK (production functions executed against adversarial fixtures)');
}
process.exit(failures ? 1 : 0);
