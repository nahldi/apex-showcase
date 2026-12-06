                                                                              
                                                                           
                                                                             
                                                                     
import { useEffect, useMemo, useState } from 'react';
import {
  GitBranch,
  GitCommit,
  RefreshCw,
  Check,
  AlertCircle,
  FileCode,
  Layers,
  Eye,
  GitMerge,
  ClipboardPaste,
  Undo2,
  Loader2,
  X,
} from 'lucide-react';
import { Modal, Button } from './ui';
import { useSessions } from '../stores/sessions';
import { resolveSessionWorkspace } from '../lib/sessionWorkspaceGroups';
import { usePrompt } from '../lib/useNativePrompt';

interface Props {
  open: boolean;
  onClose: () => void;
}

                                                                              
const STATUS_LABEL: Record<string, { label: string; tone: string; chip: string }> = {
  M: { label: 'Modified', tone: 'text-warn', chip: 'bg-warn/15 border-warn/30 text-warn' },
  A: { label: 'Added', tone: 'text-success', chip: 'bg-success/15 border-success/30 text-success' },
  D: { label: 'Deleted', tone: 'text-danger', chip: 'bg-danger/15 border-danger/30 text-danger' },
  R: { label: 'Renamed', tone: 'text-accent', chip: 'bg-accent/15 border-accent/30 text-accent' },
  '?': { label: 'Untracked', tone: 'text-text-tertiary', chip: 'bg-bg-elevated border-border-subtle text-text-tertiary' },
  U: { label: 'Unmerged', tone: 'text-danger', chip: 'bg-danger/15 border-danger/30 text-danger' },
};

type FileHunks = {
  path: string;
  header: string;
  hunks: Array<{ header: string; body: string; oldStart: number; oldLines: number; newStart: number; newLines: number }>;
};
type BlameRow = { line: number; sha: string; author: string; ts: number; content: string };

                                                                       
function MicroLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>
  );
}

                                                                                     
function diffLineCls(line: string): string {
  if (line.startsWith('+') && !line.startsWith('+++')) return 'text-success bg-success/10';
  if (line.startsWith('-') && !line.startsWith('---')) return 'text-danger bg-danger/10';
  if (line.startsWith('@@')) return 'text-accent';
  return 'text-text-secondary';
}

export function GitModal({ open, onClose }: Props) {
  const { sessions, activeId } = useSessions();
  const session = sessions.find((s) => s.id === activeId);
  const cwd = resolveSessionWorkspace(session);
  const [status, setStatus] = useState<{ branch: string | null; files: Array<{ status: string; path: string }>; error: string | null } | null>(null);
  const [branches, setBranches] = useState<Array<{ name: string; current: boolean }>>([]);
  const [log, setLog] = useState<Array<{ sha: string; message: string }>>([]);
  const [diff, setDiff] = useState<string>('');
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [commitMsg, setCommitMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'diff' | 'hunks' | 'blame' | 'apply'>('diff');
  const [fileHunks, setFileHunks] = useState<FileHunks[]>([]);
  const [selectedHunks, setSelectedHunks] = useState<Record<string, boolean>>({});
  const [blame, setBlame] = useState<BlameRow[] | null>(null);
  const [applyText, setApplyText] = useState('');
  const [applyMsg, setApplyMsg] = useState<string | null>(null);
                          
  const [worktrees, setWorktrees] = useState<Array<{ path: string; head?: string; branch?: string; detached?: boolean }>>([]);
  const [wtNewBranch, setWtNewBranch] = useState('');
  const [wtPath, setWtPath] = useState('');
  const [wtFromDefault, setWtFromDefault] = useState(true);
  const [wtBusy, setWtBusy] = useState(false);
  const [wtJobId, setWtJobId] = useState<string | null>(null);
  const [wtMsg, setWtMsg] = useState<string | null>(null);
  const [defaultRef, setDefaultRef] = useState<string>('');
  const ask = usePrompt();

  async function loadWorktrees() {
    if (!cwd) return;
    try {
      const r = await window.api.git.worktreeList(cwd);
      if (r.ok) setWorktrees(r.worktrees);
      const d = await window.api.git.defaultBranch(cwd);
      if (d.ok) setDefaultRef(d.ref);
    } catch {}
  }
  async function addWorktree() {
    if (!cwd || !wtNewBranch.trim() || !wtPath.trim() || wtBusy) return;
    const jobId = `wt_${Date.now()}`;
    setWtBusy(true); setWtJobId(jobId); setWtMsg('Creating worktree...');
    try {
      const r = await window.api.git.worktreeAdd(cwd, { targetPath: wtPath.trim(), newBranch: wtNewBranch.trim(), fromDefault: wtFromDefault }, jobId);
      if (r.ok) { setWtMsg(`Created ${r.branch} at ${r.path}`); setWtNewBranch(''); setWtPath(''); await loadWorktrees(); }
      else setWtMsg(r.aborted ? 'Cancelled.' : `Failed: ${r.error}`);
    } catch (e) { setWtMsg(`Failed: ${e instanceof Error ? e.message : String(e)}`); }
    finally { setWtBusy(false); setWtJobId(null); }
  }
  function stopWorktree() { if (wtJobId) window.api.git.worktreeStop(wtJobId).catch(() => {}); }
  async function removeWorktree(p: string) {
    const ok = await ask.confirm(`Remove worktree at ${p}? (files on disk are left unless empty)`, { okLabel: 'Remove', danger: true });
    if (!ok) return;
    setWtBusy(true);
                                                                             
    try {
      const r = await window.api.git.worktreeRemove(cwd, p);
      if (!r.ok) setWtMsg(`Failed: ${r.error}`); else await loadWorktrees();
    } catch (e) {
      setWtMsg(`Failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setWtBusy(false);
    }
  }

  async function refresh() {
    if (!cwd) return;
    setError(null);
    setRefreshing(true);
    try {
      const [s, b, l] = await Promise.all([
        window.api.git.status(cwd),
        window.api.git.branches(cwd),
        window.api.git.log(cwd, 20),
      ]);
      setStatus(s);
      setBranches(b);
      setLog(l);
      if (s?.error) setError(s.error);
    } catch (e) {
                                                                              
                                                      
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (open && cwd) {
                                                                         
                                                                            
                                                                         
                                                 
      setLoading(true);
      setDiff('');
      setActiveFile(null);
      setBlame(null);
      setView('diff');
      setApplyMsg(null);
      setError(null);
      setWtMsg(null);
      refresh();
      void loadWorktrees();
    }
  }, [open, cwd]);

  async function loadDiff(filePath?: string) {
    if (!cwd) return;
    setActiveFile(filePath || null);
                                                                          
                                                                              
    try {
      setDiff(await window.api.git.diff(cwd, filePath));
    } catch (e) {
      setDiff('');
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function commit() {
    if (!commitMsg.trim() || !cwd) return;
    setBusy(true);
                                                                      
    try {
      const r = await window.api.git.commit(cwd, commitMsg);
      if (r.ok) {
        setCommitMsg('');
        refresh();
      } else {
        setError(r.output);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function checkout(branch: string) {
    if (!cwd) return;
    const ok = await ask.confirm(`Checkout ${branch}?`, { okLabel: 'Checkout' });
    if (!ok) return;
    setBusy(true);
                                                                        
    try {
      const r = await window.api.git.checkout(cwd, branch);
      if (r.ok) refresh();
      else setError(r.output);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function loadHunks() {
    if (!cwd) return;
                                                                             
    try {
      const r = await window.api.git.hunks(cwd);
      if (r.ok) {
        setFileHunks(r.files);
        setSelectedHunks({});
      } else {
        setError(r.error || 'failed to load hunks');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function hunkKey(filePath: string, hunkIdx: number): string {
    return `${filePath}::${hunkIdx}`;
  }

  function toggleHunkSelection(filePath: string, hunkIdx: number, checked: boolean) {
    const key = hunkKey(filePath, hunkIdx);
    setSelectedHunks((prev) => ({ ...prev, [key]: checked }));
  }

                                                                        
                                                                              
                                                                          
                                                                          
  function hunkFragment(hunk: FileHunks['hunks'][number]): string {
    const body = hunk.body.endsWith('\n') ? hunk.body : hunk.body + '\n';
    return `${hunk.header}\n${body}`;
  }

  function selectedPatchForFile(file: FileHunks): string | null {
    const bodies = file.hunks
      .map((hunk, idx) => (selectedHunks[hunkKey(file.path, idx)] ? hunkFragment(hunk) : ''))
      .filter(Boolean)
      .join('');
    return bodies ? file.header + bodies : null;
  }

  const selectedCount = Object.values(selectedHunks).filter(Boolean).length;

  async function stageOne(file: FileHunks, hunkIdx: number) {
    if (!cwd) return;
                                                                        
    const hunk = file.hunks[hunkIdx];
    const patch = file.header + hunkFragment(hunk);
    setBusy(true);
                                                                     
    try {
      const r = await window.api.git.stageHunk(cwd, patch);
      if (!r.ok) setError(r.output);
      await loadHunks();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function discardOne(file: FileHunks, hunkIdx: number) {
    if (!cwd) return;
    const ok = await ask.confirm(`Discard hunk ${hunkIdx + 1} in ${file.path}?`, {
      okLabel: 'Discard',
      danger: true,
    });
    if (!ok) return;
                                                                         
    const hunk = file.hunks[hunkIdx];
    const patch = file.header + hunkFragment(hunk);
    setBusy(true);
                                                                       
    try {
      const r = await window.api.git.applyPatch(cwd, patch, { reverse: true });
      if (!r.ok) setError(r.output);
      await loadHunks();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function stageSelectedHunks() {
    if (!cwd || selectedCount === 0) return;
    setBusy(true);
    setError(null);
                                                                                
                                                                           
    try {
      for (const file of fileHunks) {
        const patch = selectedPatchForFile(file);
        if (!patch) continue;
        const r = await window.api.git.stageHunk(cwd, patch);
        if (!r.ok) {
          setError(r.output);
          return;
        }
      }
      setSelectedHunks({});
      await loadHunks();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function discardSelectedHunks() {
    if (!cwd || selectedCount === 0) return;
    const ok = await ask.confirm(`Discard ${selectedCount} selected hunk${selectedCount === 1 ? '' : 's'}?`, {
      okLabel: 'Discard',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
                                                                                 
                                                                           
    try {
      for (const file of fileHunks) {
        const patch = selectedPatchForFile(file);
        if (!patch) continue;
        const r = await window.api.git.applyPatch(cwd, patch, { reverse: true });
        if (!r.ok) {
          setError(r.output);
          return;
        }
      }
      setSelectedHunks({});
      await loadHunks();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function loadBlame(filePath: string) {
    if (!cwd) return;
    setBusy(true);
                                                                     
    try {
      const r = await window.api.git.blame(cwd, filePath);
      if (r.ok) {
        setBlame(r.lines);
        setActiveFile(filePath);
        setView('blame');
      } else {
        setError(r.error || 'blame failed');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function applyPatchNow() {
    if (!cwd || !applyText.trim()) return;
    setBusy(true);
    setApplyMsg(null);
                                                                                 
                                                           
    try {
                                                    
      const check = await window.api.git.applyPatch(cwd, applyText, { check: true });
      if (!check.ok) {
        setApplyMsg(`Check failed: ${check.output.slice(0, 500)}`);
        return;
      }
      const r = await window.api.git.applyPatch(cwd, applyText, {});
      if (r.ok) {
        setApplyMsg('Patch applied successfully.');
        setApplyText('');
        refresh();
      } else {
        setApplyMsg(`Apply failed: ${r.output.slice(0, 500)}`);
      }
    } catch (e) {
      setApplyMsg(`Apply failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (open && cwd && view === 'hunks') loadHunks();
  }, [open, cwd, view]);

                                               
  const blameByCommit = useMemo(() => {
    if (!blame) return new Map<string, number>();
    const map = new Map<string, number>();
    let idx = 0;
    for (const row of blame) {
      if (!map.has(row.sha)) map.set(row.sha, idx++);
    }
    return map;
  }, [blame]);

                                                                            
  const diffStats = useMemo(() => {
    if (!diff) return null;
    let add = 0;
    let del = 0;
    for (const line of diff.split('\n')) {
      if (line.startsWith('+') && !line.startsWith('+++')) add++;
      else if (line.startsWith('-') && !line.startsWith('---')) del++;
    }
    return { add, del };
  }, [diff]);

  const fileCount = status?.files.length || 0;

  if (!cwd) {
    return (
      <Modal open={open} onClose={onClose} title="Git" icon={<GitBranch size={15} className="text-accent" />}>
        <div className="flex flex-col items-center gap-2 py-8 text-center animate-fade-in">
          <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
            <GitBranch size={20} className="text-accent" />
          </div>
          <p className="text-sm font-medium text-text-primary">No workspace set</p>
          <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
            Open a folder in the Code pane first, then come back here for status, diffs, and commits.
          </p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Git"
      icon={<GitBranch size={15} className="text-accent" />}
      size="lg"
      footer={
        <Button
          variant="secondary"
          size="sm"
          onClick={refresh}
          loading={refreshing}
          leftIcon={<RefreshCw size={12} />}
        >
          Refresh
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-text-tertiary text-xs">
            <Loader2 size={14} className="animate-spin" /> Reading repository…
          </div>
        ) : (
          <>
            {                         }
            <div className="flex items-center gap-3 rounded-xl border border-border-subtle bg-bg-panel px-3.5 py-2.5">
              <span className="h-8 w-8 rounded-lg bg-accent/15 border border-accent/30 text-accent flex items-center justify-center shrink-0" aria-hidden="true">
                <GitBranch size={15} />
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-semibold text-text-primary font-mono truncate">
                  {status?.branch || '(no branch)'}
                </div>
                <div className="text-[10px] text-text-muted font-mono truncate" title={cwd}>
                  {cwd}
                </div>
              </div>
              {status && (
                <span
                  className={`shrink-0 inline-flex items-center gap-1 h-[20px] px-2 rounded-full border text-[10px] font-semibold tabular-nums ${
                    fileCount === 0
                      ? 'bg-success/10 border-success/30 text-success'
                      : 'bg-warn/10 border-warn/30 text-warn'
                  }`}
                >
                  {fileCount === 0 ? (
                    <>
                      <Check size={10} /> Clean
                    </>
                  ) : (
                    `${fileCount} changed`
                  )}
                </span>
              )}
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 text-danger text-xs px-3 py-2 animate-fade-in">
                <AlertCircle size={13} className="mt-0.5 shrink-0" />
                <pre className="whitespace-pre-wrap break-all flex-1 min-w-0 font-mono text-[11px]">{error}</pre>
                <button
                  onClick={() => setError(null)}
                  className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
                  aria-label="Dismiss error"
                >
                  <X size={11} />
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              {                                }
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2 px-0.5">
                  <MicroLabel>Changes</MicroLabel>
                  <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                    {fileCount}
                  </span>
                </div>
                <div className="rounded-lg border border-border-subtle bg-bg-panel max-h-48 overflow-y-auto">
                  {fileCount === 0 ? (
                    <div className="flex items-center justify-center gap-1.5 py-5 text-[11px] text-text-tertiary">
                      <Check size={11} className="text-success" /> Working tree clean
                    </div>
                  ) : (
                    status?.files.map((f) => {
                      const code = f.status.trim()[0] || '?';
                      const label = STATUS_LABEL[code] || { label: code, tone: 'text-text-secondary', chip: 'bg-bg-elevated border-border-subtle text-text-secondary' };
                      const active = activeFile === f.path && view === 'diff';
                      return (
                        <button
                          key={f.path}
                          type="button"
                          onClick={() => {
                            setView('diff');
                            loadDiff(f.path);
                          }}
                          title={`${label.label}: ${f.path}`}
                          className={`w-full text-left px-2 py-1.5 flex items-center gap-2 text-[11px] transition-colors ${
                            active ? 'bg-accent/15 text-accent' : 'text-text-secondary hover:bg-bg-hover'
                          }`}
                        >
                          <span
                            className={`h-4 w-4 rounded border text-[9px] font-bold font-mono flex items-center justify-center shrink-0 ${label.chip}`}
                            aria-hidden="true"
                          >
                            {code}
                          </span>
                          <span className="font-mono truncate flex-1 min-w-0">{f.path}</span>
                          <span className={`shrink-0 text-[10px] ${label.tone}`}>{label.label}</span>
                        </button>
                      );
                    })
                  )}
                </div>
                <textarea
                  value={commitMsg}
                  onChange={(e) => setCommitMsg(e.target.value)}
                  placeholder="Commit message"
                  rows={2}
                  className="w-full mt-0.5 px-2.5 py-2 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-xs text-text-primary resize-none transition-colors"
                />
                <Button
                  variant="primary"
                  size="sm"
                  fullWidth
                  onClick={commit}
                  disabled={!commitMsg.trim() || fileCount === 0}
                  loading={busy}
                  leftIcon={<GitCommit size={12} />}
                >
                  Commit all
                </Button>
              </div>

              {                                         }
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2 px-0.5">
                  <MicroLabel>Branches</MicroLabel>
                  <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                    {branches.length}
                  </span>
                </div>
                <div className="rounded-lg border border-border-subtle bg-bg-panel max-h-32 overflow-y-auto">
                  {branches.length === 0 ? (
                    <div className="py-4 text-center text-[11px] text-text-tertiary">No branches found.</div>
                  ) : (
                    branches.map((b) => (
                      <button
                        key={b.name}
                        type="button"
                        onClick={() => !b.current && checkout(b.name)}
                        disabled={busy}
                        title={b.current ? `On ${b.name}` : `Checkout ${b.name}`}
                        className={`w-full text-left px-2 py-1.5 flex items-center gap-2 text-[11px] transition-colors disabled:opacity-50 ${
                          b.current ? 'bg-accent/15 text-accent cursor-default' : 'text-text-secondary hover:bg-bg-hover'
                        }`}
                      >
                        <span className="w-3.5 shrink-0 flex items-center justify-center" aria-hidden="true">
                          {b.current && <Check size={10} />}
                        </span>
                        <span className="font-mono truncate">{b.name}</span>
                      </button>
                    ))
                  )}
                </div>

                <div className="flex items-center gap-2 px-0.5 mt-2">
                  <MicroLabel>Recent commits</MicroLabel>
                </div>
                <div className="rounded-lg border border-border-subtle bg-bg-panel max-h-32 overflow-y-auto">
                  {log.length === 0 ? (
                    <div className="py-4 text-center text-[11px] text-text-tertiary">No commits yet.</div>
                  ) : (
                    log.map((c, i) => (
                      <div
                        key={i}
                        title={c.message}
                        className="px-2 py-1.5 flex items-center gap-2 text-[11px] text-text-secondary hover:bg-bg-hover transition-colors"
                      >
                        <code className="text-[10px] text-accent shrink-0 tabular-nums">{c.sha}</code>
                        <span className="truncate">{c.message}</span>
                      </div>
                    ))
                  )}
                </div>

                {                                     }
                <div className="flex items-center gap-2 px-0.5 mt-2">
                  <MicroLabel>Worktrees</MicroLabel>
                  <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                    {worktrees.length}
                  </span>
                </div>
                <div className="rounded-lg border border-border-subtle bg-bg-panel max-h-28 overflow-y-auto">
                  {worktrees.length === 0 ? (
                    <div className="py-3 text-center text-[11px] text-text-tertiary">No worktrees.</div>
                  ) : (
                    worktrees.map((w, i) => (
                      <div key={i} className="group px-2 py-1.5 flex items-center gap-2 text-[11px] text-text-secondary hover:bg-bg-hover transition-colors" title={w.path}>
                        <GitBranch size={10} className="shrink-0 text-text-tertiary" />
                        <span className="font-mono truncate flex-1">{w.branch || (w.detached ? `(detached ${w.head || ''})` : w.path.split(/[\\/]/).pop())}</span>
                        {i > 0 && (
                          <button
                            type="button"
                            onClick={() => removeWorktree(w.path)}
                            disabled={wtBusy}
                            className="hover-reveal opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 text-danger hover:bg-danger/10 rounded px-1 py-0.5 transition disabled:opacity-40"
                            title="Remove worktree"
                            aria-label={`Remove worktree ${w.branch || w.path}`}
                          >
                            <X size={10} />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
                <div className="rounded-lg border border-border-subtle bg-bg-panel p-2 flex flex-col gap-1.5">
                  <input
                    value={wtNewBranch}
                    onChange={(e) => setWtNewBranch(e.target.value)}
                    placeholder="new branch name"
                    disabled={wtBusy}
                    className="w-full px-2 py-1 rounded-md bg-bg-input border border-border-subtle text-[11px] font-mono text-text-primary placeholder:text-text-muted outline-none focus:border-accent/60 disabled:opacity-50"
                  />
                  <input
                    value={wtPath}
                    onChange={(e) => setWtPath(e.target.value)}
                    placeholder="target folder path"
                    disabled={wtBusy}
                    className="w-full px-2 py-1 rounded-md bg-bg-input border border-border-subtle text-[11px] font-mono text-text-primary placeholder:text-text-muted outline-none focus:border-accent/60 disabled:opacity-50"
                  />
                  <label className="flex items-center gap-1.5 text-[10px] text-text-tertiary select-none cursor-pointer">
                    <input type="checkbox" checked={wtFromDefault} onChange={(e) => setWtFromDefault(e.target.checked)} disabled={wtBusy} className="accent-accent" />
                    branch from default {defaultRef ? `(${defaultRef})` : ''}
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={addWorktree}
                      disabled={wtBusy || !wtNewBranch.trim() || !wtPath.trim()}
                      className="flex-1 h-6 rounded-md bg-accent hover:bg-accent-hover text-accent-foreground text-[11px] font-semibold transition disabled:opacity-40 inline-flex items-center justify-center gap-1"
                    >
                      {wtBusy ? <RefreshCw size={10} className="animate-spin" /> : null}
                      {wtBusy ? 'Working' : 'New worktree'}
                    </button>
                    {wtBusy && wtJobId && (
                      <button type="button" onClick={stopWorktree} className="h-6 px-2 rounded-md text-[11px] text-danger border border-danger/30 hover:bg-danger/15 transition">Stop</button>
                    )}
                  </div>
                  {wtMsg && <div className="text-[10px] text-text-tertiary truncate" title={wtMsg}>{wtMsg}</div>}
                </div>
              </div>
            </div>

            {                         }
            <div className="flex items-center gap-1 border-b border-border-subtle">
              <ViewTab active={view === 'diff'} onClick={() => setView('diff')} icon={<Eye size={11} />}>
                Diff
              </ViewTab>
              <ViewTab active={view === 'hunks'} onClick={() => setView('hunks')} icon={<Layers size={11} />}>
                Hunks
              </ViewTab>
              <ViewTab
                active={view === 'blame'}
                onClick={() => {
                  if (activeFile) loadBlame(activeFile);
                  else setView('blame');
                }}
                icon={<GitMerge size={11} />}
              >
                Blame
              </ViewTab>
              <ViewTab active={view === 'apply'} onClick={() => setView('apply')} icon={<ClipboardPaste size={11} />}>
                Apply patch
              </ViewTab>
            </div>

            {view === 'diff' &&
              (diff ? (
                <div className="flex flex-col gap-1.5 animate-fade-in">
                  <div className="flex items-center gap-2 px-0.5">
                    <MicroLabel>Diff</MicroLabel>
                    <span className="text-[11px] font-mono text-text-tertiary truncate flex-1 min-w-0">
                      {activeFile || 'all changes'}
                    </span>
                    {diffStats && (
                      <span className="shrink-0 flex items-center gap-1.5 text-[10px] font-mono tabular-nums">
                        <span className="text-success">+{diffStats.add}</span>
                        <span className="text-danger">-{diffStats.del}</span>
                      </span>
                    )}
                  </div>
                  <pre className="text-[11px] bg-bg-base border border-border-subtle rounded-lg p-2.5 overflow-x-auto whitespace-pre max-h-72 font-mono leading-relaxed">
                    {diff.split('\n').map((line, i) => (
                      <div key={i} className={diffLineCls(line)}>
                        {line || ' '}
                      </div>
                    ))}
                  </pre>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2 py-6 text-center animate-fade-in">
                  <div className="h-10 w-10 rounded-xl bg-bg-elevated border border-border-subtle flex items-center justify-center">
                    <Eye size={16} className="text-text-tertiary" />
                  </div>
                  <p className="text-[12px] text-text-tertiary">
                    {activeFile ? 'No unstaged changes in this file.' : 'Pick a file under Changes to see its diff.'}
                  </p>
                  {fileCount > 0 && (
                    <Button variant="secondary" size="sm" onClick={() => loadDiff()}>
                      Show full diff
                    </Button>
                  )}
                </div>
              ))}

            {view === 'hunks' && (
              <div className="flex flex-col gap-2 max-h-96 overflow-y-auto">
                {fileHunks.length > 0 && (
                  <div className="sticky top-0 z-10 flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-panel/95 px-3 py-2 shadow-e1 backdrop-blur">
                    <span className="text-[11px] text-text-tertiary tabular-nums">
                      {selectedCount} selected
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={stageSelectedHunks}
                        disabled={busy || selectedCount === 0}
                        leftIcon={<Check size={10} />}
                      >
                        Stage selected
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={discardSelectedHunks}
                        disabled={busy || selectedCount === 0}
                        leftIcon={<Undo2 size={10} />}
                      >
                        Discard selected
                      </Button>
                    </div>
                  </div>
                )}
                {fileHunks.length === 0 && (
                  <div className="flex flex-col items-center gap-2 py-6 text-center animate-fade-in">
                    <div className="h-10 w-10 rounded-xl bg-bg-elevated border border-border-subtle flex items-center justify-center">
                      <Layers size={16} className="text-text-tertiary" />
                    </div>
                    <p className="text-[12px] text-text-tertiary">No unstaged hunks. The working tree matches the index.</p>
                  </div>
                )}
                {fileHunks.map((f) => (
                  <div key={f.path} className="rounded-xl border border-border-subtle bg-bg-panel animate-fade-in">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border-subtle">
                      <div className="flex items-center gap-1.5 text-xs font-mono text-text-primary truncate min-w-0">
                        <FileCode size={11} className="shrink-0 text-text-tertiary" />
                        <span className="truncate">{f.path}</span>
                      </div>
                      <button
                        onClick={() => loadBlame(f.path)}
                        className="h-6 px-2 shrink-0 rounded-md text-[10px] bg-bg-elevated hover:bg-bg-hover border border-border-subtle text-text-secondary hover:text-text-primary transition-colors flex items-center gap-1"
                        aria-label={`Blame ${f.path}`}
                      >
                        <GitMerge size={9} />
                        Blame
                      </button>
                    </div>
                    {f.hunks.map((h, i) => (
                      <div key={i} className="border-t border-border-subtle/40 first:border-t-0">
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-bg-elevated/40">
                          <label className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={!!selectedHunks[hunkKey(f.path, i)]}
                              onChange={(e) => toggleHunkSelection(f.path, i, e.target.checked)}
                              className="h-3 w-3 accent-accent shrink-0"
                              aria-label={`Select hunk ${i + 1} of ${f.path}`}
                            />
                            <code className="text-[10px] text-accent truncate min-w-0">{h.header}</code>
                          </label>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() => stageOne(f, i)}
                              disabled={busy}
                              className="h-6 px-2 rounded-md text-[10px] font-semibold bg-accent hover:bg-accent-hover disabled:opacity-40 text-accent-foreground transition-colors flex items-center gap-1"
                              aria-label={`Stage hunk ${i + 1} of ${f.path}`}
                            >
                              <Check size={9} />
                              Stage
                            </button>
                            <button
                              onClick={() => discardOne(f, i)}
                              disabled={busy}
                              className="h-6 px-2 rounded-md text-[10px] bg-bg-input hover:bg-danger/15 hover:text-danger text-text-tertiary border border-border-subtle disabled:opacity-40 transition-colors flex items-center gap-1"
                              aria-label={`Discard hunk ${i + 1} of ${f.path}`}
                            >
                              <Undo2 size={9} />
                              Discard
                            </button>
                          </div>
                        </div>
                        <pre className="text-[10px] font-mono px-2.5 py-1.5 overflow-x-auto whitespace-pre max-h-48 leading-relaxed">
                          {h.body.split('\n').map((line, k) => (
                            <div key={k} className={diffLineCls(line)}>
                              {line || ' '}
                            </div>
                          ))}
                        </pre>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}

            {view === 'blame' && (
              <div className="flex flex-col gap-1.5">
                {activeFile ? (
                  <div className="flex items-center gap-2 px-0.5">
                    <MicroLabel>Blame</MicroLabel>
                    <span className="text-[11px] font-mono text-text-tertiary truncate">{activeFile}</span>
                    {busy && <Loader2 size={11} className="animate-spin text-text-tertiary shrink-0" />}
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2 py-6 text-center animate-fade-in">
                    <div className="h-10 w-10 rounded-xl bg-bg-elevated border border-border-subtle flex items-center justify-center">
                      <GitMerge size={16} className="text-text-tertiary" />
                    </div>
                    <p className="text-[12px] text-text-tertiary">Select a file from Changes to view its blame.</p>
                  </div>
                )}
                {blame && (
                  <div className="rounded-lg border border-border-subtle bg-bg-base overflow-y-auto max-h-96 font-mono text-[11px]">
                    {blame.map((row, i) => {
                      const commitIdx = blameByCommit.get(row.sha) || 0;
                                                                                
                                                        
                      const bg = commitIdx % 2 === 0 ? 'bg-bg-base' : 'bg-bg-panel/40';
                      return (
                        <div key={i} className={`grid grid-cols-[40px_64px_120px_1fr] gap-2 px-2 leading-5 ${bg}`}>
                          <span className="text-text-muted text-right tabular-nums">{row.line}</span>
                          <code className="text-accent">{row.sha}</code>
                          <span className="text-text-tertiary truncate">{row.author}</span>
                          <span className="text-text-secondary truncate">{row.content}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {view === 'apply' && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 px-0.5">
                  <MicroLabel>Apply unified diff</MicroLabel>
                </div>
                <textarea
                  value={applyText}
                  onChange={(e) => setApplyText(e.target.value)}
                  rows={10}
                  placeholder={'Paste a unified diff (`git diff` output) here…\n\ndiff --git a/file.ts b/file.ts\n--- a/file.ts\n+++ b/file.ts\n@@ -1 +1 @@\n-old\n+new'}
                  className="w-full px-2.5 py-2 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-xs text-text-primary font-mono resize-none leading-relaxed transition-colors"
                />
                {applyMsg && (
                  <div
                    className={`flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] break-words animate-fade-in ${
                      applyMsg.startsWith('Patch applied')
                        ? 'border-success/30 bg-success/5 text-success'
                        : 'border-danger/40 bg-danger/10 text-danger'
                    }`}
                  >
                    {applyMsg.startsWith('Patch applied') ? (
                      <Check size={12} className="mt-0.5 shrink-0" />
                    ) : (
                      <AlertCircle size={12} className="mt-0.5 shrink-0" />
                    )}
                    <span className="flex-1 min-w-0 font-mono">{applyMsg}</span>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <p className="text-[11px] text-text-muted flex-1">
                    Dry-runs the patch first; nothing touches the tree unless it applies cleanly.
                  </p>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={applyPatchNow}
                    disabled={!applyText.trim()}
                    loading={busy}
                    leftIcon={<ClipboardPaste size={12} />}
                    className="shrink-0"
                  >
                    Apply
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function ViewTab({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`h-8 px-2.5 text-[10px] uppercase tracking-wider font-semibold transition-colors flex items-center gap-1.5 border-b-2 -mb-px ${
        active ? 'text-accent border-accent' : 'text-text-tertiary hover:text-text-primary border-transparent'
      }`}
    >
      {icon}
      {children}
    </button>
  );
}
