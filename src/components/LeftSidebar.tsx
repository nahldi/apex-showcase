   
                                                 
                                                                          
                                                                            
                                                                               
                                                                             
                                                                             
  
                                                                            
                                                                                
                                                                       
   
import { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  ChevronDown,
  Plus,
  Pin,
  Trash2,
  Edit3,
  FolderTree,
  Layers,
  ArrowDownAZ,
  GripVertical,
  FolderInput,
  FolderGit2,
} from 'lucide-react';
import { useSessions, stateSessionsChurnEqual } from '../stores/sessions';
import { groupSessionsByWorkspaceDir } from '../lib/sessionWorkspaceGroups';
import { usePrompt } from '../lib/useNativePrompt';
import { ContextMenu } from './ContextMenu';
import { Tooltip } from './Tooltip';
import { focusRing } from './ui/cn';
import { StateOrb } from './ui';
import type { Project } from '../types';

const SESSION_DND_MIME = 'application/x-cab-session';

export function LeftSidebar() {
  const ask = usePrompt();
  const {
    sessions,
    activeId,
    setActive,
    streamingSessions,
    sessionGroups,
    createSessionGroup,
    renameSessionGroup,
    deleteSessionGroup,
    assignSessionToGroup,
    setSessionGroupCollapsed,
    pinSession,
    archiveSession,
    deleteSession,
    projectOrder,
    projectSort,
    setProjectOrder,
    setProjectSort,
    groupSessionsByWorkspace,
    workspaceGroupCollapsed,
    setWorkspaceGroupCollapsed,
  } = useSessions((s) => s, stateSessionsChurnEqual);

                                                                                 
  const [projects, setProjects] = useState<Project[]>([]);
  useEffect(() => {
    let cancel = false;
    async function refresh() {
      const d = await window.api.projects.list();
      if (cancel) return;
      setProjects(d.projects || []);
    }
    refresh();
    const off = window.api.projects.onChanged(refresh);
    return () => {
      cancel = true;
      off();
    };
  }, []);

                                
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editGroupValue, setEditGroupValue] = useState('');
                                                                                
  const [dropGroupId, setDropGroupId] = useState<string | null>(null);
  const [ungroupHot, setUngroupHot] = useState(false);
                             
  const [dragProjectId, setDragProjectId] = useState<string | null>(null);
  const [overProjectId, setOverProjectId] = useState<string | null>(null);

  const byId = new Map(sessions.map((s) => [s.id, s]));

  function startGroupRename(id: string, current: string) {
    setEditingGroupId(id);
    setEditGroupValue(current);
  }
  function commitGroupRename() {
    if (editingGroupId && editGroupValue.trim()) renameSessionGroup(editingGroupId, editGroupValue.trim());
    setEditingGroupId(null);
  }

  async function onNewGroup() {
    const name = await ask.prompt('Name the new group', { title: 'New group', placeholder: 'Group name' });
    if (name && name.trim()) createSessionGroup(name.trim());
  }

  function dragHasSession(e: React.DragEvent) {
    return Array.from(e.dataTransfer.types || []).includes(SESSION_DND_MIME);
  }

                                                                              
                                                                             
  const displayProjects = useMemo<Project[]>(() => {
    if (projectSort === 'az') {
      return [...projects].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (!projectOrder.length) return projects;
    const map = new Map(projects.map((p) => [p.id, p]));
    const consumed = new Set<string>();
    const out: Project[] = [];
    for (const id of projectOrder) {
      const p = map.get(id);
      if (p) {
        out.push(p);
        consumed.add(id);
      }
    }
    for (const p of projects) if (!consumed.has(p.id)) out.push(p);
    return out;
  }, [projectOrder, projectSort, projects]);

  function reorderProjects(sourceId: string, targetId: string) {
    if (sourceId === targetId) return;
    const ids = displayProjects.map((p) => p.id);
    const from = ids.indexOf(sourceId);
    const to = ids.indexOf(targetId);
    if (from === -1 || to === -1) return;
    ids.splice(from, 1);
    ids.splice(to, 0, sourceId);
                                                      
    setProjectSort('manual');
    setProjectOrder(ids);
  }

  function toggleSort() {
    if (projectSort === 'az') {
                                                                              
      setProjectOrder(displayProjects.map((p) => p.id));
      setProjectSort('manual');
    } else {
      setProjectSort('az');
    }
  }

  function renderSessionRow(sid: string, groupId: string) {
    const s = byId.get(sid);
    if (!s || s.isArchived) return null;
    const active = s.id === activeId;
    const streaming = !!streamingSessions[s.id];
    const lastErr = s.messages?.[s.messages.length - 1]?.error;
    const unread = !active && (s.unreadCount || 0) > 0;
    const items = [
      { label: 'Remove from group', icon: <FolderInput size={11} />, onClick: () => assignSessionToGroup(s.id, null) },
      ...sessionGroups
        .filter((g) => g.id !== groupId)
        .map((g) => ({
          label: `Move to: ${g.name}`,
          icon: <FolderTree size={11} />,
          onClick: () => assignSessionToGroup(s.id, g.id),
        })),
      { separator: true, label: '' },
      { label: s.pinned ? 'Unpin' : 'Pin', icon: <Pin size={11} className={s.pinned ? 'rotate-45' : ''} />, onClick: () => pinSession(s.id, !s.pinned) },
      { label: 'Rename', icon: <Edit3 size={11} />, onClick: async () => {
          const t = await ask.prompt('Rename session', { title: 'Rename', defaultValue: s.title });
          if (t && t.trim()) useSessions.getState().renameSession(s.id, t.trim(), 'manual');
        } },
      { separator: true, label: '' },
      { label: 'Archive', icon: <FolderTree size={11} />, onClick: () => archiveSession(s.id, true) },
      { label: 'Delete', icon: <Trash2 size={11} />, destructive: true, onClick: async () => {
          if (await ask.confirm(`Delete "${s.title}"?`, { okLabel: 'Delete', danger: true })) deleteSession(s.id);
        } },
    ];
    return (
      <ContextMenu key={s.id} items={items}>
        {(open) => (
          <div
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData(SESSION_DND_MIME, s.id);
              e.dataTransfer.setData('text/plain', s.title);
            }}
            onClick={() => setActive(s.id)}
            onContextMenu={open}
            onDoubleClick={async () => {
              const t = await ask.prompt('Rename session', { title: 'Rename', defaultValue: s.title });
              if (t && t.trim()) useSessions.getState().renameSession(s.id, t.trim(), 'manual');
            }}
                                                                                
                                                                            
            role="button"
            tabIndex={0}
            aria-label={`Session: ${s.title}`}
            aria-current={active ? 'page' : undefined}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActive(s.id);
              }
            }}
            title={s.title}
            className={`group/row lift ml-4 pl-2.5 pr-1.5 h-7 rounded-full flex items-center gap-1.5 cursor-pointer text-[12px] ${focusRing} ${
              active
                ? 'tab-raised text-text-primary font-medium'
                : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
            }`}
          >
            {streaming ? (
              <StateOrb state="working" size="xs" className="shrink-0" />
            ) : s.pinned ? (
              <Pin size={10} className="rotate-45 text-accent shrink-0" />
            ) : (
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  lastErr ? 'bg-danger' : unread ? 'bg-success' : active ? 'bg-accent' : 'bg-text-muted'
                }`}
              />
            )}
            <span className="flex-1 truncate">{s.title}</span>
            {unread && (
              <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-accent text-accent-foreground text-[10px] font-bold flex items-center justify-center">
                {(s.unreadCount || 0) > 9 ? '9+' : s.unreadCount}
              </span>
            )}
          </div>
        )}
      </ContextMenu>
    );
  }

                                                                             
                                                                                 
                                                                                
  function renderWorkspaceSessionRow(sid: string) {
    const s = byId.get(sid);
    if (!s || s.isArchived) return null;
    const active = s.id === activeId;
    const streaming = !!streamingSessions[s.id];
    const lastErr = s.messages?.[s.messages.length - 1]?.error;
    const unread = !active && (s.unreadCount || 0) > 0;
    const items = [
      { label: s.pinned ? 'Unpin' : 'Pin', icon: <Pin size={11} className={s.pinned ? 'rotate-45' : ''} />, onClick: () => pinSession(s.id, !s.pinned) },
      { label: 'Rename', icon: <Edit3 size={11} />, onClick: async () => {
          const t = await ask.prompt('Rename session', { title: 'Rename', defaultValue: s.title });
          if (t && t.trim()) useSessions.getState().renameSession(s.id, t.trim(), 'manual');
        } },
      { separator: true, label: '' },
      { label: 'Archive', icon: <FolderTree size={11} />, onClick: () => archiveSession(s.id, true) },
      { label: 'Delete', icon: <Trash2 size={11} />, destructive: true, onClick: async () => {
          if (await ask.confirm(`Delete "${s.title}"?`, { okLabel: 'Delete', danger: true })) deleteSession(s.id);
        } },
    ];
    return (
      <ContextMenu key={s.id} items={items}>
        {(open) => (
          <div
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData(SESSION_DND_MIME, s.id);
              e.dataTransfer.setData('text/plain', s.title);
            }}
            onClick={() => setActive(s.id)}
            onContextMenu={open}
            onDoubleClick={async () => {
              const t = await ask.prompt('Rename session', { title: 'Rename', defaultValue: s.title });
              if (t && t.trim()) useSessions.getState().renameSession(s.id, t.trim(), 'manual');
            }}
                                                                                
                                                                            
            role="button"
            tabIndex={0}
            aria-label={`Session: ${s.title}`}
            aria-current={active ? 'page' : undefined}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActive(s.id);
              }
            }}
            title={s.title}
            className={`group/row lift ml-4 pl-2.5 pr-1.5 h-7 rounded-full flex items-center gap-1.5 cursor-pointer text-[12px] ${focusRing} ${
              active
                ? 'tab-raised text-text-primary font-medium'
                : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
            }`}
          >
            {streaming ? (
              <StateOrb state="working" size="xs" className="shrink-0" />
            ) : s.pinned ? (
              <Pin size={10} className="rotate-45 text-accent shrink-0" />
            ) : (
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  lastErr ? 'bg-danger' : unread ? 'bg-success' : active ? 'bg-accent' : 'bg-text-muted'
                }`}
              />
            )}
            <span className="flex-1 truncate">{s.title}</span>
            {unread && (
              <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-accent text-accent-foreground text-[10px] font-bold flex items-center justify-center">
                {(s.unreadCount || 0) > 9 ? '9+' : s.unreadCount}
              </span>
            )}
          </div>
        )}
      </ContextMenu>
    );
  }

  const hasGroupedSessions = sessionGroups.some((g) => g.sessionIds.length > 0);

                                                                                
                                                                                
                                                                    
  const orderedSessions = useMemo(() => {
    const visible = sessions.filter((s) => !s.isArchived);
    const byRecent = [...visible].sort(
      (a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0),
    );
    const pinned = byRecent.filter((s) => s.pinned);
    const rest = byRecent.filter((s) => !s.pinned);
    return [...pinned, ...rest];
  }, [sessions]);

                                                                               
                             
  const wsGroups = useMemo(
    () => groupSessionsByWorkspaceDir(orderedSessions),
    [orderedSessions],
  );

  return (
    <div className="w-52 shrink-0 bg-transparent flex flex-col min-h-0 overflow-y-auto scrollbar-thin">
      {                                                                        
                                                                                
                               }
      {groupSessionsByWorkspace && (
        <>
          <div className="eyebrow px-2.5 pt-3 pb-1 flex items-center gap-1.5">
            <FolderGit2 size={12} />
            <span>By workspace</span>
          </div>
          <div className="px-1.5 pb-2 flex flex-col gap-0.5">
            {wsGroups.length === 0 && (
              <div className="px-2 py-1 text-[10px] text-text-muted italic">No sessions.</div>
            )}
            {wsGroups.map((g) => {
              const collapsed = !!workspaceGroupCollapsed[g.key];
              const count = g.sessions.length;
              return (
                <div key={g.key || '__none__'}>
                  <div className="h-7 pl-1 pr-1 rounded-full flex items-center gap-1 transition hover:bg-bg-hover">
                    <button
                      onClick={() => setWorkspaceGroupCollapsed(g.key, !collapsed)}
                      aria-label={collapsed ? `Expand ${g.label}` : `Collapse ${g.label}`}
                      aria-expanded={!collapsed}
                      className={`h-5 w-5 rounded flex items-center justify-center text-text-tertiary hover:text-text-primary shrink-0 ${focusRing}`}
                    >
                      {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    </button>
                    <button
                      onClick={() => setWorkspaceGroupCollapsed(g.key, !collapsed)}
                      className={`flex-1 min-w-0 text-left text-[12px] text-text-secondary hover:text-text-primary truncate ${focusRing}`}
                      title={g.fullPath || 'No workspace'}
                    >
                      {g.label}
                    </button>
                    <span className="shrink-0 text-[10px] text-text-muted tabular-nums px-1">{count}</span>
                  </div>
                  {!collapsed && (
                    <div className="flex flex-col gap-0.5 mt-0.5">
                      {g.sessions.map((s) => renderWorkspaceSessionRow(s.id))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="h-px bg-border-subtle mx-2" />
        </>
      )}

      {            }
      <div className="px-2.5 pt-3 pb-1 flex items-center justify-between">
        <div className="eyebrow flex items-center gap-1.5">
          <Layers size={12} />
          <span>Groups</span>
        </div>
        <Tooltip label="New group" side="bottom">
          <button
            onClick={onNewGroup}
            aria-label="New session group"
            className={`h-6 w-6 rounded-full flex items-center justify-center text-text-tertiary hover:bg-bg-hover hover:text-accent transition ${focusRing}`}
          >
            <Plus size={13} />
          </button>
        </Tooltip>
      </div>

      <div className="px-1.5 pb-2 flex flex-col gap-0.5">
        {sessionGroups.length === 0 && (
          <div className="px-2 py-1 text-[10px] text-text-muted italic leading-snug">
            No groups. Click + then drag session tabs here.
          </div>
        )}
        {sessionGroups.map((g) => {
          const collapsed = !!g.collapsed;
          const count = g.sessionIds.filter((sid) => byId.get(sid) && !byId.get(sid)!.isArchived).length;
          const isDrop = dropGroupId === g.id;
          const headerItems = [
            { label: 'Rename group', icon: <Edit3 size={11} />, onClick: () => startGroupRename(g.id, g.name) },
            { label: collapsed ? 'Expand' : 'Collapse', icon: collapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />, onClick: () => setSessionGroupCollapsed(g.id, !collapsed) },
            { separator: true, label: '' },
            { label: 'Delete group', icon: <Trash2 size={11} />, destructive: true, onClick: async () => {
                if (await ask.confirm(`Delete group "${g.name}"? Sessions are kept and become ungrouped.`, { okLabel: 'Delete group', danger: true })) {
                  deleteSessionGroup(g.id);
                }
              } },
          ];
          return (
            <div key={g.id}>
              <ContextMenu items={headerItems}>
                {(open) => (
                  <div
                    onContextMenu={open}
                    onDragOver={(e) => {
                      if (!dragHasSession(e)) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dropGroupId !== g.id) setDropGroupId(g.id);
                    }}
                    onDragLeave={() => setDropGroupId((cur) => (cur === g.id ? null : cur))}
                    onDrop={(e) => {
                      e.preventDefault();
                      const sid = e.dataTransfer.getData(SESSION_DND_MIME);
                      if (sid) assignSessionToGroup(sid, g.id);
                      setDropGroupId(null);
                    }}
                    className={`h-7 pl-1 pr-1 rounded-full flex items-center gap-1 transition ${
                      isDrop ? 'ring-1 ring-accent ring-inset bg-accent/10' : 'hover:bg-bg-hover'
                    }`}
                  >
                    <button
                      onClick={() => setSessionGroupCollapsed(g.id, !collapsed)}
                      aria-label={collapsed ? `Expand ${g.name}` : `Collapse ${g.name}`}
                      aria-expanded={!collapsed}
                      className={`h-5 w-5 rounded flex items-center justify-center text-text-tertiary hover:text-text-primary shrink-0 ${focusRing}`}
                    >
                      {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    </button>
                    {editingGroupId === g.id ? (
                      <input
                        autoFocus
                        value={editGroupValue}
                        maxLength={60}
                        onChange={(e) => setEditGroupValue(e.target.value)}
                        onBlur={commitGroupRename}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitGroupRename();
                          if (e.key === 'Escape') setEditingGroupId(null);
                        }}
                        className="flex-1 bg-transparent outline-none border-b border-accent text-[12px] min-w-0"
                      />
                    ) : (
                      <button
                        onClick={() => setSessionGroupCollapsed(g.id, !collapsed)}
                        onDoubleClick={() => startGroupRename(g.id, g.name)}
                        className={`flex-1 min-w-0 text-left text-[12px] text-text-secondary hover:text-text-primary truncate ${focusRing}`}
                        title={g.name}
                      >
                        {g.name}
                      </button>
                    )}
                    <span className="shrink-0 text-[10px] text-text-muted tabular-nums px-1">{count}</span>
                  </div>
                )}
              </ContextMenu>
              {!collapsed && (
                <div className="flex flex-col gap-0.5 mt-0.5">
                  {count === 0 ? (
                    <div className="ml-4 px-2 py-1 text-[10px] text-text-muted italic">Drag sessions here</div>
                  ) : (
                    g.sessionIds.map((sid) => renderSessionRow(sid, g.id))
                  )}
                </div>
              )}
            </div>
          );
        })}

        {                                                                    
                                            }
        {hasGroupedSessions && (
          <div
            onDragOver={(e) => {
              if (!dragHasSession(e)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (!ungroupHot) setUngroupHot(true);
            }}
            onDragLeave={() => setUngroupHot(false)}
            onDrop={(e) => {
              e.preventDefault();
              const sid = e.dataTransfer.getData(SESSION_DND_MIME);
              if (sid) assignSessionToGroup(sid, null);
              setUngroupHot(false);
            }}
            className={`mt-1 mx-1 px-2 py-1.5 rounded-full border border-dashed text-[10px] text-center transition ${
              ungroupHot ? 'border-accent text-accent bg-accent/10' : 'border-border-subtle text-text-muted'
            }`}
          >
            Drop here to ungroup
          </div>
        )}
      </div>

      <div className="h-px bg-border-subtle mx-2" />

      {              }
      <div className="px-2.5 pt-3 pb-1 flex items-center justify-between">
        <div className="eyebrow flex items-center gap-1.5">
          <FolderTree size={12} />
          <span>Projects</span>
        </div>
        <Tooltip label={projectSort === 'az' ? 'Sorted A-Z (click for manual order)' : 'Sort A-Z'} side="bottom">
          <button
            onClick={toggleSort}
            aria-label="Toggle A to Z sort"
            aria-pressed={projectSort === 'az'}
            className={`h-6 w-6 rounded-full flex items-center justify-center transition ${focusRing} ${
              projectSort === 'az' ? 'bg-bg-elevated text-accent' : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
            }`}
          >
            <ArrowDownAZ size={13} />
          </button>
        </Tooltip>
      </div>

      <div className="px-1.5 pb-3 flex flex-col gap-0.5">
        {displayProjects.length === 0 && (
          <div className="px-2 py-1 text-[10px] text-text-muted italic">No projects yet.</div>
        )}
        {displayProjects.map((p) => {
          const over = overProjectId === p.id && dragProjectId !== p.id;
          return (
            <div
              key={p.id}
              draggable
              onDragStart={(e) => {
                setDragProjectId(p.id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', p.name);
              }}
              onDragEnd={() => {
                setDragProjectId(null);
                setOverProjectId(null);
              }}
              onDragOver={(e) => {
                if (!dragProjectId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragProjectId !== p.id && overProjectId !== p.id) setOverProjectId(p.id);
              }}
              onDragLeave={() => setOverProjectId((cur) => (cur === p.id ? null : cur))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragProjectId && dragProjectId !== p.id) reorderProjects(dragProjectId, p.id);
                setDragProjectId(null);
                setOverProjectId(null);
              }}
              onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'projects' }))}
              title={p.name}
              className={`group/proj h-7 pl-1 pr-2.5 rounded-full flex items-center gap-1.5 cursor-pointer text-[12px] text-text-tertiary hover:bg-bg-hover hover:text-text-primary border transition ${focusRing} ${
                over ? 'border-accent ring-1 ring-accent ring-inset' : 'border-transparent'
              } ${dragProjectId === p.id ? 'opacity-50' : ''}`}
            >
              <GripVertical size={12} className="shrink-0 text-text-muted opacity-0 group-hover/proj:opacity-100 transition" />
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: p.color || 'rgb(var(--accent-rgb))' }}
              />
              <span className="flex-1 truncate">{p.name}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
