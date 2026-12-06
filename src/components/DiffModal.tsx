                                                                               
                                                                             
                                                                               
                           
import { useEffect, useRef, useState } from 'react';
import { GitCompare, FolderOpen, Columns, AlignLeft, GitBranch, Pencil, Check, AlertCircle, ClipboardPaste, Files, GitMerge } from 'lucide-react';
import { DiffEditor } from '@monaco-editor/react';
import { Modal, Button, Select } from './ui';
import { useSessions } from '../stores/sessions';
import { resolveSessionWorkspace } from '../lib/sessionWorkspaceGroups';
import { langForPath as langFor } from '../lib/lang';

interface Props {
  open: boolean;
  onClose: () => void;
}

type SourceMode = 'paste' | 'files' | 'git' | 'merge';

const MODES: Array<{ id: SourceMode; label: string; icon: typeof ClipboardPaste }> = [
  { id: 'paste', label: 'Paste text', icon: ClipboardPaste },
  { id: 'files', label: 'Two files', icon: Files },
  { id: 'git', label: 'Git ref', icon: GitBranch },
  { id: 'merge', label: '3-way merge', icon: GitMerge },
];

                                                                       
function MicroLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>
  );
}

const textareaCls =
  'w-full px-2.5 py-2 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-xs font-mono text-text-primary resize-none leading-relaxed transition-colors';

export function DiffModal({ open, onClose }: Props) {
  const { sessions, activeId } = useSessions();
  const session = sessions.find((s) => s.id === activeId);
  const workspace = resolveSessionWorkspace(session);
  const [original, setOriginal] = useState('');
  const [modified, setModified] = useState('');
  const [language, setLanguage] = useState('typescript');
  const [showEditor, setShowEditor] = useState(false);
  const [sourceMode, setSourceMode] = useState<SourceMode>('paste');
  const [sideBySide, setSideBySide] = useState(true);
  const [filePathA, setFilePathA] = useState<string | null>(null);
  const [filePathB, setFilePathB] = useState<string | null>(null);
  const [gitFilePath, setGitFilePath] = useState<string | null>(null);
  const [gitRef, setGitRef] = useState('HEAD');
  const [mergeBase, setMergeBase] = useState('');
  const [mergeOurs, setMergeOurs] = useState('');
  const [mergeTheirs, setMergeTheirs] = useState('');
  const [mergeBaseName, setMergeBaseName] = useState<string | null>(null);
  const [mergeOursName, setMergeOursName] = useState<string | null>(null);
  const [mergeTheirsName, setMergeTheirsName] = useState<string | null>(null);
  const [mergeConflicts, setMergeConflicts] = useState<number | null>(null);
  const [loadError, setLoadError] = useState('');
  const diffEditorRef = useRef<any>(null);

  useEffect(() => {
    if (!open) return;
    setLoadError('');
  }, [open]);

                                                                            
                                                        
  useEffect(() => {
    if (open) return;
    const ed = diffEditorRef.current;
    if (!ed) return;
    try {
      const m = ed.getModel?.();
      if (m) {
        m.original?.dispose?.();
        m.modified?.dispose?.();
      }
      ed.dispose?.();
    } catch {}
    diffEditorRef.current = null;
  }, [open]);

  function relativeToWorkspace(absPath: string): string {
    if (!workspace) return absPath;
    const norm = absPath.replace(/\\/g, '/');
    const ws = workspace.replace(/\\/g, '/').replace(/\/$/, '');
    if (norm.toLowerCase().startsWith(ws.toLowerCase() + '/')) {
      return norm.slice(ws.length + 1);
    }
    return absPath;
  }

  async function pickFile(slot: 'A' | 'B' | 'git' | 'base' | 'ours' | 'theirs') {
    setLoadError('');
    let res: Awaited<ReturnType<typeof window.api.attachment.pick>>;
    try {
      res = await window.api.attachment.pick();
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
      return;
    }
    if (!res || res.length === 0) return;
    const att = res[0];
    if (!att.text) {
      setLoadError(`${att.name}: not a text file`);
      return;
    }
    const text = att.text;
    const inferredLang = langFor(att.name);
    setLanguage(inferredLang);
    if (slot === 'A') {
      setFilePathA(att.name);
      setOriginal(text);
    } else if (slot === 'B') {
      setFilePathB(att.name);
      setModified(text);
    } else if (slot === 'base') {
      setMergeBaseName(att.name);
      setMergeBase(text);
    } else if (slot === 'ours') {
      setMergeOursName(att.name);
      setMergeOurs(text);
    } else if (slot === 'theirs') {
      setMergeTheirsName(att.name);
      setMergeTheirs(text);
    } else {
                                                                                    
      const rel = att.path ? relativeToWorkspace(att.path) : att.name;
      if (att.path && workspace && rel === att.path) {
        setLoadError(`File ${att.name} is outside the workspace. Pick a file under ${workspace}.`);
        return;
      }
      setGitFilePath(rel);
      setModified(text);
    }
  }

  async function loadGitDiff() {
    setLoadError('');
    if (!workspace) {
      setLoadError('Open a workspace first.');
      return;
    }
    if (!gitFilePath) {
      setLoadError('Pick the file you want to compare against git.');
      return;
    }
    const r = await window.api.git.show(workspace, gitRef, gitFilePath);
    if (!r.ok) {
      setLoadError(r.error || 'git show failed');
      return;
    }
    setOriginal(r.content);
    setMergeConflicts(null);
    setShowEditor(true);
  }

  async function runThreeWayMerge() {
    setLoadError('');
    setMergeConflicts(null);
    if (!workspace) {
      setLoadError('Open a workspace first.');
      return;
    }
    if (!mergeBase.trim() || !mergeOurs.trim() || !mergeTheirs.trim()) {
      setLoadError('Provide base, ours, and theirs content before merging.');
      return;
    }
    const r = await window.api.git.mergeFile(workspace, {
      base: mergeBase,
      ours: mergeOurs,
      theirs: mergeTheirs,
    });
    if (!r.ok) {
      setLoadError(r.error || 'merge-file failed');
      return;
    }
    setOriginal(mergeOurs);
    setModified(r.content);
    setMergeConflicts(r.conflicts ?? 0);
    setShowEditor(true);
  }

                                                                          
                                                                       
                                                                        
                                          
  function backToInputs() {
    setShowEditor(false);
    setLoadError('');
  }

  function clearAll() {
    setOriginal('');
    setModified('');
    setFilePathA(null);
    setFilePathB(null);
    setGitFilePath(null);
    setMergeBase('');
    setMergeOurs('');
    setMergeTheirs('');
    setMergeBaseName(null);
    setMergeOursName(null);
    setMergeTheirsName(null);
    setMergeConflicts(null);
    setLoadError('');
  }

  function compare() {
    if (!original && !modified) {
      setLoadError('Need at least one side to compare.');
      return;
    }
    setMergeConflicts(null);
    setShowEditor(true);
  }

  const pickBtnCls = (picked: boolean) =>
    `w-full h-9 px-3 rounded-md border transition-colors text-xs flex items-center gap-1.5 min-w-0 ${
      picked
        ? 'bg-bg-input border-accent/40 text-text-primary'
        : 'bg-bg-input border-border-subtle hover:border-accent text-text-secondary'
    }`;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Diff viewer"
      icon={<GitCompare size={15} className="text-accent" />}
      size="lg"
    >
      <div className="flex flex-col gap-4">
        {!showEditor ? (
          <>
            {                                        }
            <div className="flex flex-col gap-1.5">
              <MicroLabel>Source</MicroLabel>
              <div className="flex flex-wrap gap-1.5">
                {MODES.map((m) => {
                  const on = sourceMode === m.id;
                  return (
                    <button
                      key={m.id}
                      onClick={() => {
                        setSourceMode(m.id);
                        setLoadError('');
                      }}
                      aria-pressed={on}
                      className={`h-8 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                        on
                          ? 'border-accent/60 bg-accent/10 text-text-primary'
                          : 'border-border-subtle bg-bg-elevated text-text-secondary hover:text-text-primary hover:border-border'
                      }`}
                    >
                      <m.icon size={12} className={on ? 'text-accent' : ''} />
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {sourceMode === 'paste' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5">
                  <MicroLabel>Original</MicroLabel>
                  <textarea
                    value={original}
                    onChange={(e) => setOriginal(e.target.value)}
                    rows={10}
                    className={textareaCls}
                    placeholder="Paste original text…"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <MicroLabel>Modified</MicroLabel>
                  <textarea
                    value={modified}
                    onChange={(e) => setModified(e.target.value)}
                    rows={10}
                    className={textareaCls}
                    placeholder="Paste modified text…"
                  />
                </label>
              </div>
            )}

            {sourceMode === 'files' && (
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <MicroLabel>Original file</MicroLabel>
                  <button onClick={() => pickFile('A')} className={pickBtnCls(!!filePathA)}>
                    {filePathA ? <Check size={11} className="text-accent shrink-0" /> : <FolderOpen size={11} className="shrink-0" />}
                    <span className="truncate font-mono">{filePathA || 'Pick file…'}</span>
                  </button>
                  {original && <span className="text-[10px] text-text-muted tabular-nums">{original.length.toLocaleString()} chars loaded</span>}
                </div>
                <div className="flex flex-col gap-1.5">
                  <MicroLabel>Modified file</MicroLabel>
                  <button onClick={() => pickFile('B')} className={pickBtnCls(!!filePathB)}>
                    {filePathB ? <Check size={11} className="text-accent shrink-0" /> : <FolderOpen size={11} className="shrink-0" />}
                    <span className="truncate font-mono">{filePathB || 'Pick file…'}</span>
                  </button>
                  {modified && <span className="text-[10px] text-text-muted tabular-nums">{modified.length.toLocaleString()} chars loaded</span>}
                </div>
              </div>
            )}

            {sourceMode === 'git' && (
              <div className="flex flex-col gap-2">
                <p className="text-[11px] text-text-tertiary leading-relaxed">
                  Compares a working-tree file against a git ref. Workspace:{' '}
                  <code className="bg-bg-input px-1 rounded font-mono">{workspace || '(none)'}</code>
                </p>
                <div className="grid grid-cols-[1fr_140px_auto] gap-2 items-end">
                  <div className="flex flex-col gap-1.5 min-w-0">
                    <MicroLabel>File (workspace-relative)</MicroLabel>
                    <button onClick={() => pickFile('git')} className={pickBtnCls(!!gitFilePath)}>
                      {gitFilePath ? <Check size={11} className="text-accent shrink-0" /> : <FolderOpen size={11} className="shrink-0" />}
                      <span className="truncate font-mono">{gitFilePath || 'Pick file…'}</span>
                    </button>
                  </div>
                  <label className="flex flex-col gap-1.5">
                    <MicroLabel>Ref</MicroLabel>
                    <input
                      value={gitRef}
                      onChange={(e) => setGitRef(e.target.value)}
                      placeholder="HEAD"
                      className="w-full h-9 px-2.5 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-xs font-mono text-text-primary transition-colors"
                    />
                  </label>
                  <Button
                    variant="primary"
                    size="md"
                    onClick={loadGitDiff}
                    disabled={!workspace || !gitFilePath}
                    leftIcon={<GitBranch size={11} />}
                  >
                    Load
                  </Button>
                </div>
              </div>
            )}

            {sourceMode === 'merge' && (
              <div className="flex flex-col gap-3">
                <p className="text-[11px] text-text-tertiary leading-relaxed">
                  Runs git's three-way merge-file algorithm and opens the merged result against
                  "ours". Workspace: <code className="bg-bg-input px-1 rounded font-mono">{workspace || '(none)'}</code>
                </p>
                <div className="grid grid-cols-3 gap-3">
                  <div className="flex flex-col gap-1.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <MicroLabel>Base</MicroLabel>
                      <button onClick={() => pickFile('base')} className="text-[10px] text-accent hover:text-accent-hover">
                        Pick file
                      </button>
                    </div>
                    <textarea
                      value={mergeBase}
                      onChange={(e) => setMergeBase(e.target.value)}
                      rows={8}
                      className={textareaCls}
                      placeholder={mergeBaseName || 'Common ancestor text...'}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <MicroLabel>Ours</MicroLabel>
                      <button onClick={() => pickFile('ours')} className="text-[10px] text-accent hover:text-accent-hover">
                        Pick file
                      </button>
                    </div>
                    <textarea
                      value={mergeOurs}
                      onChange={(e) => setMergeOurs(e.target.value)}
                      rows={8}
                      className={textareaCls}
                      placeholder={mergeOursName || 'Current branch text...'}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <MicroLabel>Theirs</MicroLabel>
                      <button onClick={() => pickFile('theirs')} className="text-[10px] text-accent hover:text-accent-hover">
                        Pick file
                      </button>
                    </div>
                    <textarea
                      value={mergeTheirs}
                      onChange={(e) => setMergeTheirs(e.target.value)}
                      rows={8}
                      className={textareaCls}
                      placeholder={mergeTheirsName || 'Incoming branch text...'}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-end pt-1 border-t border-border-subtle">
                  <Button
                    variant="primary"
                    size="md"
                    onClick={runThreeWayMerge}
                    disabled={!workspace || !mergeBase.trim() || !mergeOurs.trim() || !mergeTheirs.trim()}
                    leftIcon={<GitMerge size={13} />}
                  >
                    Merge
                  </Button>
                </div>
              </div>
            )}

            {loadError && (
              <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 text-danger text-xs px-3 py-2 break-words animate-fade-in">
                <AlertCircle size={13} className="mt-0.5 shrink-0" />
                <span className="flex-1 min-w-0">{loadError}</span>
              </div>
            )}

            {sourceMode !== 'merge' && (
              <div className="flex items-center gap-2 pt-1 border-t border-border-subtle">
                <label className="flex items-center gap-2 mt-2">
                  <span className="text-[11px] text-text-tertiary">Language</span>
                  <div className="w-40">
                    <Select
                      size="sm"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      aria-label="Language"
                    >
                      {['typescript', 'javascript', 'python', 'json', 'markdown', 'plaintext', 'go', 'rust', 'java', 'cpp'].map(
                        (l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ),
                      )}
                    </Select>
                  </div>
                </label>
                <div className="flex-1" />
                {(original || modified) && (
                  <Button variant="ghost" size="md" onClick={clearAll} className="mt-2">
                    Clear
                  </Button>
                )}
                <Button
                  variant="primary"
                  size="md"
                  onClick={compare}
                  disabled={!original && !modified}
                  className="mt-2"
                  leftIcon={<GitCompare size={13} />}
                >
                  Compare
                </Button>
              </div>
            )}
          </>
        ) : (
          <div className="animate-fade-in">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="text-[11px] text-text-tertiary font-mono truncate min-w-0">
                {mergeConflicts !== null
                  ? `3-way merge result (${mergeOursName || 'ours'} -> merged)`
                  : gitFilePath
                  ? `${gitRef}:${gitFilePath} → working tree`
                  : filePathA && filePathB
                  ? `${filePathA} → ${filePathB}`
                  : 'pasted text'}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {mergeConflicts !== null && (
                  <span
                    className={`h-7 px-2 rounded-md border text-[11px] font-semibold inline-flex items-center ${
                      mergeConflicts === 0
                        ? 'border-success/30 bg-success/10 text-success'
                        : 'border-warn/40 bg-warn/10 text-warn'
                    }`}
                  >
                    {mergeConflicts === 0 ? 'Clean merge' : `${mergeConflicts} conflict${mergeConflicts === 1 ? '' : 's'}`}
                  </span>
                )}
                <button
                  onClick={() => setSideBySide((v) => !v)}
                  className="h-7 px-2 rounded-md bg-bg-elevated border border-border-subtle text-[11px] text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors flex items-center gap-1"
                  title="Toggle side-by-side / inline"
                  aria-pressed={sideBySide}
                >
                  {sideBySide ? <Columns size={11} /> : <AlignLeft size={11} />}
                  {sideBySide ? 'Side by side' : 'Inline'}
                </button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={backToInputs}
                  title="Back to inputs (keeps the text)"
                  leftIcon={<Pencil size={11} />}
                >
                  Edit inputs
                </Button>
              </div>
            </div>
            <div className="h-[60vh] rounded-xl overflow-hidden border border-border-subtle shadow-e1">
              <DiffEditor
                original={original}
                modified={modified}
                language={language}
                theme="cab-dark"
                beforeMount={(monaco) => {
                                                                         
                                                                           
                                                                             
                                                                               
                                               
                  monaco.editor.defineTheme('cab-dark', {
                    base: 'vs-dark',
                    inherit: true,
                    rules: [
                      { token: '', foreground: 'e8e2d6', background: '16140f' },
                      { token: 'comment', foreground: '7d7464', fontStyle: 'italic' },
                      { token: 'keyword', foreground: 'cc785c' },
                      { token: 'string', foreground: 'a3b58a' },
                      { token: 'number', foreground: 'd6a24e' },
                      { token: 'type', foreground: 'd0a98f' },
                      { token: 'function', foreground: 'e6c07b' },
                      { token: 'variable', foreground: 'e8e2d6' },
                    ],
                    colors: {
                      'editor.background': '#141416',
                      'editor.foreground': '#e6e6e8',
                      'editorLineNumber.foreground': '#55555c',
                      'editorLineNumber.activeForeground': '#b4b4ba',
                      'editorCursor.foreground': '#cc785c',
                      'editor.selectionBackground': '#cc785c44',
                      'editor.inactiveSelectionBackground': '#cc785c22',
                      'editor.lineHighlightBackground': '#1d1d2059',
                      'editorIndentGuide.background1': '#28282c',
                      'editorIndentGuide.activeBackground1': '#3a3a40',
                      'editorWhitespace.foreground': '#2e2e34',
                      'editorGutter.background': '#141416',
                      'editorWidget.background': '#1d1d20',
                      'editorWidget.border': '#2e2e34',
                      'editorSuggestWidget.background': '#252528',
                      'editorSuggestWidget.selectedBackground': '#cc785c33',
                      'minimap.background': '#111113',
                      'scrollbarSlider.background': '#2e2e3480',
                      'scrollbarSlider.hoverBackground': '#3a3a40',
                    },
                  });
                }}
                onMount={(editor) => {
                  diffEditorRef.current = editor;
                }}
                options={{
                  readOnly: false,
                  renderSideBySide: sideBySide,
                  fontFamily: 'JetBrains Mono, Consolas, monospace',
                  fontSize: 12,
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                  automaticLayout: true,
                  diffWordWrap: 'on',
                  ignoreTrimWhitespace: false,
                }}
              />
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
