import { useEffect, useState } from 'react';
import {
  FolderTree,
  Folder as FolderIcon,
  FolderPlus,
  FolderInput,
  Plus,
  Edit3,
  Trash2,
  MessageSquare,
  ChevronRight,
  ChevronDown,
  Globe,
  Home,
  Palette,
  Loader2,
  AlertCircle,
  GripVertical,
  Check,
  Inbox,
} from 'lucide-react';
import { Modal, Button } from './ui';
import { useSessions } from '../stores/sessions';
import { usePrompt } from '../lib/useNativePrompt';
import type { Project, Folder } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

                                                                            
                                                                              
                                                                             
                                                                          
                                                                         
const PROJECT_COLORS = ['#cc785c', '#d6a24e', '#7fa663', '#5f9e93', '#6b8cae', '#a07ba6', '#cf6450', '#8a8175'];
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

                                                                             
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

                                                                                
function CountChip({ n, title }: { n: number; title?: string }) {
  return (
    <span
      title={title}
      className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums shrink-0"
    >
      {n}
    </span>
  );
}

                                                                                
function ProjectGlyph({ color }: { color?: string }) {
  if (color && HEX_RE.test(color)) {
    return (
      <span
        className="h-7 w-7 rounded-lg border flex items-center justify-center shrink-0"
        style={{ backgroundColor: `${color}24`, borderColor: `${color}55`, color }}
        aria-hidden="true"
      >
        <FolderTree size={13} />
      </span>
    );
  }
  return (
    <span
      className="h-7 w-7 rounded-lg border bg-accent/15 border-accent/30 text-accent flex items-center justify-center shrink-0"
      aria-hidden="true"
    >
      <FolderTree size={13} />
    </span>
  );
}

function plural(n: number, noun: string) {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

                                                                             
                                                                          
function hostOf(url?: string): string | null {
  if (!url) return null;
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
}

   
                                                                             
                                                                        
                                                                            
                   
  
                                                                              
                                                                          
                                                                           
                                                      
   
export function ProjectsModal({ open, onClose }: Props) {
  const sessions = useSessions((s) => s.sessions);
  const activeId = useSessions((s) => s.activeId);
  const updateSession = useSessions((s) => s.updateSession);
  const setActive = useSessions((s) => s.setActive);
  const ask = usePrompt();
  const [projects, setProjects] = useState<Project[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
                                                          
  const [colorPickerFor, setColorPickerFor] = useState<string | null>(null);
                                                                     
  const [dropHover, setDropHover] = useState<string | null>(null);

  async function refresh() {
    try {
      const d = await window.api.projects.list();
      setProjects(d.projects);
      setFolders(d.folders);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    if (open) {
      setColorPickerFor(null);
      setDropHover(null);
      refresh();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const off = window.api.projects.onChanged(refresh);
    return () => off();
  }, [open]);

                                                                                
                                                                              
                                                        
  async function runMutation<T extends { ok: boolean; error?: string }>(
    fallback: string,
    run: () => Promise<T>,
  ): Promise<T | null> {
    let failure: string | null = null;
    let res: T | null = null;
    try {
      res = await run();
      if (!res.ok) failure = res.error || fallback;
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e);
    }
    await refresh();
    if (failure) setErr(failure);
    return res;
  }

  async function newProject() {
    const name = await ask.prompt('Project name', { title: 'New project', okLabel: 'Create' });
    if (!name?.trim()) return;
    const r = await runMutation('Could not create the project.', () => window.api.projects.create(name.trim()));
    if (r?.ok && r.id) {
      const id = r.id;
      setExpanded((prev) => {
        const next = new Set(prev);
        next.add(id);
        return next;
      });
    }
  }

  async function newFolder(projectId: string) {
    const name = await ask.prompt('Folder name', { title: 'New folder', okLabel: 'Create' });
    if (!name?.trim()) return;
    await runMutation('Could not create the folder.', () => window.api.folders.create(projectId, name.trim()));
  }

  async function renameProject(p: Project) {
    const name = await ask.prompt('Rename project', { title: 'Rename', defaultValue: p.name, okLabel: 'Save' });
    if (!name?.trim()) return;
    await runMutation('Rename failed.', () => window.api.projects.update(p.id, { name: name.trim() }));
  }

  async function setColor(p: Project, color: string) {
    setColorPickerFor(null);
    await runMutation('Could not save the color.', () => window.api.projects.update(p.id, { color }));
  }

  async function setHomepage(p: Project) {
    const url = await ask.prompt('Project homepage URL (opens in the browser pane when project is selected)', {
      title: 'Set homepage',
      placeholder: 'https://github.com/yourorg/yourproject',
      defaultValue: p.homepageUrl || '',
      okLabel: 'Save',
    });
    if (url === null) return;
    await runMutation('Could not save the homepage.', () => window.api.projects.update(p.id, { homepageUrl: url.trim() }));
  }

  async function setWorkspace(p: Project) {
    const dir = await window.api.workspace.pick();
    if (!dir) return;
    await runMutation('Could not save the workspace folder.', () => window.api.projects.update(p.id, { workspaceDir: dir }));
  }

  function openProjectHomepage(p: Project) {
    if (!p.homepageUrl) return;
                                                                             
    window.dispatchEvent(new CustomEvent('cab:navigate-browser', { detail: p.homepageUrl }));
    onClose();
  }

  async function renameFolder(f: Folder) {
    const name = await ask.prompt('Rename folder', { title: 'Rename', defaultValue: f.name, okLabel: 'Save' });
    if (!name?.trim()) return;
    await runMutation('Rename failed.', () => window.api.folders.update(f.id, { name: name.trim() }));
  }

  async function deleteProject(p: Project) {
    const ok = await ask.confirm(`Delete project "${p.name}"? Its folders are removed, sessions move back to unfiled.`, {
      okLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    await runMutation('Delete failed.', () => window.api.projects.delete(p.id));
  }

  async function deleteFolder(f: Folder) {
    const ok = await ask.confirm(`Delete folder "${f.name}"? Sessions inside move back to project root.`, {
      okLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    await runMutation('Delete failed.', () => window.api.folders.delete(f.id));
  }

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function sessionsIn(projectId: string | null, folderId: string | null) {
    return sessions.filter((s) => !s.isArchived && (s.projectId || null) === projectId && (s.folderId || null) === folderId);
  }

                                                                               
                                                                               
                                                                         

  function allowDrop(e: React.DragEvent, key: string, stop = false) {
    if (!e.dataTransfer.types.includes('application/x-cab-session')) return;
    e.preventDefault();
    if (stop) e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    setDropHover((cur) => (cur === key ? cur : key));
  }

  function leaveDrop(e: React.DragEvent, key: string) {
                                                                
    if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) return;
    setDropHover((cur) => (cur === key ? null : cur));
  }

  function handleSessionDrop(e: React.DragEvent, projectId: string | null, folderId: string | null) {
    e.preventDefault();
    setDropHover(null);
    const id = e.dataTransfer.getData('application/x-cab-session');
    if (!id) return;
    updateSession(id, { projectId, folderId });
                              
    if (projectId) {
      setExpanded((prev) => {
        const next = new Set(prev);
        next.add(projectId);
        return next;
      });
    }
  }

  const unfiled = sessions.filter((s) => !s.isArchived && !s.projectId);

  const actionBtn =
    'h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors';
  const rowBtn =
    'h-6 w-6 rounded flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors opacity-0 group-hover/folder:opacity-100 focus-visible:opacity-100';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Projects"
      icon={<FolderTree size={15} className="text-accent" />}
      size="lg"
      footer={
        <Button variant="primary" size="sm" onClick={newProject} leftIcon={<Plus size={13} />}>
          New project
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {err && (
          <div className="rounded-lg border border-danger/40 bg-danger/10 text-danger text-xs px-3 py-2 break-words flex items-start gap-2">
            <AlertCircle size={13} className="mt-0.5 shrink-0" />
            {err}
          </div>
        )}

        <p className="text-[12px] text-text-tertiary leading-relaxed">
          Projects group related sessions, with optional folders inside. Drag any session row below to move it between
          projects, folders, and Unfiled. Click a session to jump to it.
        </p>

        {!loaded ? (
          <div className="flex items-center justify-center gap-2 py-10 text-text-tertiary text-xs">
            <Loader2 size={14} className="animate-spin" /> Loading projects…
          </div>
        ) : (
          <>
            {projects.length === 0 ? (
                                         
              <div className="flex flex-col items-center gap-2.5 py-8 px-4 text-center rounded-xl border border-dashed border-border">
                <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
                  <FolderTree size={20} className="text-accent" />
                </div>
                <p className="text-sm font-medium text-text-primary">No projects yet</p>
                <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
                  A project groups related sessions and can hold folders, a color, and a homepage. Sessions stay in
                  Unfiled until you file them.
                </p>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={newProject}
                  leftIcon={<Plus size={13} />}
                  className="mt-1"
                >
                  Create your first project
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 px-0.5">
                  <MicroLabel>Projects</MicroLabel>
                  <CountChip n={projects.length} />
                </div>

                {projects.map((p) => {
                  const projectFolders = folders.filter((f) => f.projectId === p.id);
                  const rootSessions = sessionsIn(p.id, null);
                  const totalSessions = sessions.filter((s) => !s.isArchived && s.projectId === p.id).length;
                  const isOpen = expanded.has(p.id);
                  const isDropTarget = dropHover === `p:${p.id}`;
                  const host = hostOf(p.homepageUrl);
                  return (
                    <div
                      key={p.id}
                      onDragOver={(e) => allowDrop(e, `p:${p.id}`)}
                      onDragLeave={(e) => leaveDrop(e, `p:${p.id}`)}
                      onDrop={(e) => handleSessionDrop(e, p.id, null)}
                      className={`rounded-xl border transition-all animate-fade-in ${
                        isDropTarget
                          ? 'border-accent/60 bg-accent/5 shadow-e1'
                          : 'border-border-subtle bg-bg-panel hover:border-border hover:shadow-e1'
                      }`}
                    >
                      {                                                             }
                      <div
                        className="group flex items-center gap-2 px-2.5 py-2 cursor-pointer select-none"
                        onClick={() => toggle(p.id)}
                      >
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            toggle(p.id);
                          }}
                          aria-expanded={isOpen}
                          aria-label={isOpen ? `Collapse ${p.name}` : `Expand ${p.name}`}
                          className="h-5 w-5 -ml-0.5 rounded flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors shrink-0"
                        >
                          {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                        </button>
                        <ProjectGlyph color={p.color} />
                        <div className="flex-1 min-w-0">
                          <div className="text-[13px] font-semibold text-text-primary truncate leading-tight">{p.name}</div>
                          <div className="text-[10px] text-text-muted truncate mt-0.5">
                            {plural(projectFolders.length, 'folder')} · {plural(totalSessions, 'session')}
                            {host && (
                              <>
                                {' · '}
                                <span className="text-text-tertiary">{host}</span>
                              </>
                            )}
                            {p.workspaceDir && (
                              <>
                                {' · '}
                                <span
                                  className="text-text-tertiary inline-flex items-center gap-0.5 align-middle"
                                  title={p.workspaceDir}
                                >
                                  <FolderIcon size={9} className="shrink-0" aria-hidden="true" />
                                  {p.workspaceDir.split(/[\\/]/).filter(Boolean).pop()}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0 opacity-60 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                          {p.homepageUrl && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                openProjectHomepage(p);
                              }}
                              title={`Open ${p.homepageUrl} in the browser pane`}
                              aria-label={`Open homepage of ${p.name} in the browser pane`}
                              className="h-7 w-7 rounded-md flex items-center justify-center text-accent hover:bg-bg-hover transition-colors"
                            >
                              <Home size={13} />
                            </button>
                          )}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setColorPickerFor((cur) => (cur === p.id ? null : p.id));
                            }}
                            title="Project color"
                            aria-label={`Choose a color for ${p.name}`}
                            aria-expanded={colorPickerFor === p.id}
                            className={actionBtn}
                          >
                            <Palette size={13} />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setHomepage(p);
                            }}
                            title="Set homepage URL"
                            aria-label={`Set homepage URL for ${p.name}`}
                            className={actionBtn}
                          >
                            <Globe size={13} />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setWorkspace(p);
                            }}
                            title="Set workspace folder"
                            aria-label={`Set workspace folder for ${p.name}`}
                            className={actionBtn}
                          >
                            <FolderInput size={13} />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              newFolder(p.id);
                            }}
                            title="New folder"
                            aria-label={`New folder in ${p.name}`}
                            className={actionBtn}
                          >
                            <FolderPlus size={13} />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              renameProject(p);
                            }}
                            title="Rename project"
                            aria-label={`Rename ${p.name}`}
                            className={actionBtn}
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteProject(p);
                            }}
                            title="Delete project"
                            aria-label={`Delete ${p.name}`}
                            className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {                           }
                      {colorPickerFor === p.id && (
                        <div className="px-2.5 pb-2.5 pt-0.5 flex items-center gap-1.5 animate-fade-in">
                          <span className="text-[10px] text-text-muted mr-0.5">Color</span>
                          <button
                            onClick={() => setColor(p, '')}
                            title="No color"
                            aria-label={`Clear color of ${p.name}`}
                            className="h-5 w-5 rounded-full border border-dashed border-text-muted hover:border-text-primary text-text-secondary flex items-center justify-center transition-colors"
                          >
                            {!p.color && <Check size={10} strokeWidth={3} />}
                          </button>
                          {PROJECT_COLORS.map((c) => (
                            <button
                              key={c}
                              onClick={() => setColor(p, c)}
                              title={c}
                              aria-label={`Set color of ${p.name} to ${c}`}
                              className="h-5 w-5 rounded-full border border-border flex items-center justify-center hover:scale-110 transition-transform"
                              style={{ backgroundColor: c }}
                            >
                              {p.color === c && <Check size={11} color="#ffffff" strokeWidth={3} />}
                            </button>
                          ))}
                        </div>
                      )}

                      {isOpen && (
                        <div className="border-t border-border-subtle px-2 py-1.5 pl-7 flex flex-col gap-1">
                          {projectFolders.map((f) => {
                            const folderSessions = sessionsIn(p.id, f.id);
                            const folderDrop = dropHover === `f:${f.id}`;
                            return (
                              <div
                                key={f.id}
                                onDragOver={(e) => allowDrop(e, `f:${f.id}`, true)}
                                onDragLeave={(e) => leaveDrop(e, `f:${f.id}`)}
                                onDrop={(e) => {
                                  e.stopPropagation();
                                  handleSessionDrop(e, p.id, f.id);
                                }}
                                className={`rounded-lg border transition-colors ${
                                  folderDrop ? 'border-accent/60 bg-accent/10' : 'border-border-subtle/60 bg-bg-base/40'
                                }`}
                              >
                                <div className="group/folder flex items-center gap-1.5 px-2 py-1.5">
                                  <FolderIcon size={11} className="text-text-tertiary shrink-0" />
                                  <span className="text-xs text-text-secondary flex-1 truncate">{f.name}</span>
                                  <CountChip n={folderSessions.length} title={plural(folderSessions.length, 'session')} />
                                  <button
                                    onClick={() => renameFolder(f)}
                                    title="Rename folder"
                                    aria-label={`Rename folder ${f.name}`}
                                    className={rowBtn}
                                  >
                                    <Edit3 size={11} />
                                  </button>
                                  <button
                                    onClick={() => deleteFolder(f)}
                                    title="Delete folder"
                                    aria-label={`Delete folder ${f.name}`}
                                    className="h-6 w-6 rounded flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors opacity-0 group-hover/folder:opacity-100 focus-visible:opacity-100"
                                  >
                                    <Trash2 size={11} />
                                  </button>
                                </div>
                                {folderSessions.length > 0 && (
                                  <div className="pl-5 pr-1.5 pb-1.5 flex flex-col gap-0.5">
                                    {folderSessions.map((s) => (
                                      <SessionRow
                                        key={s.id}
                                        id={s.id}
                                        title={s.title}
                                        isActive={s.id === activeId}
                                        onOpen={() => {
                                          setActive(s.id);
                                          onClose();
                                        }}
                                      />
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                          {rootSessions.map((s) => (
                            <SessionRow
                              key={s.id}
                              id={s.id}
                              title={s.title}
                              isActive={s.id === activeId}
                              onOpen={() => {
                                setActive(s.id);
                                onClose();
                              }}
                            />
                          ))}
                          {projectFolders.length === 0 && rootSessions.length === 0 && (
                            <div className="text-[10px] text-text-muted italic px-2 py-1.5">
                              Nothing in here yet. Drag a session row in, or add a folder.
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {                                                                           }
            <div
              onDragOver={(e) => allowDrop(e, 'unfiled')}
              onDragLeave={(e) => leaveDrop(e, 'unfiled')}
              onDrop={(e) => handleSessionDrop(e, null, null)}
              className={`rounded-xl border border-dashed transition-colors ${
                dropHover === 'unfiled' ? 'border-accent/60 bg-accent/5' : 'border-border bg-bg-panel/50'
              }`}
            >
              <div className="flex items-center gap-2 px-2.5 py-2">
                <span className="h-7 w-7 rounded-lg border border-dashed border-border text-text-muted flex items-center justify-center shrink-0">
                  <Inbox size={13} />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] font-medium text-text-secondary leading-tight">Unfiled</div>
                  <div className="text-[10px] text-text-muted mt-0.5">
                    Sessions outside any project. Drop one here to remove it from its project.
                  </div>
                </div>
                <CountChip n={unfiled.length} title={plural(unfiled.length, 'unfiled session')} />
              </div>
              {unfiled.length > 0 ? (
                <div className="pl-9 pr-2 pb-2 flex flex-col gap-0.5">
                  {unfiled.slice(0, 12).map((s) => (
                    <SessionRow
                      key={s.id}
                      id={s.id}
                      title={s.title}
                      isActive={s.id === activeId}
                      onOpen={() => {
                        setActive(s.id);
                        onClose();
                      }}
                    />
                  ))}
                  {unfiled.length > 12 && (
                    <div className="text-[10px] text-text-muted px-2 py-0.5">+{unfiled.length - 12} more not shown</div>
                  )}
                </div>
              ) : (
                <div className="px-2.5 pb-2 text-[10px] text-text-muted italic">Everything is filed away.</div>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

                                                                           
                                                                                 
function SessionRow({
  id,
  title,
  isActive,
  onOpen,
}: {
  id: string;
  title: string;
  isActive: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('application/x-cab-session', id);
        e.dataTransfer.setData('text/plain', title);
      }}
      onClick={onOpen}
      title="Click to open. Drag onto a project, folder, or Unfiled to move."
      className={`group/session w-full flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] text-left transition-colors cursor-grab active:cursor-grabbing ${
        isActive ? 'bg-bg-hover text-text-primary' : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
      }`}
    >
      <GripVertical
        size={10}
        className="shrink-0 -ml-0.5 opacity-0 group-hover/session:opacity-60 transition-opacity"
        aria-hidden="true"
      />
      <MessageSquare size={10} className={`shrink-0 ${isActive ? 'text-accent' : ''}`} />
      <span className="truncate flex-1">{title}</span>
      {isActive && <span className="shrink-0 text-[9px] uppercase tracking-wider text-accent font-semibold">Active</span>}
    </button>
  );
}
