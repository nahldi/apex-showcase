                                                                           
                              
                                                                          
                                                                
                                                                             
                                                                            
                                                             
                                                                                
                                                                         
                                                      
                                                                             
                                                                              
                                                        
                                                                            
                                                                  
import fs from 'node:fs';

const fail = (m) => { throw new Error(m); };
const read = (p) => fs.readFileSync(p, 'utf-8');
const need = (src, re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

const idx = read('src/themes/aetherPool/index.ts');
const tokens = read('src/themes/aetherPool/tokens.css');
const field = read('src/themes/aetherPool/LiquidField.tsx');
const current = read('src/themes/aetherPool/TheCurrent.tsx');
const lens = read('src/themes/aetherPool/LiquidLens.tsx');
const shell = read('src/themes/aetherPool/PoolShell.tsx');
const bus = read('src/themes/aetherPool/activityBus.ts');
const emitter = read('src/themes/aetherPool/useAgentActivityEmitter.ts');
const app = read('src/App.tsx');
const modal = read('src/components/ThemeModal.tsx');
const store = read('src/stores/sessions.ts');

                                                                        
need(idx, /export const AETHER_POOL_ID = 'liquid' as const;/, 'AETHER_POOL_ID missing/renamed');
need(idx, /export const AETHER_POOL_CARD = \{/, 'AETHER_POOL_CARD missing');
need(idx, /export function isAetherPoolActive\(/, 'isAetherPoolActive gate missing');
need(store, /'graphite' \| 'warm' \| 'carbon' \| 'liquid'/, "ThemeVariant no longer includes 'liquid'");
need(store, /cl\.toggle\('theme-liquid', !isLight && variant === 'liquid'\)/, 'html.theme-liquid not applied (dark-only contract)');

                                                             
need(modal, /import \{ AETHER_POOL_CARD \} from '\.\.\/themes\/aetherPool'/, 'ThemeModal no longer imports AETHER_POOL_CARD');
need(modal, /AETHER_POOL_CARD,/, 'AETHER_POOL_CARD not spread into THEME_CARDS');

                                                              
need(app, /import \{ isAetherPoolActive \} from '\.\/themes\/aetherPool'/, 'App.tsx missing isAetherPoolActive import');
need(app, /import '\.\/themes\/aetherPool\/tokens\.css'/, 'App.tsx missing tokens.css import');
need(app, /lazy\(\(\) => import\('\.\/themes\/aetherPool\/PoolShell'\)\)/, 'PoolShell must stay lazy-loaded');
need(app, /isAetherPoolActive\(themeVariant, theme\)/, 'PoolShell not gated on isAetherPoolActive');

                                                                      
need(field, /getContext\('webgl2?'/, 'LiquidField no longer requests WebGL');
need(field, /pool-field-static/, 'LiquidField lost its CSS static fallback');
need(tokens, /\.pool-field-static \{/, 'tokens.css missing .pool-field-static fallback rule');
need(field, /const calm = energyRef\.current < 0\.02/, 'LiquidField idle throttle (calm) removed');
need(field, /calm \? 50 : 0/, 'LiquidField calm frame interval removed');
need(field, /document\.hidden/, 'LiquidField must skip drawing when document is hidden');
need(current, /const calmSkip =/, 'TheCurrent idle throttle (calmSkip) removed');
need(current, /document\.hidden/, 'TheCurrent must skip drawing when document is hidden');

                                                                   
need(bus, /export function emitAgentActivity\(/, 'activityBus.emitAgentActivity missing');
need(bus, /'attending' \| 'thinking' \| 'tool' \| 'stream' \| 'error'/, 'CurrentPhase vocabulary changed');
need(emitter, /export function useAgentActivityEmitter\(\)/, 'useAgentActivityEmitter missing');
need(shell, /useAgentActivityEmitter\(\)/, 'PoolShell no longer bridges agent state to the bus');
need(shell, /data-active=\{activity\.active \? 'true' : 'false'\}/, 'PoolShell root missing data-active (ambient vignette hook)');
need(shell, /data-phase=\{activity\.active \? activity\.phase : 'idle'\}/, 'PoolShell root missing data-phase');
need(lens, /data-targeted=\{targeted \? 'true' : 'false'\}/, 'LiquidLens missing data-targeted');
need(lens, /data-phase=\{targeted \? phase : undefined\}/, 'LiquidLens missing data-phase');
                                                                          
need(tokens, /\[data-phase='thinking'\] \.pool-lens-halo \{ animation-duration/, 'thinking halo tempo missing');
need(tokens, /\[data-phase='tool'\] \.pool-lens-halo \{ animation-duration/, 'tool halo tempo missing');
need(tokens, /\[data-phase='stream'\] \.pool-lens-halo \{/, 'stream halo state missing');
need(tokens, /\.pool-root\[data-active='true'\]::after/, 'root presence vignette missing');
need(tokens, /\.pool-root\[data-phase='error'\]::after/, 'error vignette re-tint missing');

                                                              
need(tokens, /@media \(prefers-reduced-motion: reduce\)/, 'reduced-motion block missing');
need(tokens, /\.pool-root::after,/, 'reduced-motion must also freeze the root vignette pseudo');
need(tokens, /@media \(forced-colors: active\)/, 'forced-colors block missing');
need(tokens, /html\.theme-liquid \{/, 'variant color overrides must stay scoped to html.theme-liquid');

console.log('check-aether-pool OK — registered, selectable, lazy-gated, WebGL+fallback, idle-cheap, phase-legible presence.');
