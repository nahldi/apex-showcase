import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const css = read('mobile-portal/web/styles.css');
const html = read('mobile-portal/web/index.html');
const app = read('mobile-portal/web/app.js');
const sw = read('mobile-portal/web/sw.js');
const cachebust = JSON.parse(read('mobile-portal/web/.cachebust.json'));

const failures = [];
const pin = (ok, message) => { if (!ok) failures.push(message); };

pin(css.includes('P3 LIQUID GLASS STATUS: BEGIN'), 'missing source-order-last liquid-glass status layer');
pin(css.includes('--f-sans: -apple-system, BlinkMacSystemFont, \'SF Pro Display\''), 'mobile shell must use the native iOS system type stack');
pin(!html.includes('fonts.googleapis.com') && !html.includes('fonts.gstatic.com'), 'mobile shell must not block first paint on Google Fonts');
pin(!html.includes('family=Inter'), 'mobile shell must not import Inter');
pin(css.includes("[data-theme='aether'] body::before {") && css.includes('animation: none;'), 'Aether atmosphere must stay static');
pin(css.includes(".liquid-glass-status[data-motion-phase='thinking']") && css.includes('--liquid-glass-speed'), 'thinking status must vary the shared liquid object by speed');
pin(css.includes('.liquid-glass-status::before') && css.includes('liquid-glass-refraction') && css.includes('mix-blend-mode: screen'), 'status object must use one bounded caustic refraction motion');
pin(!css.includes('.liquid-glass-status::after'), 'status object must not draw a nested second optic');
pin(css.includes('.register {') && css.includes('overflow: hidden;') && css.includes('.register .row'), 'session rows must use a grouped iOS register');
pin(css.includes('min-height: 44px') || css.includes('min-height:44px'), 'interactive controls need a 44px touch target');
pin(css.includes('@media (prefers-reduced-motion: reduce)') && css.includes('animation-play-state: paused !important'), 'liquid status needs reduced-motion and offscreen stops');
pin(app.includes("type: 'button'") && app.includes("'aria-expanded': String(open)"), 'thinking disclosure must expose button and aria-expanded semantics');
pin(app.includes('setInterval(tick, 250)') && app.includes("if (n.textContent !== next) n.textContent = next"), 'thinking ticker must avoid 10Hz redundant DOM writes');
const stylesRev = `pwa${cachebust.stylesN}`;
const stylesUrl = `/styles.css?b=${stylesRev}&h=${cachebust.stylesHash}`;
pin(html.includes(stylesUrl), `HTML must advertise content-addressed ${stylesRev} styles`);
pin(sw.includes(stylesUrl), `service worker must precache content-addressed ${stylesRev} styles`);

                                                                                
                                                                           
const deployRootEnv = String(process.env.APEX_PORTAL_DEPLOY_ROOT || '').trim();
const deploySwPath = deployRootEnv ? path.resolve(deployRootEnv, 'sw.js') : '';
const deploySw = deploySwPath && fs.existsSync(deploySwPath) ? fs.readFileSync(deploySwPath, 'utf8') : '';
const sourceCacheVersion = Number(sw.match(/const CACHE = 'apex-portal-v(\d+)'/)?.[1] || 0);
const deployCacheVersion = Number(deploySw.match(/const CACHE = 'apex-portal-v(\d+)'/)?.[1] || 0);
const CURRENT_CACHE_FLOOR = 181;
if (deployRootEnv) {
  pin(deployCacheVersion > 0, 'deployed mobile service-worker cache version must be readable');
  pin(sourceCacheVersion === deployCacheVersion,
    `source/deploy service-worker cache versions must match (source v${sourceCacheVersion}, deploy v${deployCacheVersion})`);
}
pin(sourceCacheVersion >= CURRENT_CACHE_FLOOR,
  `service-worker cache version must stay monotonic at v${CURRENT_CACHE_FLOOR} or newer`);

if (failures.length) {
  console.error('check:mobile-ios-craft FAILED');
  for (const f of failures) console.error(' - ' + f);
  process.exit(1);
}
console.log('check:mobile-ios-craft OK — native type, liquid status, grouped registers, efficient thinking ticker, reduced motion, cache pins');
