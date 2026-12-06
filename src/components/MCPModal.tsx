                                                                              
                                                                               
                                                                               
                                                                                
import { useCallback, useEffect, useState } from 'react';
import {
  Cable,
  Plus,
  Trash2,
  Pencil,
  Download,
  AlertCircle,
  Check,
  Activity,
  Loader2,
  X,
  Eye,
  EyeOff,
} from 'lucide-react';
import { Modal, Button, Input, Switch } from './ui';
import type { ConnectorRuntimeStatus, MCPServer } from '../types';

import { usePrompt } from '../lib/useNativePrompt';

interface Props {
  open: boolean;
  onClose: () => void;
}

type RuntimeStatus = ConnectorRuntimeStatus;

                                                                             
function MicroLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>
  );
}

const textareaCls =
  'w-full px-2.5 py-2 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-xs font-mono text-text-primary resize-none leading-relaxed transition-colors';
const cardActionCls =
  'h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-40 disabled:pointer-events-none';

                                                                                  
                                                                                 
                                                                                  
                                                                                  

                                                             
function stripFences(s: string): string {
  let t = (s || '').trim();
  if (t.startsWith('```')) {
    t = t.replace(/^```[a-zA-Z0-9_-]*\r?\n?/, '').replace(/\r?\n?```$/, '');
  }
  return t.trim();
}

                                                                    
function tokenizeShell(input: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inTok = false;
  let quote: string | null = null;
  for (const ch of input) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      inTok = true;
    } else if (/\s/.test(ch)) {
      if (inTok) {
        out.push(cur);
        cur = '';
        inTok = false;
      }
    } else {
      cur += ch;
      inTok = true;
    }
  }
  if (inTok) out.push(cur);
  return out;
}

interface ParsedServer {
  name?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
                                                                                    
                                             
  url?: string;
  transport?: 'http';
}

   
                                                                           
                                               
   
function parseQuickAdd(rawInput: string): { server?: ParsedServer; error?: string } {
  const raw = stripFences(rawInput);
  if (!raw) return { error: 'Paste a command, an https URL, or a JSON block first.' };

                                                                                     
  if (raw.startsWith('{') || raw.startsWith('[')) {
    try {
      const obj = JSON.parse(raw);
      const mcp = obj && typeof obj === 'object' ? obj.mcpServers : null;
      if (mcp && typeof mcp === 'object') {
        const key = Object.keys(mcp)[0];
        if (!key) return { error: 'That JSON has an empty "mcpServers" block.' };
        const s = mcp[key] || {};
                                                                                   
        if (typeof s.url === 'string' && s.url.trim())
          return { server: { name: key, url: s.url.trim(), transport: 'http' } };
        if (typeof s.command !== 'string' || !s.command.trim())
          return { error: `The server "${key}" has no "command" or "url".` };
        return { server: { name: key, command: s.command, args: toStrArr(s.args), env: toEnv(s.env) } };
      }
      if (obj && typeof obj === 'object' && typeof obj.url === 'string' && obj.url.trim()) {
        return { server: { name: typeof obj.name === 'string' ? obj.name : undefined, url: obj.url.trim(), transport: 'http' } };
      }
      if (obj && typeof obj === 'object' && typeof obj.command === 'string' && obj.command.trim()) {
        return {
          server: {
            name: typeof obj.name === 'string' ? obj.name : undefined,
            command: obj.command,
            args: toStrArr(obj.args),
            env: toEnv(obj.env),
          },
        };
      }
      return { error: 'Could not find a server in that JSON. Expected {"command":...}, {"url":...}, or {"mcpServers":{...}}.' };
    } catch {
      return { error: 'That looks like JSON but would not parse. Check for a missing comma or quote.' };
    }
  }

                                                                                     
                                                                                       
  if (/^https?:\/\/\S+$/i.test(raw)) {
    let name = 'remote';
    try {
      name = new URL(raw).host.replace(/^www\./, '').split('.')[0] || 'remote';
    } catch {
                                  
    }
    return { server: { name, url: raw, transport: 'http' } };
  }

                                                                       
  const toks = tokenizeShell(raw);
  if (toks.length === 0) return { error: 'Could not parse that. Try a command, an https URL, or a JSON block.' };
  const [command, ...args] = toks;
  return { server: { command, args } };
}

function toStrArr(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => String(x)) : [];
}
function toEnv(v: unknown): Record<string, string> {
  if (!v || typeof v !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = String(val);
  return out;
}

                                                                                  
                                                                              
                                                                              
                                                                            
interface Preset {
  label: string;
  entry: MCPServer;
  note?: string;
}
const PRESETS: Preset[] = [
  {
    label: 'Robinhood trading',
    entry: {
      name: 'robinhood-trading',
      command: '',
      url: 'https://agent.robinhood.com/mcp/trading',
      transport: 'http',
      autostart: false,
    },
    note: "Robinhood Agentic Trading (official) - native remote connector. Start it, sign in through the browser, done. Access is gated to Robinhood's rollout.",
  },
  {
    label: 'Claude Design',
    entry: {
      name: 'claude-design',
      command: '',
      url: 'https://api.anthropic.com/v1/design/mcp',
      transport: 'http',
      autostart: false,
    },
    note: 'Claude Design (official, Anthropic Labs) - the real Claude design system. Native remote connector: start it, sign in with your Claude account in the browser, then agents can sync your design system + create/edit/export designs.',
  },
  {
    label: 'GitHub',
    entry: {
      name: 'github',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github'],
      env: { GITHUB_PERSONAL_ACCESS_TOKEN: '' },
    },
  },
  {
    label: 'Filesystem',
    entry: { name: 'filesystem', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '<DIR>'] },
  },
  {
    label: 'Memory',
    entry: { name: 'memory', command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'] },
  },
];

export function MCPModal({ open, onClose }: Props) {
  const [servers, setServers] = useState<MCPServer[]>([]);
  const [statuses, setStatuses] = useState<RuntimeStatus[]>([]);
  const [loaded, setLoaded] = useState(false);

                                                                              
  const [editing, setEditing] = useState<MCPServer | null>(null);
                                                                               
                                                                              
                                                                                 
  const [editingOrig, setEditingOrig] = useState<string | null>(null);
                                                                              
                                                                              
                                                                             
                                                                   
  const [argsText, setArgsText] = useState('');
  const [envText, setEnvText] = useState('');
                                                                               
                                                                             
  const [revealEnv, setRevealEnv] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
                                                                                  
  const [quickText, setQuickText] = useState('');
  const [quickErr, setQuickErr] = useState<string | null>(null);

                                                                               
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importCodeBusy, setImportCodeBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState<{ name: string; action: 'start' | 'stop' | 'remove' } | null>(null);
  const [cardMsg, setCardMsg] = useState<Record<string, { ok: boolean; text: string }>>({});

  const ask = usePrompt();

  const refreshStatuses = useCallback(async () => {
    try {
      const s = await window.api.mcp.status();
      setStatuses(s);
    } catch {
                                      
    }
  }, []);

                                                                               
  useEffect(() => {
    if (!open) return;
    setLoaded(false);
    setBanner(null);
    setCardMsg({});
    setRowBusy(null);
    setEditing(null);
    setEditingOrig(null);
    setFormErr(null);
    window.api.mcp
      .listConfig()
      .then((c) => setServers(c.servers || []))
      .catch(() => setBanner({ ok: false, text: 'Could not load the MCP server config.' }))
      .finally(() => setLoaded(true));
    refreshStatuses();
                                                                                                 
    const off = window.api.mcp.onStatusChanged(() => {
      void refreshStatuses();
    });
    const t = setInterval(refreshStatuses, 3000);                 
    return () => {
      clearInterval(t);
      off();
    };
  }, [open, refreshStatuses]);

  function clearCardMsg(name: string) {
    setCardMsg((prev) => {
      const next = { ...prev };
      delete next[name];
      return next;
    });
  }

  async function start(name: string) {
    setRowBusy({ name, action: 'start' });
    clearCardMsg(name);
    try {
      const r = await window.api.mcp.start(name);
      if (!r.ok) setCardMsg((prev) => ({ ...prev, [name]: { ok: false, text: r.error || 'Failed to start.' } }));
      await refreshStatuses();
    } catch (e) {
      setCardMsg((prev) => ({ ...prev, [name]: { ok: false, text: e instanceof Error ? e.message : String(e) } }));
    } finally {
      setRowBusy(null);
    }
  }

  async function stop(name: string) {
    setRowBusy({ name, action: 'stop' });
    clearCardMsg(name);
    try {
      await window.api.mcp.stop(name);
      await refreshStatuses();
    } catch (e) {
      setCardMsg((prev) => ({ ...prev, [name]: { ok: false, text: e instanceof Error ? e.message : String(e) } }));
    } finally {
      setRowBusy(null);
    }
  }

                                                                            
                                                                               
                                                                
  async function persist(next: MCPServer[]) {
    const prev = servers;
    setServers(next);
    try {
      await window.api.mcp.saveConfig({ servers: next });
    } catch (e) {
      setServers(prev);
      throw e;
    }
  }

  async function importDesktop() {
    setImportBusy(true);
    setBanner(null);
    try {
      const r = await window.api.mcp.importDesktop();
      if (r.ok) {
        setBanner({ ok: true, text: `Imported ${r.count ?? 0} servers from the Claude desktop config.` });
        const c = await window.api.mcp.listConfig();
        setServers(c.servers || []);
      } else {
        setBanner({ ok: false, text: r.error || 'Import failed.' });
      }
    } catch (e) {
      setBanner({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setImportBusy(false);
    }
  }

  async function importClaudeCode() {
    setImportCodeBusy(true);
    setBanner(null);
    try {
      const r = await window.api.mcp.importFromClaudeCode();
      if (r.error) {
        setBanner({ ok: false, text: r.error });
      } else {
        const added = r.added?.length ?? 0;
        const existing = r.existing?.length ?? 0;
        setBanner({ ok: true, text: `Added ${added} servers (${existing} already configured).` });
        const c = await window.api.mcp.listConfig();
        setServers(c.servers || []);
      }
    } catch (e) {
      setBanner({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setImportCodeBusy(false);
    }
  }

  function startNew() {
    setEditing({ name: '', command: '', args: [], env: {} });
    setEditingOrig(null);
    setRevealEnv(true);
    setArgsText('');
    setEnvText('');
    setFormErr(null);
    setQuickText('');
    setQuickErr(null);
  }

                                                                                           
  function applyToForm(s: ParsedServer & { autostart?: boolean }) {
    const isRemote = !!(s.url && s.url.trim());
    const env = isRemote ? {} : (s.env || {});
    const args = isRemote ? [] : (s.args || []);
    setEditing((prev) => ({
      name: s.name ?? prev?.name ?? '',
      command: isRemote ? '' : (s.command || prev?.command || ''),
      args,
      env,
      autostart: s.autostart ?? prev?.autostart,
      url: isRemote ? s.url : undefined,
      transport: isRemote ? 'http' : undefined,
    }));
    setArgsText(args.join('\n'));
    setEnvText(
      Object.entries(env)
        .map(([k, v]) => `${k}=${v}`)
        .join('\n'),
    );
    setFormErr(null);
  }

                                                                                 
  function runQuickAdd() {
    const { server, error } = parseQuickAdd(quickText);
    if (error || !server) {
      setQuickErr(error || 'Could not parse that.');
      return;
    }
    setQuickErr(null);
    applyToForm(server);
    setQuickText('');
  }

                                                   
  function applyPreset(p: Preset) {
    if (!editing || editingOrig !== null) startNew();
    setQuickText('');
    setQuickErr(null);
    applyToForm({
      name: p.entry.name,
      command: p.entry.command,
      args: p.entry.args || [],
      env: p.entry.env,
      autostart: p.entry.autostart,
      url: p.entry.url,
      transport: p.entry.transport === 'http' ? 'http' : undefined,
    });
  }

  function beginEdit(s: MCPServer) {
    setEditing({ ...s });
    setEditingOrig(s.name);
    setRevealEnv(false);
    setArgsText((s.args || []).join('\n'));
    setEnvText(
      Object.entries(s.env || {})
        .map(([k, v]) => `${k}=${v}`)
        .join('\n'),
    );
    setFormErr(null);
  }

  function cancelForm() {
    setEditing(null);
    setEditingOrig(null);
    setFormErr(null);
  }

  async function save() {
    if (!editing) return;
    const name = editing.name.trim();
    const url = (editing.url || '').trim();
    const command = editing.command.trim();
    if (!name) return;
    if (!url && !command) return;                                                         
    if (servers.some((x) => x.name === name && x.name !== editingOrig)) {
      setFormErr(`A server named "${name}" already exists. Pick a different name.`);
      return;
    }
    if (url) {
      try {
        const u = new URL(url);
        const host = u.hostname.toLowerCase();
        const local = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local');
        if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) {
          setFormErr('The server URL must be https:// (http is allowed only for localhost).');
          return;
        }
      } catch { setFormErr('That server URL is not valid. Paste the full https:// MCP link.'); return; }
    }
                                                                                   
                                                   
    let entry: MCPServer;
    if (url) {
      entry = { name, command: '', url, transport: 'http' };
    } else {
      const args = argsText.split('\n').filter((s) => s.length > 0);
      const env: Record<string, string> = {};
      for (const line of envText.split('\n')) {
        const i = line.indexOf('=');
        if (i > 0) env[line.slice(0, i).trim()] = line.slice(i + 1);
      }
      entry = { name, command, args, env };
    }
                                                                                          
    if (editing.autostart === false) entry.autostart = false;
    setSaving(true);
    setFormErr(null);
    try {
      const next =
        editingOrig !== null ? servers.map((x) => (x.name === editingOrig ? entry : x)) : [...servers, entry];
      await persist(next);
                                                                              
      if (editingOrig !== null && statuses.find((x) => x.name === editingOrig)?.running) {
        setCardMsg((prev) => ({
          ...prev,
          [name]: { ok: true, text: 'Saved. Restart the server to apply the new config.' },
        }));
      }
      setEditing(null);
      setEditingOrig(null);
    } catch (e) {
      setFormErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function remove(name: string) {
    const running = !!statuses.find((x) => x.name === name)?.running;
    const ok = await ask.confirm(
      running
        ? `Remove server "${name}"? It will be stopped and its config deleted.`
        : `Remove server "${name}"? Its config will be deleted.`,
      { okLabel: 'Remove', danger: true },
    );
    if (!ok) return;
    setRowBusy({ name, action: 'remove' });
    try {
                                                                            
      if (running) await window.api.mcp.stop(name);
      await persist(servers.filter((s) => s.name !== name));
      clearCardMsg(name);
      await refreshStatuses();
    } catch (e) {
      setCardMsg((prev) => ({ ...prev, [name]: { ok: false, text: `Remove failed: ${e instanceof Error ? e.message : String(e)}` } }));
    } finally {
      setRowBusy(null);
    }
  }

  const runningCount = servers.filter((s) => statuses.find((x) => x.name === s.name)?.running).length;
  const editingRemote = !!editing?.url?.trim();
  const saveDisabled = saving || !editing?.name.trim() || (!editingRemote && !editing?.command.trim());

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="MCP servers"
      icon={<Cable size={15} className="text-accent" />}
      size="lg"
      disableBackdropClose={!!editing}
      footer={
        editing ? (
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={cancelForm}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={save}
              disabled={saveDisabled}
              loading={saving}
            >
              {editingOrig !== null ? 'Save changes' : 'Add server'}
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={importDesktop}
              disabled={importBusy || importCodeBusy}
              loading={importBusy}
              leftIcon={<Download size={12} />}
            >
              Import from Claude desktop
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={importClaudeCode}
              disabled={importCodeBusy || importBusy}
              loading={importCodeBusy}
              title="Import MCP servers from your Claude Code config (~/.claude.json)"
              leftIcon={<Download size={12} />}
            >
              Import from Claude Code
            </Button>
            <Button variant="primary" size="sm" onClick={startNew} leftIcon={<Plus size={12} />}>
              New server
            </Button>
          </div>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {banner && (
          <div
            className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11px] break-words animate-fade-in ${
              banner.ok ? 'border-success/30 bg-success/5 text-success' : 'border-danger/40 bg-danger/10 text-danger'
            }`}
          >
            {banner.ok ? (
              <Check size={12} className="mt-0.5 shrink-0" />
            ) : (
              <AlertCircle size={12} className="mt-0.5 shrink-0" />
            )}
            <span className="flex-1 min-w-0">{banner.text}</span>
            <button
              onClick={() => setBanner(null)}
              className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
              aria-label="Dismiss message"
            >
              <X size={11} />
            </button>
          </div>
        )}

        {!loaded ? (
          <div className="flex items-center justify-center gap-2 py-10 text-text-tertiary text-xs">
            <Loader2 size={14} className="animate-spin" /> Loading servers…
          </div>
        ) : editing ? (
                                         
          <div className="rounded-2xl border border-border-subtle bg-bg-panel shadow-e1 p-4 flex flex-col gap-4 animate-fade-in">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="h-8 w-8 rounded-lg bg-accent/15 border border-accent/30 text-accent flex items-center justify-center shrink-0">
                {editingOrig !== null ? <Pencil size={14} /> : <Plus size={15} />}
              </span>
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-text-primary leading-tight">
                  {editingOrig !== null ? 'Edit server' : 'Add a server'}
                </div>
                <div className="text-[11px] text-text-tertiary truncate">
                  {editingOrig !== null ? (
                    <span className="font-mono">{editingOrig}</span>
                  ) : (
                    'A local command (stdio) - or paste a remote URL to connect a hosted MCP over OAuth.'
                  )}
                </div>
              </div>
            </div>

            {editingOrig === null && (
              <div className="rounded-xl border border-accent/25 bg-accent/5 p-3 flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <MicroLabel>Quick add - paste a command, an https URL, or a JSON block</MicroLabel>
                </div>
                <textarea
                  value={quickText}
                  onChange={(e) => setQuickText(e.target.value)}
                  rows={2}
                  placeholder={'npx -y @modelcontextprotocol/server-filesystem /path   ·   https://your-mcp.example.com/mcp   ·   {"mcpServers":{ ... }}'}
                  className={textareaCls}
                />
                <div className="flex items-center gap-2 flex-wrap">
                  <Button variant="secondary" size="sm" onClick={runQuickAdd} disabled={!quickText.trim()}>
                    Parse
                  </Button>
                  <span className="text-[10.5px] text-text-tertiary leading-snug">
                    A remote <code className="bg-bg-input px-1 rounded font-mono">https://</code> URL connects{' '}
                    <span className="text-text-secondary">natively over OAuth</span> - Apex opens a browser login when you Start it.
                  </span>
                </div>
                {quickErr && (
                  <div className="rounded-md border border-danger/40 bg-danger/10 text-danger text-[11px] px-2.5 py-1.5 break-words flex items-start gap-2 animate-fade-in">
                    <AlertCircle size={12} className="mt-0.5 shrink-0" />
                    {quickErr}
                  </div>
                )}

                <div className="flex flex-col gap-1.5 pt-0.5">
                  <MicroLabel>One-click presets</MicroLabel>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {PRESETS.map((p) => (
                      <button
                        key={p.entry.name}
                        onClick={() => applyPreset(p)}
                        className="h-6 px-2.5 rounded-full border border-border-subtle bg-bg-panel text-[11px] text-text-secondary hover:text-text-primary hover:border-accent/50 hover:bg-accent/10 transition-colors flex items-center gap-1"
                        title={`Prefill the form with ${p.label}`}
                      >
                        <Plus size={10} />
                        {p.label}
                      </button>
                    ))}
                  </div>
                  {PRESETS.filter((p) => p.note).map((p) => (
                    <p key={`${p.entry.name}-note`} className="text-[10.5px] text-text-muted leading-snug">
                      {p.note}
                    </p>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <Input
                  label={<MicroLabel>Name</MicroLabel>}
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="filesystem"
                  className="font-mono"
                />
              </div>
              <div className="col-span-2">
                <Input
                  label={<MicroLabel>Server URL (remote - leave blank for a local command)</MicroLabel>}
                  value={editing.url || ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    setEditing({ ...editing, url: v, transport: v.trim() ? 'http' : undefined, ...(v.trim() ? { command: '' } : {}) });
                  }}
                  placeholder="https://agent.robinhood.com/mcp/trading"
                  className="font-mono"
                />
              </div>
              {editingRemote ? (
                <div className="col-span-2 rounded-lg border border-accent/25 bg-accent/5 px-3 py-2 text-[11px] text-text-secondary flex items-start gap-2">
                  <Cable size={13} className="mt-0.5 shrink-0 text-accent" />
                  <span>
                    Remote connector. Apex connects over HTTP and opens a{' '}
                    <strong className="text-text-primary">browser OAuth login</strong> when you Start it - no command needed.
                  </span>
                </div>
              ) : (
                <>
                  <div className="col-span-2">
                    <Input
                      label={<MicroLabel>Command</MicroLabel>}
                      value={editing.command}
                      onChange={(e) => setEditing({ ...editing, command: e.target.value })}
                      placeholder="node"
                      className="font-mono"
                    />
                  </div>
                  <label className="col-span-2 flex flex-col gap-1.5">
                    <MicroLabel>Arguments (one per line)</MicroLabel>
                    <textarea
                      value={argsText}
                      onChange={(e) => setArgsText(e.target.value)}
                      rows={3}
                      placeholder={'./server.js\n--verbose'}
                      className={textareaCls}
                    />
                  </label>
                  <label className="col-span-2 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <MicroLabel>Environment (KEY=value, one per line)</MicroLabel>
                      {editingOrig !== null && envText.trim() && (
                        <button
                          type="button"
                          onClick={() => setRevealEnv((v) => !v)}
                          className="text-[10px] text-text-tertiary hover:text-text-primary flex items-center gap-1 transition-colors"
                          title={revealEnv ? 'Hide secret values' : 'Reveal secret values'}
                        >
                          {revealEnv ? <EyeOff size={11} /> : <Eye size={11} />}
                          {revealEnv ? 'Hide' : 'Reveal'}
                        </button>
                      )}
                    </div>
                    <textarea
                      value={envText}
                      onChange={(e) => setEnvText(e.target.value)}
                      rows={3}
                      placeholder="API_KEY=sk-..."
                      className={textareaCls}
                      style={editingOrig !== null && !revealEnv ? ({ WebkitTextSecurity: 'disc' } as any) : undefined}
                    />
                  </label>
                </>
              )}
            </div>

            {formErr && (
              <div className="rounded-lg border border-danger/40 bg-danger/10 text-danger text-xs px-3 py-2 break-words flex items-start gap-2 animate-fade-in">
                <AlertCircle size={13} className="mt-0.5 shrink-0" />
                {formErr}
              </div>
            )}
          </div>
        ) : (
                                     
          <div className="flex flex-col gap-2">
            {servers.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-8 text-center animate-fade-in">
                <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
                  <Cable size={20} className="text-accent" />
                </div>
                <p className="text-sm font-medium text-text-primary">No MCP servers configured</p>
                <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
                  Add one with <span className="text-text-secondary font-medium">New server</span> below, or pull
                  everything in with <span className="text-text-secondary font-medium">Import from Claude desktop</span>.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 px-0.5">
                  <MicroLabel>Configured servers</MicroLabel>
                  <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                    {servers.length}
                  </span>
                  {runningCount > 0 && (
                    <span className="h-4 px-1.5 rounded-full bg-success/10 border border-success/30 text-[10px] text-success flex items-center justify-center tabular-nums">
                      {runningCount} running
                    </span>
                  )}
                </div>

                {servers.map((s) => {
                  const st = statuses.find((x) => x.name === s.name);
                  const running = !!st?.running;
                  const connectorStatus = st?.status
                    ?? (running ? (st?.ready ? 'ready' : 'starting') : 'stopped');
                  const starting = connectorStatus === 'starting';
                  const failed = connectorStatus === 'failed';
                  const dormant = connectorStatus === 'dormant';
                  const statusReason = st?.degraded?.reason || st?.lastStartError || '';
                  const renewalWarning = st?.oauth?.warning || '';
                  const needsSignIn = st?.degraded?.needsSignIn === true;
                  const retrying = st?.degraded?.retrying === true;
                  const busy = rowBusy?.name === s.name ? rowBusy.action : null;
                  const msg = cardMsg[s.name];
                  return (
                    <div
                      key={s.name}
                      className="group rounded-xl border border-border-subtle hover:border-border bg-bg-panel p-3.5 transition-all animate-fade-in hover:shadow-e2"
                    >
                      <div className="flex items-start gap-3">
                        {                 }
                        <span
                          className={`h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                            failed
                              ? 'bg-danger/10 border-danger/30 text-danger'
                              : running
                                ? starting
                                  ? 'bg-warn/10 border-warn/30 text-warn'
                                  : 'bg-success/10 border-success/30 text-success'
                                : 'bg-bg-elevated border-border-subtle text-text-muted'
                          }`}
                          aria-hidden="true"
                        >
                          <Cable size={15} />
                        </span>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                failed ? 'bg-danger' : running ? (starting ? 'bg-warn animate-pulse' : 'bg-success') : 'bg-text-muted'
                              }`}
                            />
                            <span className="text-[13px] font-semibold text-text-primary truncate">{s.name}</span>
                            {s.url && (
                              <span className="shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-accent/10 text-accent border border-accent/25">
                                Remote
                              </span>
                            )}
                            {failed ? (
                              <span className="shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-danger/15 text-danger border border-danger/30 flex items-center gap-1">
                                <AlertCircle size={9} />
                                {needsSignIn ? 'Sign in' : retrying ? 'Retrying' : 'Failed'}
                              </span>
                            ) : running ? (
                              starting ? (
                                <span className="shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-warn/15 text-warn border border-warn/30 flex items-center gap-1">
                                  <Loader2 size={9} className="animate-spin" />
                                  Starting
                                </span>
                              ) : (
                                <span className="shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-success/15 text-success border border-success/30 flex items-center gap-1 tabular-nums">
                                  <Activity size={9} />
                                  {st?.tools || 0} tools
                                </span>
                              )
                            ) : (
                              <span className="shrink-0 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-bg-elevated text-text-muted border border-border-subtle">
                                {dormant ? 'On demand' : 'Stopped'}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-[11px] text-text-tertiary font-mono truncate">
                            {s.url ? s.url : `${s.command} ${(s.args || []).join(' ')}`}
                          </div>
                        </div>

                        {                      }
                        <div className="flex items-center gap-0.5 shrink-0 opacity-70 group-hover:opacity-100 transition-opacity">
                          {                                                                        
                                                                                                                       }
                          <span
                            className="mr-1 inline-flex items-center"
                            title={
                              failed
                                ? needsSignIn
                                  ? 'Sign-in required - click to reconnect'
                                  : retrying
                                    ? 'Connection failed; Apex is retrying'
                                    : 'Connection failed - click to retry'
                                : running
                                  ? starting
                                    ? 'Starting…'
                                    : 'Running - click to stop'
                                  : s.url
                                    ? 'Stopped - click to connect + sign in (opens a browser login)'
                                    : dormant
                                      ? 'On demand - click to start'
                                      : 'Stopped - click to start'
                            }
                          >
                            {busy === 'start' || busy === 'stop' ? (
                              <Loader2 size={13} className="animate-spin text-text-tertiary" />
                            ) : (
                              <Switch
                                checked={running}
                                disabled={!!rowBusy}
                                onCheckedChange={(v) => (v ? start(s.name) : stop(s.name))}
                                aria-label={`${running ? 'Stop' : 'Start'} MCP server ${s.name}`}
                              />
                            )}
                          </span>
                          <button
                            onClick={() => beginEdit(s)}
                            disabled={!!rowBusy}
                            className={cardActionCls}
                            title="Edit config"
                            aria-label={`Edit server ${s.name}`}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            onClick={() => remove(s.name)}
                            disabled={!!rowBusy}
                            className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors disabled:opacity-40 disabled:pointer-events-none"
                            title="Remove server"
                            aria-label={`Remove server ${s.name}`}
                          >
                            {busy === 'remove' ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                          </button>
                        </div>
                      </div>

                      {                                                   }
                      {msg && (
                        <div
                          className={`mt-2.5 flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] break-words animate-fade-in ${
                            msg.ok
                              ? 'border-success/30 bg-success/5 text-success'
                              : 'border-danger/40 bg-danger/10 text-danger'
                          }`}
                        >
                          {msg.ok ? (
                            <Check size={12} className="mt-0.5 shrink-0" />
                          ) : (
                            <AlertCircle size={12} className="mt-0.5 shrink-0" />
                          )}
                          <span className="flex-1 min-w-0">{msg.text}</span>
                          <button
                            onClick={() => clearCardMsg(s.name)}
                            className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
                            aria-label="Dismiss"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      )}
                      {statusReason && (!msg || msg.ok) && (
                        <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger break-words animate-fade-in" role="status">
                          <AlertCircle size={12} className="mt-0.5 shrink-0" />
                          <span className="flex-1 min-w-0">
                            {needsSignIn ? 'Sign-in required: ' : retrying ? 'Retrying: ' : 'Connection failed: '}
                            {statusReason}
                          </span>
                        </div>
                      )}
                      {renewalWarning && !statusReason && (
                        <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/10 px-2.5 py-1.5 text-[11px] text-warn break-words" role="status">
                          <AlertCircle size={12} className="mt-0.5 shrink-0" />
                          <span className="flex-1 min-w-0">{renewalWarning}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </div>
        )}

        <p className="text-[11px] text-text-muted leading-relaxed border-t border-border-subtle pt-3">
          MCP servers run as local stdio processes, or remote connectors (HTTP + OAuth). Start one and its tools join
          the agent's toolkit directly as <code className="bg-bg-input px-1 rounded font-mono">mcp__server__tool</code> tools.{' '}
          Imports MCP servers from your Claude Code config (
          <code className="bg-bg-input px-1 rounded font-mono">~/.claude.json</code>). Imported servers are added
          but not started; start them here when ready.{' '}
          The switch in each row is the server's global on/off: flip it on to start the process (its tools join every
          session) and off to stop it; the state holds across sessions and restarts.
        </p>
      </div>
    </Modal>
  );
}
