                                                                          
                                                                              
                                                                               
                                                                          
                                            
import { useEffect, useState } from 'react';
import {
  Sparkles,
  Download,
  Check,
  Trash2,
  ExternalLink,
  Search,
  FolderOpen,
  FolderSync,
  Globe,
  AlertCircle,
  Wand2,
  Loader2,
  ChevronRight,
  X,
} from 'lucide-react';
import { Modal, Button, Input, Textarea, Switch } from './ui';
import { usePrompt } from '../lib/useNativePrompt';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface MarketplaceSkill {
  name: string;
  desc: string;
  trigger: string;
  repo: string;
  category: 'docs' | 'data' | 'design' | 'dev' | 'meta';
}

type InstalledSkill = Awaited<ReturnType<typeof window.api.skills.list>>[number];

const OFFICIAL_REPO = 'anthropics/skills';

const MARKETPLACE: MarketplaceSkill[] = [
  { name: 'pdf', desc: 'Read, create, edit PDF files. Forms, OCR, watermarks.', trigger: '/pdf', repo: OFFICIAL_REPO, category: 'docs' },
  { name: 'docx', desc: 'Create and edit Word documents with TOC, headings, page numbers.', trigger: '/docx', repo: OFFICIAL_REPO, category: 'docs' },
  { name: 'xlsx', desc: 'Read, edit, create spreadsheets with formulas and charts.', trigger: '/xlsx', repo: OFFICIAL_REPO, category: 'data' },
  { name: 'pptx', desc: 'Build slide decks and presentations.', trigger: '/pptx', repo: OFFICIAL_REPO, category: 'docs' },
  { name: 'canvas-design', desc: 'Create visual art in PNG and PDF.', trigger: '/canvas-design', repo: OFFICIAL_REPO, category: 'design' },
  { name: 'theme-factory', desc: 'Style artifacts with reusable themes.', trigger: '/theme-factory', repo: OFFICIAL_REPO, category: 'design' },
  { name: 'ui-design', desc: 'Design web/mobile interfaces (W3C tokens, OKLCH, motion).', trigger: '/ui-design', repo: OFFICIAL_REPO, category: 'design' },
  { name: 'mcp-builder', desc: 'Scaffold high-quality MCP servers in Python or Node.', trigger: '/mcp-builder', repo: OFFICIAL_REPO, category: 'dev' },
  { name: 'roblox-game-dev', desc: 'Build Roblox games + Luau scripts.', trigger: '/roblox-game-dev', repo: OFFICIAL_REPO, category: 'dev' },
  { name: 'skill-creator', desc: 'Author and benchmark new skills.', trigger: '/skill-creator', repo: OFFICIAL_REPO, category: 'meta' },
  { name: 'schedule', desc: 'Run scheduled tasks on intervals or cron.', trigger: '/schedule', repo: OFFICIAL_REPO, category: 'meta' },
  { name: 'consolidate-memory', desc: 'Merge and prune memory files.', trigger: '/consolidate-memory', repo: OFFICIAL_REPO, category: 'meta' },
];

const CATEGORIES: Array<{ id: MarketplaceSkill['category'] | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'docs', label: 'Docs' },
  { id: 'data', label: 'Data' },
  { id: 'design', label: 'Design' },
  { id: 'dev', label: 'Dev' },
  { id: 'meta', label: 'Meta' },
];

                                                                                
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

                                                                            
                                                                    
function skillBlurb(readme: string | undefined): string | null {
  if (!readme) return null;
  const desc = readme.match(/^description:\s*["']?(.+?)["']?\s*$/m);
  if (desc) return desc[1];
  const body = readme.startsWith('---') ? readme.replace(/^---[\s\S]*?\n---/, '') : readme;
  const line = body
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('#') && !l.startsWith('---') && !l.startsWith('<'));
  return line || null;
}

export function SkillMarketplaceModal({ open, onClose }: Props) {
  const [tab, setTab] = useState<'marketplace' | 'installed' | 'compose'>('marketplace');
  const [installed, setInstalled] = useState<InstalledSkill[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<MarketplaceSkill['category'] | 'all'>('all');
  const [installing, setInstalling] = useState<Record<string, boolean>>({});
  const [rowBusy, setRowBusy] = useState<Record<string, 'toggle' | 'remove' | undefined>>({});
  const [previewOpen, setPreviewOpen] = useState<Record<string, boolean>>({});
  const [customUrl, setCustomUrl] = useState('');
  const [customName, setCustomName] = useState('');
  const [customBusy, setCustomBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [composeName, setComposeName] = useState('');
  const [composeDesc, setComposeDesc] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [composeTools, setComposeTools] = useState('');
  const [composeBusy, setComposeBusy] = useState(false);
  const ask = usePrompt();

  async function refresh() {
    try {
      const list = await window.api.skills.list();
      setInstalled(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    if (open) {
      setError(null);
      setImportStatus(null);
      setLoaded(false);
      setPreviewOpen({});
      setRowBusy({});
      refresh();
    }
  }, [open]);

  async function install(skill: MarketplaceSkill) {
    setError(null);
    setInstalling((c) => ({ ...c, [skill.name]: true }));
    try {
      const r = await window.api.skills.installFromMarketplace(skill.repo, skill.name);
      if (r.ok) await refresh();
      else setError(r.error || `Could not install "${skill.name}"`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setInstalling((c) => ({ ...c, [skill.name]: false }));
    }
  }

  async function installCustom() {
    if (!customUrl.trim() || customBusy) return;
    setError(null);
    setCustomBusy(true);
    try {
      const r = await window.api.skills.installFromUrl(customUrl.trim(), customName.trim() || undefined);
      if (r.ok) {
        setCustomUrl('');
        setCustomName('');
        await refresh();
        setTab('installed');
      } else {
        setError(r.error || 'Install failed');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCustomBusy(false);
    }
  }

  async function importLocalAgentSkills() {
    if (importBusy) return;
    setError(null);
    setImportStatus(null);
    setImportBusy(true);
    try {
      const r = await window.api.skills.importFromClaudeCode();
      if (r.error) {
        setError(r.error);
      } else {
        const imported = r.imported?.length ?? 0;
        const skipped = r.skipped?.length ?? 0;
        setImportStatus(`Imported ${imported} skills (${skipped} already current).`);
        await refresh();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setImportBusy(false);
    }
  }

  async function syncSkillFromFolder() {
    if (syncBusy) return;
    setError(null);
    setImportStatus(null);
    setSyncBusy(true);
    try {
      const r = await window.api.skills.syncFromFolder();
      if (r.canceled) return;
      if (r.error) {
        setError(r.error);
      } else {
        const n = r.synced?.length ?? 0;
        setImportStatus(
          n === 0
            ? 'No skills synced.'
            : `Synced ${n} skill${n === 1 ? '' : 's'} from folder: ${r.synced.join(', ')}.`,
        );
        await refresh();
        setTab('installed');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncBusy(false);
    }
  }

  async function toggle(name: string, enabled: boolean) {
    setRowBusy((c) => ({ ...c, [name]: 'toggle' }));
    try {
      const ok = await window.api.skills.setEnabled(name, enabled);
      if (!ok) setError(`Could not ${enabled ? 'enable' : 'disable'} "${name}".`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRowBusy((c) => ({ ...c, [name]: undefined }));
    }
  }

  async function remove(name: string) {
    const ok = await ask.confirm(`Delete skill "${name}"?`, { okLabel: 'Delete', danger: true });
    if (!ok) return;
    setRowBusy((c) => ({ ...c, [name]: 'remove' }));
    try {
      const deleted = await window.api.skills.delete(name);
      if (!deleted) setError(`Could not delete "${name}".`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRowBusy((c) => ({ ...c, [name]: undefined }));
    }
  }

  async function composeSkill() {
    if (!composeName.trim() || !composeBody.trim()) {
      setError('Skill name and instructions are required');
      return;
    }
    setComposeBusy(true);
    setError(null);
    try {
      const r = await window.api.skills.compose({
        name: composeName.trim(),
        description: composeDesc.trim() || undefined,
        instructions: composeBody,
        allowedTools: composeTools
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      if (r.ok) {
        setComposeName('');
        setComposeDesc('');
        setComposeBody('');
        setComposeTools('');
        await refresh();
        setTab('installed');
      } else {
        setError(r.error || 'Compose failed');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setComposeBusy(false);
    }
  }

  const installedNames = new Set(installed.map((s) => s.name));
  const ql = q.trim().toLowerCase();
  const filtered = MARKETPLACE.filter(
    (s) =>
      (cat === 'all' || s.category === cat) &&
      (!ql ||
        s.name.toLowerCase().includes(ql) ||
        s.desc.toLowerCase().includes(ql) ||
        s.trigger.toLowerCase().includes(ql)),
  );

                                                                            
  const composeDirty =
    tab === 'compose' && !!(composeName.trim() || composeDesc.trim() || composeBody.trim() || composeTools.trim());

  return (
    <Modal
      open={open}
      onClose={onClose}
                                                                       
                                                   
      disableBackdropClose={composeDirty}
      onRequestClose={
        composeDirty
          ? () => {
              void (async () => {
                if (await ask.confirm('Discard this unsaved skill draft?', { okLabel: 'Discard', danger: true }))
                  onClose();
              })();
            }
          : undefined
      }
      title="Skills"
      icon={<Sparkles size={15} className="text-accent" />}
      size="lg"
      footer={
        <Button
          variant="ghost"
          size="sm"
          onClick={() => window.api.skills.openDir()}
          leftIcon={<FolderOpen size={12} />}
        >
          Open skills folder
        </Button>
      }
    >
      {                    }
      <div role="tablist" aria-label="Skill sections" className="flex border-b border-border-subtle mb-4 -mt-2">
        {(['marketplace', 'installed', 'compose'] as const).map((t) => (
          <button
            key={t}
            role="tab"
            id={`skills-tab-${t}`}
            aria-selected={tab === t}
            aria-controls="skills-tabpanel"
            onClick={() => setTab(t)}
            className={`px-3 py-2 text-xs font-medium border-b-2 -mb-px transition-colors capitalize flex items-center gap-1.5 ${
              tab === t
                ? 'border-accent text-text-primary'
                : 'border-transparent text-text-tertiary hover:text-text-secondary'
            }`}
          >
            {t === 'compose' && <Wand2 size={11} />}
            {t}
            {t === 'installed' && (
              <span
                className={`h-4 min-w-4 px-1 rounded-full text-[10px] tabular-nums flex items-center justify-center border ${
                  tab === t
                    ? 'bg-accent/15 border-accent/30 text-accent'
                    : 'bg-bg-elevated border-border-subtle text-text-tertiary'
                }`}
              >
                {installed.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4 flex items-start gap-2 text-xs text-danger bg-danger/10 border border-danger/40 rounded-lg px-3 py-2 animate-fade-in">
          <AlertCircle size={13} className="mt-0.5 shrink-0" />
          <span className="flex-1 min-w-0 break-words">{error}</span>
          <button
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {importStatus && (
        <div className="mb-4 flex items-start gap-2 text-xs text-success bg-success/10 border border-success/30 rounded-lg px-3 py-2 animate-fade-in">
          <Check size={13} className="mt-0.5 shrink-0" />
          <span className="flex-1 min-w-0 break-words">{importStatus}</span>
          <button
            onClick={() => setImportStatus(null)}
            aria-label="Dismiss status"
            className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
          >
            <X size={12} />
          </button>
        </div>
      )}

      <div role="tabpanel" id="skills-tabpanel" aria-labelledby={`skills-tab-${tab}`}>
        {tab === 'compose' ? (
                                                          
          <div className="space-y-4">
            <div>
              <div className="flex items-center gap-1.5 mb-1.5">
                <Wand2 size={11} className="text-text-tertiary" />
                <MicroLabel>Compose a new skill</MicroLabel>
              </div>
              <p className="text-[11px] text-text-tertiary leading-relaxed">
                Write a SKILL.md inline. The agent loads it on demand (via the skill name) and follows
                the instructions plus any allow-listed tools you specify.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <MicroLabel>Name *</MicroLabel>
                <Input
                  size="sm"
                  value={composeName}
                  onChange={(e) => setComposeName(e.target.value)}
                  placeholder="my-skill"
                  className="h-8 w-full font-mono"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <MicroLabel>Allowed tools (comma)</MicroLabel>
                <Input
                  size="sm"
                  value={composeTools}
                  onChange={(e) => setComposeTools(e.target.value)}
                  placeholder="Read, Edit, Bash"
                  className="h-8 w-full font-mono"
                />
              </label>
            </div>
            <label className="flex flex-col gap-1.5">
              <MicroLabel>Description</MicroLabel>
              <Input
                size="sm"
                value={composeDesc}
                onChange={(e) => setComposeDesc(e.target.value)}
                placeholder="When the agent should reach for this skill"
                className="h-8 w-full"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <MicroLabel>Instructions (body) *</MicroLabel>
              <Textarea
                value={composeBody}
                onChange={(e) => setComposeBody(e.target.value)}
                rows={12}
                placeholder={'# How to use this skill\n\n1. Step one\n2. Step two\n\n## When to invoke\n…'}
                className="font-mono !resize-none"
              />
            </label>
            <div className="flex items-center justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setComposeName('');
                  setComposeDesc('');
                  setComposeBody('');
                  setComposeTools('');
                }}
              >
                Clear
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={composeSkill}
                disabled={!composeName.trim() || !composeBody.trim()}
                loading={composeBusy}
                leftIcon={<Wand2 size={11} />}
              >
                {composeBusy ? 'Composing…' : 'Compose skill'}
              </Button>
            </div>
          </div>
        ) : tab === 'marketplace' ? (
                                                                   
          <div className="space-y-3">
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <Input
                  size="sm"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search official Anthropic skills"
                  aria-label="Search skills"
                  leftIcon={<Search size={12} />}
                  className="h-8 pr-7"
                />
                {q && (
                  <button
                    onClick={() => setQ('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-secondary transition-colors"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
              <a
                href={`https://github.com/${OFFICIAL_REPO}`}
                target="_blank"
                rel="noopener noreferrer"
                className="h-8 px-2.5 rounded-md flex items-center gap-1.5 text-[11px] bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary hover:text-text-primary transition-colors"
              >
                <ExternalLink size={10} />
                Repo
              </a>
            </div>

            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={importLocalAgentSkills}
                loading={importBusy}
                title="Copy your Claude/Codex local agent skills into Apex"
                leftIcon={<Download size={11} />}
              >
                Import local agent skills
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={syncSkillFromFolder}
                loading={syncBusy}
                title="Pick any folder (a skill, or a folder of skills) and sync it straight into Apex. Replaces the live copy so it exactly matches your folder"
                leftIcon={<FolderSync size={11} />}
              >
                Sync from folder
              </Button>
            </div>

	            <p className="text-[10px] text-text-muted leading-relaxed">
	              <strong className="text-text-secondary font-medium">Import local agent skills</strong> copies your
	              Claude/Codex skills (~/.claude/skills, ~/.codex/skills, and plugin caches including superpowers) into
	              Apex. <strong className="text-text-secondary font-medium">Sync from folder</strong> pulls a skill
	              straight from any folder you pick. It replaces the live copy so it exactly matches your folder
	              (handy for a skill you edit elsewhere, like your Desktop).
	            </p>

            <div className="flex flex-wrap items-center gap-1">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setCat(c.id)}
                  aria-pressed={cat === c.id}
                  className={`h-6 px-2 rounded-md text-[10px] uppercase tracking-wider transition-colors ${
                    cat === c.id
                      ? 'bg-accent text-accent-foreground font-semibold'
                      : 'bg-bg-input border border-border-subtle text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {c.label}
                </button>
              ))}
              <span className="ml-auto text-[10px] text-text-muted tabular-nums" aria-live="polite">
                {filtered.length} of {MARKETPLACE.length}
              </span>
            </div>

            <div
              role="list"
              aria-label="Available skills"
              className="grid grid-cols-2 gap-2.5 max-h-[40vh] overflow-y-auto pr-0.5"
            >
              {filtered.length === 0 ? (
                <div className="col-span-2 text-center py-10 animate-fade-in">
                  <Search size={22} className="mx-auto mb-2 text-text-muted opacity-60" />
                  <div className="text-sm text-text-tertiary">
                    No skills match{ql ? ` "${q.trim()}"` : ' this filter'}
                  </div>
                  <button
                    onClick={() => {
                      setQ('');
                      setCat('all');
                    }}
                    className="mt-2 text-[11px] text-accent hover:text-accent-hover transition-colors"
                  >
                    Clear search and filters
                  </button>
                </div>
              ) : (
                filtered.map((s) => {
                  const isInstalled = installedNames.has(s.name);
                  const busy = !!installing[s.name];
                  return (
                    <div
                      role="listitem"
                      key={s.name}
                      className="rounded-xl bg-bg-panel border border-border-subtle p-3.5 hover:border-border hover:shadow-e2 transition-all flex flex-col"
                    >
                      <div className="flex items-start justify-between gap-2 mb-1 min-w-0">
                        <span className="text-[13px] font-semibold text-text-primary truncate">{s.name}</span>
                        <code className="text-[10px] font-mono text-accent bg-accent/10 border border-accent/20 px-1.5 py-0.5 rounded-md shrink-0">
                          {s.trigger}
                        </code>
                      </div>
                      <p className="text-[11px] text-text-tertiary leading-relaxed mb-2.5 flex-1">{s.desc}</p>
                      <div className="flex items-center gap-1.5">
                        {isInstalled ? (
                          <span className="inline-flex items-center gap-1 h-6 px-2 rounded-md text-[10px] font-semibold text-success bg-success/10 border border-success/30 animate-fade-in">
                            <Check size={10} /> Installed
                          </span>
                        ) : (
                          <button
                            onClick={() => install(s)}
                            disabled={busy || !loaded}
                            className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[10px] font-semibold bg-accent hover:bg-accent-hover disabled:opacity-40 text-accent-foreground transition-colors"
                          >
                            {busy ? <Loader2 size={10} className="animate-spin" /> : <Download size={10} />}
                            {busy ? 'Installing…' : 'Install'}
                          </button>
                        )}
                        <span className="text-[10px] text-text-muted ml-auto uppercase tracking-wider">{s.category}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {                                  }
            <div className="border-t border-border-subtle pt-3">
              <div className="flex items-center gap-1.5 mb-2">
                <Globe size={11} className="text-text-tertiary" />
                <MicroLabel>Custom URL</MicroLabel>
              </div>
              <div className="flex gap-2">
                <div className="flex-1">
                  <Input
                    size="sm"
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') installCustom();
                    }}
                    placeholder="https://raw.githubusercontent.com/.../SKILL.md"
                    aria-label="Skill file URL"
                    className="h-8 w-full font-mono"
                  />
                </div>
                <div className="w-32">
                  <Input
                    size="sm"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') installCustom();
                    }}
                    placeholder="Name (optional)"
                    aria-label="Skill name (optional)"
                    className="h-8 w-full"
                  />
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={installCustom}
                  disabled={!customUrl.trim()}
                  loading={customBusy}
                  leftIcon={<Download size={11} />}
                >
                  {customBusy ? 'Installing…' : 'Install'}
                </Button>
              </div>
              <p className="mt-1.5 text-[10px] text-text-muted leading-relaxed">
                Pulls a single SKILL.md / README / instruction file. For full repos use the marketplace
                entries above.
              </p>
            </div>
          </div>
        ) : !loaded ? (
                                            
          <div className="flex items-center justify-center gap-2 py-12 text-text-tertiary text-xs">
            <Loader2 size={14} className="animate-spin" /> Loading skills…
          </div>
        ) : installed.length === 0 ? (
                                          
          <div className="flex flex-col items-center gap-2 py-10 text-center animate-fade-in">
            <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
              <Sparkles size={20} className="text-accent" />
            </div>
            <p className="text-sm font-medium text-text-primary">No skills installed yet</p>
            <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
              Install one from the marketplace, paste a custom URL, or compose your own.
            </p>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setTab('marketplace')}
              className="mt-1"
            >
              Browse marketplace
            </Button>
          </div>
        ) : (
                                         
          <div role="list" aria-label="Installed skills" className="space-y-2 max-h-[55vh] overflow-y-auto pr-0.5">
            {installed.map((s) => {
              const busy = rowBusy[s.name];
              const blurb = skillBlurb(s.readme);
              const expanded = !!previewOpen[s.name];
              return (
                <div
                  role="listitem"
                  key={s.name}
                  className="rounded-xl bg-bg-panel border border-border-subtle p-3.5 hover:border-border transition-colors animate-fade-in"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`h-1.5 w-1.5 rounded-full shrink-0 ${s.enabled ? 'bg-success' : 'bg-text-muted'}`}
                        aria-hidden="true"
                      />
                      <span className="text-[13px] font-semibold text-text-primary truncate">{s.name}</span>
                      <span className={`shrink-0 text-[10px] ${s.enabled ? 'text-text-tertiary' : 'text-text-muted'}`}>
                        {s.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Switch
                        checked={s.enabled}
                        disabled={!!busy}
                        onCheckedChange={(v) => toggle(s.name, v)}
                        aria-label={`${s.enabled ? 'Disable' : 'Enable'} skill ${s.name}`}
                      />
                      <button
                        onClick={() => remove(s.name)}
                        disabled={!!busy}
                        title="Delete skill"
                        aria-label={`Delete skill ${s.name}`}
                        className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors disabled:opacity-40 disabled:pointer-events-none"
                      >
                        {busy === 'remove' ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                      </button>
                    </div>
                  </div>
                  {blurb && <p className="mt-1 ml-4 text-[11px] text-text-tertiary truncate">{blurb}</p>}
                  {s.readme && (
                    <div className="mt-2 ml-4">
                      <button
                        onClick={() => setPreviewOpen((c) => ({ ...c, [s.name]: !c[s.name] }))}
                        aria-expanded={expanded}
                        className="flex items-center gap-1 text-[11px] text-text-tertiary hover:text-text-secondary transition-colors"
                      >
                        <ChevronRight
                          size={11}
                          className={`transition-transform ${expanded ? 'rotate-90' : ''}`}
                          aria-hidden="true"
                        />
                        {expanded ? 'Hide preview' : 'Preview SKILL.md'}
                      </button>
                      {expanded && (
                        <pre className="mt-1.5 p-2.5 bg-bg-base rounded-md border border-border-subtle whitespace-pre-wrap break-all text-[10px] text-text-tertiary leading-relaxed max-h-40 overflow-y-auto animate-fade-in">
                          {s.readme.slice(0, 1500)}
                          {s.readme.length > 1500 ? '…' : ''}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
