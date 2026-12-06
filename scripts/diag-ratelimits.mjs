                                                                             
                                                                        
                                                                         
                                                           
import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

app.setName('Apex');

function loadTokens() {
  const file = path.join(app.getPath('userData'), 'tokens.bin');
  if (!fs.existsSync(file)) return null;
  const buf = fs.readFileSync(file);
  let json;
  try { json = safeStorage.decryptString(buf); } catch { json = buf.toString('utf-8'); }
  try { return JSON.parse(json); } catch { return null; }
}

app.whenReady().then(async () => {
  try {
    const t = loadTokens();
    if (!t?.access_token) { console.log('no token'); app.exit(1); return; }
    console.log('token expires in min:', Math.round(((t.expires_at || 0) - Date.now()) / 60000));
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${t.access_token}`,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'claude-code-20250219,oauth-2025-04-20',
        'x-app': 'cli',
        'User-Agent': 'claude-cli/2.1.160 (external, cli)',
        'anthropic-dangerous-direct-browser-access': 'true',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5',
        max_tokens: 1,
        messages: [{ role: 'user', content: 'ping' }],
        system: [{ type: 'text', text: "You are Claude Code, Anthropic's official CLI for Claude." }],
      }),
    });
    console.log('status:', r.status);
    for (const [k, v] of r.headers.entries()) {
      if (k.startsWith('anthropic-') || k === 'retry-after' || k === 'request-id') console.log(`${k}: ${v}`);
    }
    try { await r.text(); } catch {}
  } catch (e) {
    console.log('error:', e?.message || e);
  }
  app.exit(0);
});
