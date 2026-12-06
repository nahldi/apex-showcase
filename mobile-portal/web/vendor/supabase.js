/* Vendored, version-PINNED Supabase JS client (@supabase/supabase-js@2.110.0).
 *
 * Why this exists: the app used to `import { createClient } from
 * 'https://esm.sh/@supabase/supabase-js@2'` — a FLOATING cross-origin CDN import.
 * The service worker can't precache cross-origin, so an offline cold-boot (or an
 * esm.sh outage / a silent breaking bump of the "@2" major) would leave the phone
 * on a blank screen. Vendoring the exact pinned build as a same-origin module lets
 * sw.js version it with the app shell, so login boots offline and can never drift.
 *
 * Regenerate: fetch esm.sh/@supabase/supabase-js@<ver>?bundle, then vendor its
 * bundle + node polyfills under ./ and rewrite absolute specifiers to relative.
 */
export * from './@supabase/supabase-js@2.110.0/es2020/supabase-js.bundle.mjs';
