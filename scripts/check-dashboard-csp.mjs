#!/usr/bin/env node
import fs from 'node:fs';

const FILE = new URL('../src/components/dashboard/DashboardView.tsx', import.meta.url);
const source = fs.readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n');

function violations(text) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const cspStart = text.indexOf('const DASHBOARD_FRAME_CSP');
  const cspEnd = cspStart < 0 ? -1 : text.indexOf("].join('; ')", cspStart);
  const csp = cspStart >= 0 && cspEnd > cspStart ? text.slice(cspStart, cspEnd) : '';
  need(/default-src 'none'/.test(csp), 'dashboard document must default-deny every resource');
  need(/connect-src 'none'/.test(csp), 'dashboard document must deny fetch, WebSocket, and loopback connections');
  need(/img-src data: blob:/.test(csp) && !/img-src[^\n]*https:/.test(csp), 'dashboard images must be offline data/blob only');
  need(/form-action 'none'/.test(text) && /base-uri 'none'/.test(text), 'dashboard forms and base URL mutation must be denied');
  need(/DASHBOARD_CSP_META/.test(text) && /http-equiv="Content-Security-Policy"/.test(text), 'the restrictive policy must be injected into srcdoc');
  need(/srcDoc=\{withDashboardCsp\(dashboard\.html\)\}/.test(text), 'the rendered iframe must use the hardened document');
  need(!/srcDoc=\{dashboard\.html\}/.test(text), 'raw dashboard HTML must never reach srcdoc');
  const sandbox = text.match(/<iframe[\s\S]*?\/>/)?.[0] || '';
  need(/sandbox="allow-scripts"/.test(sandbox), 'dashboard iframe must retain script-only sandboxing');
  need(!/allow-same-origin/.test(sandbox), 'dashboard iframe must keep its opaque origin');
  return failures;
}

const failures = violations(source);
const mutants = [
  ['network reopened', "connect-src 'none'", 'connect-src https: http://127.0.0.1:*'],
  ['raw srcdoc restored', 'srcDoc={withDashboardCsp(dashboard.html)}', 'srcDoc={dashboard.html}'],
  ['same-origin restored', '            sandbox="allow-scripts"', '            sandbox="allow-scripts allow-same-origin"'],
];
for (const [label, from, to] of mutants) {
  if (!source.includes(from)) failures.push(`mutation setup failed: ${label}`);
  else if (violations(source.replace(from, to)).length === 0) failures.push(`mutation survived: ${label}`);
}

if (failures.length) {
  console.error('dashboard CSP guard FAILED');
  for (const failure of failures) console.error(' -', failure);
  process.exit(1);
}
console.log(`dashboard CSP guard passed (offline srcdoc + opaque sandbox; ${mutants.length}/${mutants.length} mutations killed)`);
