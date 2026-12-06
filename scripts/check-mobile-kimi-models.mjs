                                                                                
                                                                                
                                                                               
import fs from 'node:fs';
import vm from 'node:vm';

const fail = (m) => { console.error(`check-mobile-kimi-models: FAIL — ${m}`); process.exit(1); };
const read = (f) => fs.readFileSync(f, 'utf8');
const need = (s, re, m) => { if (!re.test(s)) fail(m); };

const portal = read('electron/mobilePortal.ts');
const main = read('electron/main.ts');
const pkg = JSON.parse(read('package.json'));

                                                       
need(portal, /export type PortalProviderId = 'claude' \| 'openai' \| 'xai' \| 'kimi';/,
  'PortalProviderId must include kimi');

                                                                              
need(main, /import \{ MOONSHOT_MODELS \} from '\.\.\/src\/lib\/models';/,
  'main must import MOONSHOT_MODELS');
need(main, /import \{ effortLevelsForProvider \} from '\.\.\/src\/lib\/effort';/,
  'main must import effortLevelsForProvider');
need(main, /return augmentPortalCapabilitiesWithKimi\(await portalRendererRequest\('capabilities'\)\);/,
  'getCapabilities must wrap the renderer frame with augmentPortalCapabilitiesWithKimi');
need(main, /function augmentPortalCapabilitiesWithKimi\(caps: any\): any \{/,
  'augmentPortalCapabilitiesWithKimi must exist');
need(main, /provider: 'kimi', contextWindow:/,
  'augment must tag injected models provider:kimi');
need(main, /caps\.efforts\.kimi = effortLevelsForProvider\('moonshot'\)/,
  'augment must attach a kimi effort ladder from the moonshot provider');

                                                                                
                                                                                  
const m = main.match(/function augmentPortalCapabilitiesWithKimi\(caps: any\): any \{[\s\S]*?\n\}/);
if (!m) fail('could not extract augmentPortalCapabilitiesWithKimi');
const fnSrc = m[0]
  .replace('function augmentPortalCapabilitiesWithKimi(caps: any): any', 'function augmentPortalCapabilitiesWithKimi(caps)')
  .replace(/: any\b/g, '');                                               
const ctx = {
  MOONSHOT_MODELS: [
    { id: 'kimi-k3', name: 'Kimi K3', contextWindow: 1000000 },
    { id: 'kimi-k2.7-code', name: 'Kimi K2.7 Code', contextWindow: 256000 },
  ],
  effortLevelsForProvider: (p) => (p === 'moonshot' ? [{ id: 'high', name: 'High', short: 'Hi' }] : []),
};
const augment = vm.runInNewContext(`(${fnSrc})`, ctx);
const frame = {
  defaultModel: 'claude-fable-5',
  models: [{ id: 'claude-fable-5', label: 'Fable 5', provider: 'claude', contextWindow: 1000000 }],
  efforts: { claude: [{ id: 'high', name: 'High', short: 'Hi' }] },
};
const out = augment(frame);
const kimi = out.models.filter((x) => x.provider === 'kimi');
if (kimi.length !== 2) fail(`expected 2 kimi models in frame, got ${kimi.length}`);
if (!kimi.find((x) => x.id === 'kimi-k3')) fail('kimi-k3 must be present in the frame');
if (!Array.isArray(out.efforts.kimi) || !out.efforts.kimi.length) fail('efforts.kimi ladder must be attached');
                                                                   
const again = augment(out);
if (again.models.filter((x) => x.provider === 'kimi').length !== 2) fail('augment must not duplicate kimi models');
                                                                   
if (augment(null) !== null) fail('augment must return null unchanged');

if (pkg.scripts?.['check:mobile-kimi-models'] !== 'node scripts/check-mobile-kimi-models.mjs') {
  fail('package.json must register check:mobile-kimi-models');
}
console.log('check-mobile-kimi-models: OK — Kimi model group + effort ladder augmented into the phone capabilities frame (idempotent)');
