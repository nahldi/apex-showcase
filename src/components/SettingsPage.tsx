import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  X,
  Settings as SettingsIcon,
  User,
  Lock,
  CreditCard,
  Gauge,
  Wrench,
  Cable,
  ShieldAlert,
  Code2,
  Users,
  Chrome,
  Monitor,
  Puzzle,
  Bug,
  RefreshCw,
  Check,
  LogIn,
  LogOut,
  ExternalLink,
  LayoutGrid,
  Plus,
  Trash2,
  Loader2,
  ArrowLeftRight,
  ChevronDown,
  Activity,
  AlertCircle,
  CircleDot,
  Cpu,
  FolderOpen,
  Play,
  Square,
} from 'lucide-react';
import { useSessions } from '../stores/sessions';
import { resolveSessionWorkspace } from '../lib/sessionWorkspaceGroups';
import { useAccountActions, accountLabel, PlanBadge } from './AccountSwitcher';
import { ClaudeMark, OpenAIMark, GrokMark } from './logos';
import { useSafeTimeout } from '../lib/useSafeTimeout';
import { Badge, Button, EmptyState, Input, Select, Switch } from './ui';
import { focusRing } from './ui/cn';
import { AudioDevicePicker } from './AudioDevicePicker';
import { MODEL_CATALOG, PROVIDER_ORDER, providerLabel } from '../lib/models';
import { effortLevelsForModel, normalizeEffortAlias } from '../lib/effort';
import { PERMISSION_MODES, permissionModeDescription } from '../lib/permissionModes';
import { usePrompt } from '../lib/useNativePrompt';
import { UsageStatsPanel } from './UsageStatsPanel';
import { providerAuthPresentation } from '../../electron/providerAuthState';
import { DEFAULT_TRANSLATION_SETTINGS, TRANSLATION_LANGUAGES, normalizeTranslationSettings, type TranslationSettings } from '../lib/translation';
import type {
  ActionLedgerDecision,
  ActionLedgerEntry,
  ComputerUseAppPolicy,
  ComputerUseLedgerEntry,
  ConnectorRuntimeStatus,
  ConnectorSpendGrant,
  GrokAuthStatus,
  GrokOAuthProgress,
  KimiAuthStatus,
  KimiOAuthProgress,
  MCPServer,
  NotificationCategory,
  NotificationPolicy,
  OfflineState,
  PermissionMode,
  TrustedDeployReceipt,
} from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
  initialTab?: TabId;
}

export type TabId =
  | 'general'
  | 'account'
  | 'privacy'
  | 'billing'
  | 'usage'
  | 'capabilities'
  | 'connectors'
  | 'claude-code'
  | 'cowork'
  | 'claude-in-chrome'
  | 'layout'
  | 'desktop-general'
  | 'desktop-extensions'
  | 'desktop-developer';

const TABS: Array<{ id: TabId; label: string; icon: any; group: 'main' | 'desktop'; advancedOnly?: boolean }> = [
  { id: 'general', label: 'General', icon: SettingsIcon, group: 'main' },
  { id: 'account', label: 'Account', icon: User, group: 'main' },
  { id: 'privacy', label: 'Privacy', icon: Lock, group: 'main' },
  { id: 'billing', label: 'Billing', icon: CreditCard, group: 'main' },
  { id: 'usage', label: 'Usage', icon: Gauge, group: 'main' },
  { id: 'capabilities', label: 'Capabilities', icon: Wrench, group: 'main' },
  { id: 'connectors', label: 'Connectors', icon: Cable, group: 'main' },
  { id: 'claude-code', label: 'Defaults', icon: Code2, group: 'main' },
  { id: 'cowork', label: 'Cowork', icon: Users, group: 'main' },
  { id: 'claude-in-chrome', label: 'Browser', icon: Chrome, group: 'main' },
  { id: 'layout', label: 'Layout', icon: LayoutGrid, group: 'main' },
                                                                             
                                                                            
  { id: 'desktop-general', label: 'App and storage', icon: Monitor, group: 'desktop' },
  { id: 'desktop-extensions', label: 'Extensions', icon: Puzzle, group: 'desktop' },
  { id: 'desktop-developer', label: 'Developer', icon: Bug, group: 'desktop', advancedOnly: true },
];

   
                                                                            
                                                                          
                                                                              
                                     
  
                                                                            
                                                                             
                                                                       
   
const ADVANCED_MODE_EVENT = 'cab:advanced-mode-changed';

export function useAdvancedMode(): boolean {
  const [advanced, setAdvanced] = useState(false);
  useEffect(() => {
    let cancelled = false;
    window.api.settings
      .get()
      .then((s: any) => {
        if (!cancelled) setAdvanced(s?.advancedMode === true);
      })
      .catch(() => {
                                                                                  
      });
    const onChanged = (e: Event) => setAdvanced((e as CustomEvent<boolean>).detail === true);
    window.addEventListener(ADVANCED_MODE_EVENT, onChanged as EventListener);
    return () => {
      cancelled = true;
      window.removeEventListener(ADVANCED_MODE_EVENT, onChanged as EventListener);
    };
  }, []);
  return advanced;
}

export function SettingsPage({ open, onClose, initialTab = 'general' }: Props) {
  const [tab, setTab] = useState<TabId>(initialTab);
  const advanced = useAdvancedMode();
  const visibleTabs = TABS.filter((t) => advanced || !t.advancedOnly);
  const wasOpenRef = useRef(open);
  useLayoutEffect(() => {
    // Sync the tab to initialTab whenever:
                                                                                
                                                                               
    if (open && (!wasOpenRef.current || tab !== initialTab)) {
      setTab(initialTab);
    }
    wasOpenRef.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

                                                                               
                                                             
  useEffect(() => {
    if (!open) return;
    const stillListed = TABS.some((t) => t.id === tab && (advanced || !t.advancedOnly));
    if (!stillListed) setTab('general');
  }, [open, tab, advanced]);

  if (!open) return null;

  function moveTabFocus(next: TabId) {
    setTab(next);
    window.requestAnimationFrame(() => document.getElementById(`settings-tab-${next}`)?.focus());
  }

  function onTabListKeyDown(e: React.KeyboardEvent<HTMLElement>) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const current = Math.max(0, visibleTabs.findIndex((item) => item.id === tab));
    const next = e.key === 'Home'
      ? 0
      : e.key === 'End'
        ? visibleTabs.length - 1
        : (current + (e.key === 'ArrowDown' ? 1 : -1) + visibleTabs.length) % visibleTabs.length;
    moveTabFocus(visibleTabs[next].id);
  }

  return (
    <div
      role="presentation"
      onClick={onClose}
      className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[10px] flex items-center justify-center p-4 animate-fade-in"
    >
      {                                                                       }
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onClick={(e) => e.stopPropagation()}
        className="w-[min(1040px,calc(100vw-2rem))] h-[min(760px,calc(100vh-2rem))] flex flex-col rounded-lg bg-bg-panel shadow-e3 overflow-hidden text-text-primary animate-scale-in"
      >
      <div className="h-14 flex items-center gap-2 px-5 border-b border-[var(--hairline)] shrink-0">
        <h1 id="settings-title" className="text-base font-semibold tracking-tight">Settings</h1>
        <button
          onClick={onClose}
          aria-label="Close settings"
          className="ml-auto w-7 h-7 rounded-md flex items-center justify-center hover:bg-bg-overlay text-text-muted hover:text-text-primary transition"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <nav
          aria-label="Settings sections"
          role="tablist"
          aria-orientation="vertical"
          onKeyDown={onTabListKeyDown}
          className="w-56 shrink-0 border-r border-[var(--hairline)] py-4 overflow-y-auto"
        >
          <div className="space-y-0.5 px-2">
            {visibleTabs.filter((t) => t.group === 'main').map((t) => (
              <button
                key={t.id}
                role="tab"
                id={`settings-tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`settings-panel-${t.id}`}
                tabIndex={tab === t.id ? 0 : -1}
                onClick={() => setTab(t.id)}
                className={`w-full text-left flex items-center gap-2 px-2.5 py-[7px] rounded-[9px] transition text-[12.5px] ${
                  tab === t.id
                    ? 'bg-bg-overlay text-text-primary font-semibold'
                    : 'text-text-tertiary hover:bg-bg-elevated hover:text-text-primary'
                }`}
              >
                <t.icon size={12} className="opacity-70" aria-hidden="true" />
                {t.label}
              </button>
            ))}
          </div>
          <div className="px-2.5 pt-4 pb-1.5 text-[10px] uppercase tracking-[0.11em] text-text-muted font-bold">
            Desktop app
          </div>
          <div className="space-y-0.5 px-2">
            {visibleTabs.filter((t) => t.group === 'desktop').map((t) => (
              <button
                key={t.id}
                role="tab"
                id={`settings-tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`settings-panel-${t.id}`}
                tabIndex={tab === t.id ? 0 : -1}
                onClick={() => setTab(t.id)}
                className={`w-full text-left flex items-center gap-2 px-2.5 py-[7px] rounded-[9px] transition text-[12.5px] ${
                  tab === t.id
                    ? 'bg-bg-overlay text-text-primary font-semibold'
                    : 'text-text-tertiary hover:bg-bg-elevated hover:text-text-primary'
                }`}
              >
                <t.icon size={12} className="opacity-70" aria-hidden="true" />
                {t.label}
              </button>
            ))}
          </div>
        </nav>

        <div
          className="flex-1 overflow-y-auto p-6"
          role="tabpanel"
          id={`settings-panel-${tab}`}
          aria-labelledby={`settings-tab-${tab}`}
        >
          <div className="max-w-2xl">
            {tab === 'general' && <GeneralTab />}
            {tab === 'account' && <AccountTab />}
            {tab === 'privacy' && <PrivacyTab />}
            {tab === 'billing' && <BillingTab />}
            {tab === 'usage' && <UsageTab />}
            {tab === 'capabilities' && <CapabilitiesTab />}
            {tab === 'connectors' && <ConnectorsTab />}
            {tab === 'claude-code' && <ClaudeCodeTab />}
            {tab === 'cowork' && <CoworkTab />}
            {tab === 'claude-in-chrome' && <ClaudeInChromeTab />}
            {tab === 'layout' && <LayoutTab />}
            {tab === 'desktop-general' && <DesktopGeneralTab />}
            {tab === 'desktop-extensions' && <DesktopExtensionsTab />}
            {tab === 'desktop-developer' && advanced && <DesktopDeveloperTab />}
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}

   
                                                                            
                                                                       
                                                                          
                                                                               
                                                                                
                                                                               
                                                                             
                                                                              
                                                         
   
type PaneKindDraft = 'browser' | 'code' | 'chat' | 'scratchpad' | 'none';
type SlotKey = 'left' | 'topRight' | 'bottomRight';
                                                                
                                                                          
                                                                       
type Region = SlotKey | 'dock';
const PANE_LABELS: Record<PaneKindDraft, string> = {
  browser: 'Browser',
  code: 'Code',
  chat: 'Chat',
  scratchpad: 'Scratchpad',
  none: '(empty)',
};

function LayoutTab() {
  const { layout, setLayout, resetLayout } = useSessions();
                                                                                
                                                                                 
  const safeTimeout = useSafeTimeout();
  const [draft, setDraft] = useState(() => {
    const paneSlots = (layout.paneSlots || {
      left: 'browser',
      topRight: 'code',
      bottomRight: 'chat',
    }) as { left: PaneKindDraft; topRight: PaneKindDraft; bottomRight: PaneKindDraft };
                                                                               
                                                                               
                                                                             
                                                                                
                                                                                
                                                                                    
                                                                                  
    const slotHasScratchpad =
      paneSlots.left === 'scratchpad' ||
      paneSlots.topRight === 'scratchpad' ||
      paneSlots.bottomRight === 'scratchpad';
    return {
      paneSlots,
      scratchpadVisible: !!layout.scratchpadVisible && !slotHasScratchpad,
      topToolbarVisible: layout.topToolbarVisible !== false,
      leftSidebarVisible: layout.leftSidebarVisible !== false,
      toolbarExpanded: !!layout.toolbarExpanded,
      toolbarPosition: layout.toolbarPosition || 'top',
      hSplit: layout.hSplit,
      vSplit: layout.vSplit,
    };
  });
  const [saved, setSaved] = useState(false);
  const [dragKind, setDragKind] = useState<PaneKindDraft | null>(null);
  const [dragSource, setDragSource] = useState<Region | 'palette' | null>(null);
                                                                            
                                                               
  const [addMenu, setAddMenu] = useState<{ target: Region; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!addMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddMenu(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [addMenu]);

  function apply() {
                                                                           
                                                                          
                                               
    const slots = draft.paneSlots;
    const assigned = new Set<PaneKindDraft>([slots.left, slots.topRight, slots.bottomRight]);
    setLayout({
      paneSlots: slots,
      browserVisible: assigned.has('browser'),
      codeVisible: assigned.has('code'),
      chatVisible: assigned.has('chat'),
      scratchpadVisible: draft.scratchpadVisible || assigned.has('scratchpad'),
      topToolbarVisible: draft.topToolbarVisible,
      leftSidebarVisible: draft.leftSidebarVisible,
      toolbarExpanded: draft.toolbarExpanded,
      toolbarPosition: draft.toolbarPosition as 'top' | 'left',
      hSplit: draft.hSplit,
      vSplit: draft.vSplit,
    });
    setSaved(true);
    safeTimeout(() => setSaved(false), 1500);
  }

  function reset() {
    setDraft({
      paneSlots: { left: 'browser', topRight: 'code', bottomRight: 'chat' },
      scratchpadVisible: false,
      topToolbarVisible: true,
      leftSidebarVisible: true,
      toolbarExpanded: false,
      toolbarPosition: 'top',
      hSplit: 0.5,
      vSplit: 0.5,
    });
                                                                            
                                                                     
    resetLayout();
    setSaved(true);
    safeTimeout(() => setSaved(false), 1500);
  }

  const clearDrag = () => {
    setDragKind(null);
    setDragSource(null);
  };

                                                                            
                                                                               
  function handleSlotDrop(target: SlotKey) {
    if (!dragKind || !dragSource) return;
    setDraft((d) => {
      const slots = { ...d.paneSlots };
      let scratchpadVisible = d.scratchpadVisible;
      const prev = slots[target];
      if (dragSource === 'palette' || dragSource === 'dock') {
                                                                             
        for (const k of Object.keys(slots) as SlotKey[]) {
          if (slots[k] === dragKind) slots[k] = 'none';
        }
        slots[target] = dragKind!;
                                                                              
        if (dragKind === 'scratchpad') scratchpadVisible = false;
      } else {
                                             
        slots[dragSource as SlotKey] = prev;
        slots[target] = dragKind!;
      }
      return { ...d, paneSlots: slots, scratchpadVisible };
    });
    clearDrag();
  }

                                                                
  function handleDockDrop() {
    if (dragKind === 'scratchpad') dockScratchpad();
    clearDrag();
  }

  function handlePaletteDrop() {
                                                                        
    if (!dragKind || !dragSource || dragSource === 'palette') {
      clearDrag();
      return;
    }
    if (dragSource === 'dock') {
      undockScratchpad();
    } else {
      setDraft((d) => ({
        ...d,
        paneSlots: { ...d.paneSlots, [dragSource]: 'none' as PaneKindDraft },
      }));
    }
    clearDrag();
  }

                                                                  
  function removeSlot(slot: SlotKey) {
    setDraft((d) => {
                                                                                   
                                                                                
                                                                                
                                                       
      const clearedScratch = d.paneSlots[slot] === 'scratchpad';
      return {
        ...d,
        paneSlots: { ...d.paneSlots, [slot]: 'none' },
        scratchpadVisible: clearedScratch ? false : d.scratchpadVisible,
      };
    });
  }
  function addToSlot(slot: SlotKey, k: PaneKindDraft) {
    setDraft((d) => {
      const slots = { ...d.paneSlots };
      let scratchpadVisible = d.scratchpadVisible;
                                                                                  
      for (const s of Object.keys(slots) as SlotKey[]) if (slots[s] === k) slots[s] = 'none';
      slots[slot] = k;
      if (k === 'scratchpad') scratchpadVisible = false;
      return { ...d, paneSlots: slots, scratchpadVisible };
    });
  }
  function dockScratchpad() {
    setDraft((d) => {
      const slots = { ...d.paneSlots };
      for (const s of Object.keys(slots) as SlotKey[]) if (slots[s] === 'scratchpad') slots[s] = 'none';
      return { ...d, paneSlots: slots, scratchpadVisible: true };
    });
  }
  function undockScratchpad() {
    setDraft((d) => ({ ...d, scratchpadVisible: false }));
  }
                                                                               
                                                            
  function addKindAuto(k: PaneKindDraft) {
    if (k === 'scratchpad') {
      dockScratchpad();
      return;
    }
    const order: SlotKey[] = ['left', 'topRight', 'bottomRight'];
    const empty = order.find((s) => draft.paneSlots[s] === 'none');
    addToSlot(empty ?? 'bottomRight', k);
  }

  const slots = draft.paneSlots;
                                                                                      
  const scratchInSlot =
    slots.left === 'scratchpad' || slots.topRight === 'scratchpad' || slots.bottomRight === 'scratchpad';
  const dockFilled = draft.scratchpadVisible && !scratchInSlot;
  const scratchUnplaced = !scratchInSlot && !draft.scratchpadVisible;
  const showDock = dockFilled || scratchUnplaced;                                                   
  const hasLeft = slots.left !== 'none';
  const hasTR = slots.topRight !== 'none';
  const hasBR = slots.bottomRight !== 'none';
  const hasRightCol = hasTR || hasBR;
  const placedKind = (k: PaneKindDraft) =>
    slots.left === k || slots.topRight === k || slots.bottomRight === k || (k === 'scratchpad' && draft.scratchpadVisible);
  const unplaced = (['browser', 'code', 'chat', 'scratchpad'] as PaneKindDraft[]).filter((k) => !placedKind(k));
  const addKindsFor = (target: Region): PaneKindDraft[] =>
    target === 'dock' ? (placedKind('scratchpad') ? [] : (['scratchpad'] as PaneKindDraft[])) : unplaced;
  function openAddMenu(target: Region, rect: DOMRect) {
    const x = Math.max(8, Math.min(rect.left, window.innerWidth - 168));
    const y = Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - 180));
    setAddMenu({ target, x, y });
  }
                                                                               
                                                                               
  const leftStyle: React.CSSProperties = hasLeft ? { flex: hasRightCol ? draft.hSplit : 1 } : { flex: '0 0 44px' };
  const rightColStyle: React.CSSProperties = hasRightCol ? { flex: hasLeft ? 1 - draft.hSplit : 1 } : { flex: '0 0 44px' };
  const trStyle: React.CSSProperties = hasTR ? { flex: hasBR ? draft.vSplit : 1 } : { flex: '0 0 26px' };
  const brStyle: React.CSSProperties = hasBR ? { flex: hasTR ? 1 - draft.vSplit : 1 } : { flex: '0 0 26px' };
  const dockStyle: React.CSSProperties = dockFilled ? { flex: '0 0 54px' } : { flex: '0 0 40px' };
                                                                              
                                                                             
                                                                             
  const isLeftRail = draft.toolbarPosition === 'left';
  return (
    <div>
      <Section title="Layout">
        <p className="text-[12px] text-text-tertiary mb-4">
          <b>Add</b> a panel with the <b>+</b> on any empty region (or click a chip in the palette).
          <b> Remove</b> one with the <b>×</b> on its corner (or drag its chip onto the palette).
          Drag chips between regions to rearrange. The preview collapses empty regions exactly like
          the app, so what you see is what you get. Click <b>Apply</b> to save.
        </p>

        {                                    }
        <div className="rounded-lg bg-bg-base border border-border-subtle p-4 mb-4">
          <div className="text-[10px] uppercase tracking-wider text-text-muted mb-2">Preview</div>
          <div className="aspect-[16/10] w-full rounded border border-border bg-bg-panel overflow-hidden flex flex-col">
            <div className="h-3 bg-bg-elevated border-b border-border-subtle shrink-0" />
            {                                                         }
            {!isLeftRail && draft.topToolbarVisible && (
              <div className="h-4 bg-bg-base border-b border-border-subtle px-1.5 flex items-center gap-0.5 shrink-0">
                <div className="w-2 h-2 rounded bg-accent/30" />
                <div className="w-1.5 h-1.5 rounded bg-text-muted/40" />
                <div className="w-1.5 h-1.5 rounded bg-text-muted/40" />
                <div className="w-1.5 h-1.5 rounded bg-text-muted/40" />
              </div>
            )}
            <div className="flex-1 flex min-h-0">
              {                                                               
                                                                                }
              {isLeftRail && (
                <div
                  className={`${draft.toolbarExpanded ? 'w-9' : 'w-4'} bg-bg-panel border-r border-border-subtle shrink-0 flex flex-col items-center gap-1 pt-1.5`}
                >
                  <div className="w-2 h-2 rounded bg-accent/30" />
                  <div className="w-1.5 h-1.5 rounded bg-text-muted/40" />
                  <div className="w-1.5 h-1.5 rounded bg-text-muted/40" />
                  <div className="w-1.5 h-1.5 rounded bg-text-muted/40" />
                </div>
              )}
              {                                                                 
                                                         }
              {!isLeftRail && draft.leftSidebarVisible && (
                <div className="w-4 bg-bg-base border-r border-border-subtle shrink-0" />
              )}
              {                 }
              <SlotPreview
                label="Left"
                pane={slots.left}
                style={leftStyle}
                canAdd={!hasLeft && unplaced.length > 0}
                onDragStart={(k) => {
                  setDragKind(k);
                  setDragSource('left');
                }}
                onDrop={() => handleSlotDrop('left')}
                onRemove={() => removeSlot('left')}
                onAddClick={(rect) => openAddMenu('left', rect)}
              />
              <div className="w-px bg-border-subtle" />
              {                                                     }
              <div className="flex flex-col min-w-0" style={rightColStyle}>
                <SlotPreview
                  label="Top-right"
                  pane={slots.topRight}
                  style={trStyle}
                  canAdd={!hasTR && unplaced.length > 0}
                  onDragStart={(k) => {
                    setDragKind(k);
                    setDragSource('topRight');
                  }}
                  onDrop={() => handleSlotDrop('topRight')}
                  onRemove={() => removeSlot('topRight')}
                  onAddClick={(rect) => openAddMenu('topRight', rect)}
                />
                <div className="h-px bg-border-subtle" />
                <SlotPreview
                  label="Bottom-right"
                  pane={slots.bottomRight}
                  style={brStyle}
                  canAdd={!hasBR && unplaced.length > 0}
                  onDragStart={(k) => {
                    setDragKind(k);
                    setDragSource('bottomRight');
                  }}
                  onDrop={() => handleSlotDrop('bottomRight')}
                  onRemove={() => removeSlot('bottomRight')}
                  onAddClick={(rect) => openAddMenu('bottomRight', rect)}
                />
              </div>
              {                                                                  
                                                                                 }
              {showDock && (
                <>
                  <div className="w-px bg-border-subtle" />
                  <SlotPreview
                    label="Scratchpad dock"
                    pane={dockFilled ? 'scratchpad' : 'none'}
                    style={dockStyle}
                    canAdd={scratchUnplaced}
                    onDragStart={(k) => {
                      setDragKind(k);
                      setDragSource('dock');
                    }}
                    onDrop={handleDockDrop}
                    onRemove={undockScratchpad}
                    onAddClick={(rect) => openAddMenu('dock', rect)}
                  />
                </>
              )}
            </div>
          </div>
        </div>

        {                                                                     }
        {addMenu && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setAddMenu(null)} />
            <div
              className="fixed z-50 min-w-[152px] rounded-lg border border-border bg-bg-elevated shadow-xl p-1"
              style={{ left: addMenu.x, top: addMenu.y }}
            >
              <div className="px-2 py-1 text-[9px] uppercase tracking-wider text-text-muted font-bold">
                Add panel
              </div>
              {addKindsFor(addMenu.target).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    if (addMenu.target === 'dock') dockScratchpad();
                    else addToSlot(addMenu.target, k);
                    setAddMenu(null);
                  }}
                  className="w-full text-left px-2 py-1.5 rounded-md text-[12px] text-text-secondary hover:bg-bg-hover hover:text-text-primary transition flex items-center gap-2"
                >
                  <Plus size={11} className="text-accent" /> {PANE_LABELS[k]}
                </button>
              ))}
              {addKindsFor(addMenu.target).length === 0 && (
                <div className="px-2 py-1.5 text-[11px] text-text-muted">All panels are placed.</div>
              )}
            </div>
          </>
        )}

        {                                                                    
                                                             }
        <div
          onDragOver={(e) => {
            if (dragKind && dragSource !== 'palette') {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
            }
          }}
          onDrop={handlePaletteDrop}
          className="mb-6 rounded-lg bg-bg-panel border border-dashed border-border-subtle p-3"
        >
          <div className="text-[10px] uppercase tracking-wider text-text-muted mb-2">
            Palette · click to add, or drag to a region
          </div>
          <div className="flex flex-wrap gap-2">
            {(['browser', 'code', 'chat', 'scratchpad'] as PaneKindDraft[]).map((k) => (
              <PaneChip
                key={k}
                kind={k}
                inUse={placedKind(k)}
                onClick={() => addKindAuto(k)}
                onDragStart={() => {
                  setDragKind(k);
                  setDragSource('palette');
                }}
              />
            ))}
          </div>
        </div>

        {                                                               
                                                   }
        <div className="grid grid-cols-2 gap-2 mb-6">
          <LayoutToggle
            label="Top toolbar"
            on={draft.topToolbarVisible}
            disabled={isLeftRail}
            hint="Not used in Left rail mode: the toolbar lives in the left rail."
            onClick={() => setDraft((d) => ({ ...d, topToolbarVisible: !d.topToolbarVisible }))}
          />
          <LayoutToggle
            label="Left sidebar"
            on={draft.leftSidebarVisible}
            disabled={isLeftRail}
            hint="Not used in Left rail mode: the left rail replaces the sidebar."
            onClick={() => setDraft((d) => ({ ...d, leftSidebarVisible: !d.leftSidebarVisible }))}
          />
          <LayoutToggle
            label="Toolbar expanded by default"
            on={draft.toolbarExpanded}
            onClick={() => setDraft((d) => ({ ...d, toolbarExpanded: !d.toolbarExpanded }))}
          />
          <LayoutToggle
            label="Scratchpad always docked"
            on={draft.scratchpadVisible}
            onClick={() => setDraft((d) => ({ ...d, scratchpadVisible: !d.scratchpadVisible }))}
          />
        </div>

        {                               }
        <div className="mb-6">
          <div className="text-[11px] uppercase tracking-wider text-text-muted font-semibold mb-2">
            Sessions &amp; toolbar position
          </div>
          <div className="flex items-center gap-2">
            {(['top', 'left'] as const).map((p) => (
              <button
                key={p}
                onClick={() => setDraft((d) => ({ ...d, toolbarPosition: p }))}
                className={`h-8 px-3 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${
                  draft.toolbarPosition === p
                    ? 'bg-accent text-accent-foreground'
                    : 'bg-bg-input hover:bg-bg-hover text-text-secondary border border-border-subtle'
                }`}
              >
                {p === 'top' ? 'Top bar' : 'Left rail'}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[10px] text-text-muted leading-relaxed">
            Choose where your sessions live. <b>Top bar</b>: sessions + toolbar across the top
            (default). <b>Left rail</b>: a vertical sessions sidebar on the left edge, like the
            Claude desktop app. The collapse arrow shrinks it to an icon-only rail.
          </p>
        </div>

        {                    }
        <div className="space-y-3 mb-6">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-text-muted font-semibold mb-1">
              Horizontal split (Browser ⇆ Code/Chat)
            </div>
            <input
              type="range"
              min={0.2}
              max={0.8}
              step={0.05}
              value={draft.hSplit}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!Number.isFinite(v)) return;
                setDraft((d) => ({ ...d, hSplit: Math.min(0.85, Math.max(0.2, v)) }));
              }}
              className="w-full accent-accent"
            />
            <div className="text-[10px] text-text-muted">{Math.round(draft.hSplit * 100)}%</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-text-muted font-semibold mb-1">
              Vertical split (Code ⇅ Chat)
            </div>
            <input
              type="range"
              min={0.2}
              max={0.8}
              step={0.05}
              value={draft.vSplit}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!Number.isFinite(v)) return;
                setDraft((d) => ({ ...d, vSplit: Math.min(0.85, Math.max(0.2, v)) }));
              }}
              className="w-full accent-accent"
            />
            <div className="text-[10px] text-text-muted">{Math.round(draft.vSplit * 100)}%</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={apply}
            className={`h-8 px-3 rounded-md text-xs font-semibold transition flex items-center gap-1.5 ${
              saved ? 'bg-success text-bg-base' : 'bg-accent hover:bg-accent-hover text-accent-foreground'
            }`}
          >
            {saved ? <Check size={12} /> : <LayoutGrid size={12} />}
            {saved ? 'Applied' : 'Apply layout'}
          </button>
          <button
            onClick={reset}
            className="h-8 px-3 rounded-md text-xs text-text-secondary hover:bg-bg-hover transition"
          >
            Reset to defaults
          </button>
        </div>
      </Section>
    </div>
  );
}

function SlotPreview({
  label,
  pane,
  style,
  canAdd,
  onDragStart,
  onDrop,
  onRemove,
  onAddClick,
}: {
  label: string;
  pane: PaneKindDraft;
  style?: React.CSSProperties;
  canAdd: boolean;
  onDragStart: (k: PaneKindDraft) => void;
  onDrop: () => void;
  onRemove: () => void;
  onAddClick: (rect: DOMRect) => void;
}) {
  const empty = pane === 'none';
  return (
    <div
      style={style}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop();
      }}
      title={empty ? `${label} · empty. Drag a panel here or click +` : `${label} · ${PANE_LABELS[pane]}`}
      className={`relative flex items-center justify-center min-w-0 min-h-0 overflow-hidden transition border-2 ${
        empty
          ? 'bg-bg-input/60 border-dashed border-border-subtle hover:border-accent/50'
          : 'bg-bg-elevated border-accent/30 hover:border-accent'
      }`}
    >
      {empty ? (
        canAdd ? (
          <button
            type="button"
            onClick={(e) => onAddClick(e.currentTarget.getBoundingClientRect())}
            title={`Add a panel to ${label}`}
            className="flex flex-col items-center gap-0.5 px-1 py-0.5 rounded text-text-muted hover:text-accent transition"
          >
            <Plus size={12} />
            <span className="text-[7px] font-semibold uppercase tracking-wider leading-none">Add</span>
          </button>
        ) : (
          <span className="text-[7px] font-semibold uppercase tracking-wider text-text-muted/70 text-center leading-tight px-0.5">
            {label}
          </span>
        )
      ) : (
        <>
          <div
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
                                                                                       
              e.dataTransfer.setData('text/plain', pane);
              onDragStart(pane);
            }}
            className="cursor-grab active:cursor-grabbing px-2 py-1 rounded bg-bg-base/80 border border-accent text-[10px] font-semibold uppercase tracking-wider text-accent shadow max-w-full truncate"
          >
            {PANE_LABELS[pane]}
          </div>
          <button
            type="button"
            onClick={onRemove}
            title={`Remove ${PANE_LABELS[pane]}`}
            className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full flex items-center justify-center bg-bg-base/90 border border-border-subtle text-text-muted hover:text-danger hover:border-danger/60 transition shadow-sm"
          >
            <X size={9} />
          </button>
        </>
      )}
    </div>
  );
}

function PaneChip({
  kind,
  inUse,
  onDragStart,
  onClick,
}: {
  kind: PaneKindDraft;
  inUse: boolean;
  onDragStart: () => void;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      draggable
      onClick={() => {
        if (!inUse) onClick();
      }}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', kind);
        onDragStart();
      }}
      disabled={inUse}
      className={`cursor-grab active:cursor-grabbing px-2.5 py-1 rounded text-[11px] font-semibold uppercase tracking-wider border transition flex items-center gap-1 ${
        inUse
          ? 'bg-bg-base/40 border-border-subtle text-text-muted cursor-default'
          : 'bg-bg-input border-accent/40 text-text-secondary hover:border-accent hover:text-text-primary'
      }`}
      title={inUse ? `${PANE_LABELS[kind]}: already placed` : `Click to add ${PANE_LABELS[kind]}, or drag into a region`}
    >
      {!inUse && <Plus size={10} className="opacity-70" />}
      {PANE_LABELS[kind]} {inUse && '·'}
    </button>
  );
}

function LayoutToggle({
  label,
  on,
  onClick,
  disabled,
  hint,
}: {
  label: string;
  on: boolean;
  onClick: () => void;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <button
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      title={disabled ? hint : undefined}
      className={`h-9 px-3 rounded-md text-xs transition flex items-center justify-between gap-2 border ${
        disabled
          ? 'bg-bg-input border-border-subtle text-text-muted opacity-50 cursor-not-allowed'
          : on
          ? 'bg-accent/10 border-accent/40 text-accent'
          : 'bg-bg-input border-border-subtle text-text-tertiary hover:text-text-primary'
      }`}
    >
      <span className="truncate">{label}</span>
      <span
        className={`w-7 h-3.5 rounded-full relative shrink-0 transition ${
          on && !disabled ? 'bg-accent' : 'bg-bg-elevated'
        }`}
      >
        <span
          className={`absolute top-0.5 w-2.5 h-2.5 rounded-full bg-text-primary transition ${
            on ? 'left-3.5' : 'left-0.5'
          }`}
        />
      </span>
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="text-base font-semibold mb-3">{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Row({ label, hint, control }: { label: string; hint?: string; control: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="flex-1 min-w-0">
        <div className="text-sm text-text-primary">{label}</div>
        {hint && <div className="text-[11px] text-text-tertiary mt-0.5">{hint}</div>}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} />;
}

                                                                                
                                                                                
                                                                             
                                                                        

function GeneralTab() {
  const { rtlLayout, setRtlLayout } = useSessions();
  const [lang, setLang] = useState<string>('en-US');
  const [translation, setTranslation] = useState<TranslationSettings>(DEFAULT_TRANSLATION_SETTINGS);
  const [assistantVoiceOutput, setAssistantVoiceOutput] = useState(false);
  const [virtualizeTranscript, setVirtualizeTranscript] = useState(false);
  const [agentStreamWorker, setAgentStreamWorker] = useState(false);
  const [advancedMode, setAdvancedMode] = useState(false);
  const [autostart, setAutostart] = useState(false);
  const [autostartLocked, setAutostartLocked] = useState(true);
  const [autostartErr, setAutostartErr] = useState<string | null>(null);
                                                                               
                                                                                
                                                                        
  const [ioErr, setIoErr] = useState<string | null>(null);
  const reportIoFailure = (what: string, e: unknown) =>
    setIoErr(`${what}: ${e instanceof Error ? e.message : String(e)}`);
  useEffect(() => {
    window.api.settings
      .get()
      .then((s: any) => {
        if (typeof s?.displayLanguage === 'string') setLang(s.displayLanguage);
        setTranslation(normalizeTranslationSettings(s));
        setAssistantVoiceOutput(!!s?.assistantVoiceOutput);
        setVirtualizeTranscript(!!s?.virtualizeTranscript);
        setAgentStreamWorker(!!s?.agentStreamWorker);
        setAdvancedMode(s?.advancedMode === true);
      })
      .catch((e) => reportIoFailure('Could not load your settings, so these rows may be stale', e));
    window.api.autostart
      .get()
      .then((r) => {
        if (r.ok) {
          setAutostart(!!r.enabled);
                                                                             
          setAutostartLocked(r.packaged === false);
        } else {
          setAutostartErr(r.error || null);
        }
      })
      .catch((e) =>
        setAutostartErr(`Could not read the launch-at-login state: ${e instanceof Error ? e.message : String(e)}`),
      );
  }, []);
  function persistLang(v: string) {
    const prev = lang;
    setLang(v);
    setIoErr(null);
    window.api.settings.set({ displayLanguage: v }).catch((e) => {
      setLang(prev);
      reportIoFailure('Could not save the display language', e);
    });
  }
                                                                             
                                                                              
  function persistAdvancedMode(v: boolean) {
    const prev = advancedMode;
    setAdvancedMode(v);
    setIoErr(null);
    window.api.settings
      .set({ advancedMode: v })
      .then((receipt) => {
        requireSavedReceipt(receipt, 'Apex did not confirm advancedMode was saved.');
        window.dispatchEvent(new CustomEvent(ADVANCED_MODE_EVENT, { detail: v }));
      })
      .catch((e) => {
        setAdvancedMode(prev);
        reportIoFailure('Could not save the advanced setting', e);
      });
  }
  function persistAssistantVoiceOutput(v: boolean) {
    const prev = assistantVoiceOutput;
    setAssistantVoiceOutput(v);
    setIoErr(null);
    window.api.settings.set({ assistantVoiceOutput: v }).catch((e) => {
      setAssistantVoiceOutput(prev);
      reportIoFailure('Could not save the assistant voice setting', e);
    });
  }
  function persistTranslation(patch: Partial<TranslationSettings>) {
    const prev = translation;
    const next = { ...translation, ...patch };
    setTranslation(next);
    setIoErr(null);
    window.api.settings
      .set(next as unknown as Record<string, unknown>)
      .then(() => window.dispatchEvent(new CustomEvent('cab:translation-settings-changed')))
      .catch((e) => {
        setTranslation(prev);
        reportIoFailure('Could not save the translation settings', e);
      });
  }
  async function persistAutostart(v: boolean) {
    setAutostart(v);
    setAutostartErr(null);
    const r = await window.api.autostart.set(v).catch(() => ({ ok: false as const, error: 'failed' }));
    if (!r.ok) {
      setAutostart(!v);
      setAutostartErr(r.error || 'could not change autostart');
    }
  }
  return (
    <>
      {ioErr && (
        <div role="alert" className="mb-3 flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
          <AlertCircle size={13} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{ioErr}</span>
          <Button variant="ghost" size="sm" onClick={() => setIoErr(null)}>Dismiss</Button>
        </div>
      )}
      <Section title="Appearance">
        {                                                                         
                                                                                  }
        <Row
          label="Theme & accent"
          hint="Choose your theme palette, accent color, and high-contrast mode in the theme editor."
          control={
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'theme' }))}
              className={`px-3 py-1.5 rounded-md text-[12px] font-semibold bg-bg-input border border-border-subtle text-text-secondary hover:border-accent hover:text-text-primary transition inline-flex items-center gap-1.5 ${focusRing}`}
            >
              <SettingsIcon size={13} /> Open theme editor
            </button>
          }
        />
        <Row
          label="Right-to-left layout"
          hint="Mirrors the app shell for Arabic and Hebrew workflows."
          control={<Toggle checked={rtlLayout} onChange={setRtlLayout} />}
        />
      </Section>
      <Section title="Advanced">
        <Row
          label="Show advanced tools"
          hint="Adds the developer tab, the record of what Apex did, and the deeper tool settings. Off keeps Apex to the everyday controls."
          control={<Toggle checked={advancedMode} onChange={persistAdvancedMode} />}
        />
      </Section>
      <Section title="Performance">
        <Row
          label="Virtualize long transcripts"
          hint="Skip rendering off-screen chat messages (content-visibility) for smoother scrolling in very long sessions. Find + scroll still cover the whole thread. Off by default."
          control={
            <Toggle
              checked={virtualizeTranscript}
              onChange={(v) => {
                setVirtualizeTranscript(v);
                setIoErr(null);
                window.api.settings.set({ virtualizeTranscript: v }).catch((e) => {
                  setVirtualizeTranscript(!v);
                  reportIoFailure('Could not save transcript virtualization', e);
                });
              }}
            />
          }
        />
        <Row
          label="Stream responses in a worker process"
          hint="Run each turn's network stream in a separate process so its buffers stay off the main app's memory. Falls back automatically if the worker is unavailable. Experimental; off by default."
          control={
            <Toggle
              checked={agentStreamWorker}
              onChange={(v) => {
                setAgentStreamWorker(v);
                setIoErr(null);
                window.api.settings.set({ agentStreamWorker: v }).catch((e) => {
                  setAgentStreamWorker(!v);
                  reportIoFailure('Could not save the stream-worker setting', e);
                });
              }}
            />
          }
        />
      </Section>
      <Section title="Startup">
        <Row
          label="Launch at login"
          hint={
            autostartErr
              ? autostartErr
              : autostartLocked
                ? 'Available in the packaged app only.'
                : 'Starts hidden in the tray at Windows login. Nothing runs on its own: the ELXR daemon stays disarmed until you arm it.'
          }
          control={<Toggle checked={autostart} disabled={autostartLocked} onChange={persistAutostart} />}
        />
      </Section>
      <NotificationsSection />
      <Section title="Language">
        <Row
          label="Speech & translation language"
          hint="Sets the voice (read-aloud / dictation) language and the auto-translate target. The app UI stays in English."
          control={
            <div className="w-44">
              <Select
                size="sm"
                value={lang}
                onChange={(e) => persistLang(e.target.value)}
              >
                <option value="en-US">English (US)</option>
                <option value="en-GB">English (UK)</option>
                <option value="es">Español</option>
                <option value="fr">Français</option>
                <option value="de">Deutsch</option>
                <option value="ja">日本語</option>
                <option value="zh">中文</option>
              </Select>
            </div>
          }
        />
        <Row
          label="Auto-translate non-English input"
          hint="Adds translation instructions only when the current message appears non-English."
          control={
            <Toggle
              checked={translation.translationAutoDetect}
              onChange={(v) => persistTranslation({ translationAutoDetect: v })}
            />
          }
        />
        <Row
          label="Translate for reasoning"
          hint="The model keeps the original text and reasons through this language."
          control={
            <div className="w-44">
              <Select
                size="sm"
                value={translation.translationTargetLanguage}
                disabled={!translation.translationAutoDetect}
                onChange={(e) => persistTranslation({ translationTargetLanguage: e.target.value })}
              >
                {TRANSLATION_LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>{l.label}</option>
                ))}
              </Select>
            </div>
          }
        />
        <Row
          label="Assistant reply language"
          hint="Match the user's language, or force replies into the reasoning language."
          control={
            <div className="w-40">
              <Select
                size="sm"
                value={translation.translationReplyLanguage}
                disabled={!translation.translationAutoDetect}
                onChange={(e) => persistTranslation({ translationReplyLanguage: e.target.value as TranslationSettings['translationReplyLanguage'] })}
              >
                <option value="match-user">Match user</option>
                <option value="target">Use target</option>
              </Select>
            </div>
          }
        />
      </Section>
      <Section title="Voice">
        <Row
          label="Read assistant replies aloud"
          hint="Uses the system speech voice in this desktop window."
          control={<Toggle checked={assistantVoiceOutput} onChange={persistAssistantVoiceOutput} />}
        />
        <div className="pt-3 mt-1 border-t border-border-subtle">
          <p className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-2.5">
            Grok voice call: mic &amp; speaker
          </p>
          <AudioDevicePicker />
        </div>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------------
                                                                                   
                                                                             
                                                                               
                                                                               
                                                                             
//                      
// ---------------------------------------------------------------------------

type AccountMethodId = 'subscription' | 'apiKey';

type ProviderBadgeTone = 'ok' | 'accent' | 'muted';

const PROVIDER_BADGE_TONES: Record<ProviderBadgeTone, string> = {
  ok: 'bg-success/10 text-success border-success/25',
  accent: 'bg-accent/10 text-accent border-accent/30',
  muted: 'bg-bg-elevated text-text-muted border-border-subtle',
};

                                                                                 
                                                                 
function KimiMark({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={`font-bold leading-none select-none ${className || ''}`}
      style={{ fontSize: size - 1 }}
    >
      K
    </span>
  );
}

function ProviderMethodSwitch({
  value,
  onChange,
  methods,
}: {
  value: AccountMethodId;
  onChange: (m: AccountMethodId) => void;
  methods: Array<{ id: AccountMethodId; label: string }>;
}) {
  return (
    <div role="tablist" aria-label="Sign-in method" className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-bg-input border border-border-subtle">
      {methods.map((m) => (
        <button
          key={m.id}
          role="tab"
          aria-selected={value === m.id}
          onClick={() => onChange(m.id)}
          className={`h-6 px-2.5 rounded-md text-[11px] font-medium transition ${
            value === m.id ? 'bg-bg-elevated text-text-primary' : 'text-text-tertiary hover:text-text-secondary'
          } ${focusRing}`}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}

                                                                            
                                                                             
                                        
function ProviderCard({
  id,
  name,
  tagline,
  mark,
  badge,
  badgeTone,
  action,
  expanded,
  onToggle,
  children,
}: {
  id: string;
  name: string;
  tagline?: string;
  mark: React.ReactNode;
  badge: string;
  badgeTone: ProviderBadgeTone;
  action?: React.ReactNode;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const panelId = `acct-provider-${id}`;
  return (
    <div className="rounded-xl border border-border-subtle bg-bg-panel overflow-hidden">
      <div className="relative">
        <button
          onClick={onToggle}
          aria-expanded={expanded}
          aria-controls={panelId}
          className={`absolute inset-0 w-full hover:bg-bg-hover/40 transition text-left ${focusRing}`}
        >
          <span className="sr-only">{expanded ? `Collapse ${name} account settings` : `Expand ${name} account settings`}</span>
        </button>
        <div className="relative flex items-center gap-3 pl-3.5 pr-3 h-[52px] pointer-events-none">
          <div className="w-8 h-8 rounded-full bg-bg-elevated border border-border-subtle text-text-secondary flex items-center justify-center shrink-0">
            {mark}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold text-text-primary leading-tight truncate">{name}</div>
            {tagline && <div className="text-[10.5px] text-text-tertiary leading-tight truncate mt-0.5">{tagline}</div>}
          </div>
          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap shrink-0 ${PROVIDER_BADGE_TONES[badgeTone]}`}>
            {badge}
          </span>
          {action && <div className="pointer-events-auto shrink-0 flex items-center">{action}</div>}
          <ChevronDown
            size={14}
            className={`text-text-tertiary shrink-0 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}
            aria-hidden
          />
        </div>
      </div>
      {expanded && (
        <div id={panelId} className="acct-card-body border-t border-border-subtle px-3.5 py-3.5 space-y-3.5">
          {children}
        </div>
      )}
    </div>
  );
}

function AccountTab() {
  const ask = usePrompt();
  const {
    auth,
    refreshAuth,
    accounts,
    refreshAccounts,
    openaiAccounts,
    openaiAccountsError,
    refreshOpenAIAccounts,
    openaiInferenceVerified,
    openaiNeedsReauth,
  } = useSessions();
  const acct = useAccountActions();
  const safeTimeout = useSafeTimeout();
                                                                        
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [cardMethod, setCardMethod] = useState<Record<string, AccountMethodId>>({
    claude: 'apiKey',
    moonshot: 'subscription',
  });
  const toggleCard = (id: string) => setExpandedCards((e) => ({ ...e, [id]: !e[id] }));
  const openCard = (id: string, m?: AccountMethodId) => {
    setExpandedCards((e) => ({ ...e, [id]: true }));
    if (m) setCardMethod((v) => ({ ...v, [id]: m }));
  };

                                                                                     
  const [apiKey, setApiKey] = useState('');
  const [apiKeySet, setApiKeySet] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [saved, setSaved] = useState(false);
  const [apiKeySaving, setApiKeySaving] = useState(false);
  const [apiKeyError, setApiKeyError] = useState('');
                                                                     
  const [moonshotApiKey, setMoonshotApiKey] = useState('');
  const [moonshotApiKeySet, setMoonshotApiKeySet] = useState(false);
  const [moonshotReveal, setMoonshotReveal] = useState(false);
  const [moonshotSaved, setMoonshotSaved] = useState(false);
  const [moonshotSaving, setMoonshotSaving] = useState(false);
  const [moonshotError, setMoonshotError] = useState('');
                                                                                  
  const [xaiApiKey, setXaiApiKey] = useState('');
  const [xaiApiKeySet, setXaiApiKeySet] = useState(false);
  const [xaiReveal, setXaiReveal] = useState(false);
  const [xaiSaved, setXaiSaved] = useState(false);
  const [xaiSaving, setXaiSaving] = useState(false);
  const [xaiError, setXaiError] = useState('');
                                                                           
                                                        
  const [localBaseUrl, setLocalBaseUrl] = useState('');
  const [localModelId, setLocalModelId] = useState('');
  const [localModelApiKey, setLocalModelApiKey] = useState('');
  const [localSaved, setLocalSaved] = useState(false);
  useEffect(() => {
    window.api.settings.get().then((s) => {
      setApiKeySet(s.apiKeySet === true);
      setMoonshotApiKeySet(s.moonshotApiKeySet === true);
      setXaiApiKeySet((s as any).xaiApiKeySet === true);
      setLocalBaseUrl(String((s as any).localBaseUrl || ''));
      setLocalModelId(String((s as any).localModelId || ''));
      setLocalModelApiKey(String((s as any).localModelApiKey || ''));
    });
  }, []);
                                                                              
                                                                               
                                                                                 
  async function saveAnthropicKey() {
    setApiKeySaving(true);
    setApiKeyError('');
    try {
      const nextKey = apiKey.trim();
      await window.api.settings.set({ apiKey: nextKey });
      await refreshAuth();
      setApiKeySet(!!nextKey);
      setApiKey('');
      setSaved(true);
      safeTimeout(() => setSaved(false), 1500);
    } catch (error) {
      setApiKeyError(error instanceof Error ? error.message : 'Could not save the Anthropic API key.');
    } finally {
      setApiKeySaving(false);
    }
  }
  async function saveMoonshot() {
    setMoonshotSaving(true);
    setMoonshotError('');
    try {
      const nextKey = moonshotApiKey.trim();
      await window.api.settings.set({ moonshotApiKey: nextKey });
      setMoonshotApiKeySet(!!nextKey);
      setMoonshotApiKey('');
      await refreshKimiStatus();
      setMoonshotSaved(true);
      safeTimeout(() => setMoonshotSaved(false), 1500);
    } catch (error) {
      setMoonshotError(error instanceof Error ? error.message : 'Could not save the Kimi API key.');
    } finally {
      setMoonshotSaving(false);
    }
  }
  async function saveXaiApiKey() {
    setXaiSaving(true);
    setXaiError('');
    try {
      const nextKey = xaiApiKey.trim();
      await window.api.settings.set({ xaiApiKey: nextKey });
      setXaiApiKeySet(!!nextKey);
      setXaiApiKey('');
      await refreshGrokStatus();
      setXaiSaved(true);
      safeTimeout(() => setXaiSaved(false), 1500);
    } catch (error) {
      setXaiError(error instanceof Error ? error.message : 'Could not save the xAI API key.');
    } finally {
      setXaiSaving(false);
    }
  }

                                                                                      
                                                                                     
                                    
  const emptyGrokStatus: GrokAuthStatus = {
    signedIn: false,
    mode: 'none',
    oauthAvailable: false,
    cliAvailable: false,
    subscriptionAvailable: false,
    apiKeySet: false,
    oauthActive: false,
    progress: { phase: 'idle', message: 'Not signing in.' },
  };
  const [grokStatus, setGrokStatus] = useState<GrokAuthStatus | null>(null);
  const [grokChecking, setGrokChecking] = useState(false);
  const [grokBusy, setGrokBusy] = useState(false);
  const [grokUserCode, setGrokUserCode] = useState('');
  const [grokVerificationUrl, setGrokVerificationUrl] = useState('');
  const [grokOAuthMessage, setGrokOAuthMessage] = useState('');
  const [grokOAuthError, setGrokOAuthError] = useState('');

  function applyGrokProgress(progress?: GrokOAuthProgress) {
    if (!progress) return;
    if (progress.user_code) setGrokUserCode(progress.user_code);
    if (progress.verification_uri_complete || progress.verification_uri) {
      setGrokVerificationUrl(progress.verification_uri_complete || progress.verification_uri || '');
    }
    setGrokOAuthMessage(progress.phase === 'idle' ? '' : (progress.message || ''));
    const waiting = ['opening', 'waiting', 'slow_down'].includes(progress.phase);
    setGrokBusy(waiting);
    if (progress.phase === 'error' || progress.phase === 'expired') setGrokOAuthError(progress.message);
    else if (progress.phase === 'success' || progress.phase === 'cancelled' || progress.phase === 'signed_out') {
      setGrokOAuthError('');
      if (progress.phase !== 'cancelled') setGrokUserCode('');
    }
  }

  async function refreshGrokStatus() {
    setGrokChecking(true);
    try {
                                                                                
                                                                                 
      let s: GrokAuthStatus | null = null;
      try {
        s = await window.api.grok.status();
      } catch {
        s = await window.api.claude.xaiStatus();
      }
      setGrokStatus(s ?? emptyGrokStatus);
      setGrokBusy(s?.oauthActive === true);
      applyGrokProgress(s?.progress);
      if (typeof s?.apiKeySet === 'boolean') setXaiApiKeySet(s.apiKeySet);
    } catch {
      setGrokStatus(emptyGrokStatus);
    } finally {
      setGrokChecking(false);
    }
  }
  useEffect(() => {
    void refreshGrokStatus();
  }, []);
  useEffect(() => window.api.grok.onOAuthProgress((progress) => {
    applyGrokProgress(progress);
    if (['success', 'error', 'cancelled', 'expired', 'signed_out'].includes(progress.phase)) {
      void refreshGrokStatus();
    }
  }), []);

  async function doGrokSignIn() {
    setGrokBusy(true);
    setGrokOAuthError('');
    setGrokOAuthMessage('Starting Grok sign-in.');
    try {
      const result = await window.api.grok.signIn();
      if (!result.ok) throw new Error(result.error || 'Could not start Grok sign-in.');
      setGrokUserCode(result.user_code || '');
      setGrokVerificationUrl(result.verification_uri_complete || result.verification_uri || '');
      setGrokOAuthMessage('Waiting for you to finish signing in.');
      await refreshGrokStatus();
    } catch (error) {
      setGrokBusy(false);
      setGrokOAuthError(error instanceof Error ? error.message : 'Could not start Grok sign-in.');
    }
  }
  async function cancelGrokSignIn() {
    await window.api.grok.cancelSignIn();
    setGrokBusy(false);
    setGrokOAuthMessage('Grok sign-in cancelled.');
    await refreshGrokStatus();
  }
  async function doGrokSignOut() {
    setGrokBusy(true);
    try {
      const result = await window.api.grok.signOut();
      if (!result.ok) throw new Error(result.error || 'Could not sign out of Grok.');
      setGrokUserCode('');
      setGrokVerificationUrl('');
      setGrokOAuthMessage('Signed out of Grok.');
      setGrokOAuthError('');
      await refreshGrokStatus();
    } catch (error) {
      setGrokOAuthError(error instanceof Error ? error.message : 'Could not sign out of Grok.');
    } finally {
      setGrokBusy(false);
    }
  }

                                                                                 
                                                                                 
                                              
  const emptyKimiStatus: KimiAuthStatus = {
    signedIn: false,
    mode: 'none',
    oauthAvailable: false,
    cliAvailable: false,
    subscriptionAvailable: false,
    apiKeySet: false,
    oauthActive: false,
    progress: { phase: 'idle', message: 'Not signing in.' },
  };
  const [kimiStatus, setKimiStatus] = useState<KimiAuthStatus | null>(null);
  const [kimiChecking, setKimiChecking] = useState(false);
  const [kimiBusy, setKimiBusy] = useState(false);
  const [kimiUserCode, setKimiUserCode] = useState('');
  const [kimiVerificationUrl, setKimiVerificationUrl] = useState('');
  const [kimiOAuthMessage, setKimiOAuthMessage] = useState('');
  const [kimiOAuthError, setKimiOAuthError] = useState('');

  function applyKimiProgress(progress?: KimiOAuthProgress) {
    if (!progress) return;
    if (progress.user_code) setKimiUserCode(progress.user_code);
    if (progress.verification_uri_complete || progress.verification_uri) {
      setKimiVerificationUrl(progress.verification_uri_complete || progress.verification_uri || '');
    }
    setKimiOAuthMessage(progress.phase === 'idle' ? '' : (progress.message || ''));
    const waiting = ['opening', 'waiting', 'slow_down'].includes(progress.phase);
    setKimiBusy(waiting);
    if (progress.phase === 'error' || progress.phase === 'expired') setKimiOAuthError(progress.message);
    else if (progress.phase === 'success' || progress.phase === 'cancelled' || progress.phase === 'signed_out') {
      setKimiOAuthError('');
      if (progress.phase !== 'cancelled') setKimiUserCode('');
    }
  }

  async function refreshKimiStatus() {
    setKimiChecking(true);
    try {
      const s = await window.api.claude.kimiStatus();
      setKimiStatus(s ?? emptyKimiStatus);
      setKimiBusy(s?.oauthActive === true);
      applyKimiProgress(s?.progress);
    } catch {
      setKimiStatus(emptyKimiStatus);
    } finally {
      setKimiChecking(false);
    }
  }
  useEffect(() => {
    void refreshKimiStatus();
  }, []);
  useEffect(() => window.api.kimi.onProgress((progress) => {
    applyKimiProgress(progress);
    if (['success', 'error', 'cancelled', 'expired', 'signed_out'].includes(progress.phase)) {
      void refreshKimiStatus();
    }
  }), []);

  async function doKimiSignIn() {
    setKimiBusy(true);
    setKimiOAuthError('');
    setKimiOAuthMessage('Starting Kimi sign-in.');
    try {
      const result = await window.api.kimi.signIn();
      if (!result.ok) throw new Error(result.error || 'Could not start Kimi sign-in.');
      setKimiUserCode(result.user_code || '');
      setKimiVerificationUrl(result.verification_uri_complete || result.verification_uri || '');
      setKimiOAuthMessage('Waiting for you to finish signing in.');
      await refreshKimiStatus();
    } catch (error) {
      setKimiBusy(false);
      setKimiOAuthError(error instanceof Error ? error.message : 'Could not start Kimi sign-in.');
    }
  }
  async function cancelKimiSignIn() {
    await window.api.kimi.cancelSignIn();
    setKimiBusy(false);
    setKimiOAuthMessage('Kimi sign-in cancelled.');
    await refreshKimiStatus();
  }
  async function doKimiSignOut() {
    setKimiBusy(true);
    try {
      const result = await window.api.kimi.signOut();
      if (!result.ok) throw new Error(result.error || 'Could not sign out of Kimi.');
      setKimiUserCode('');
      setKimiVerificationUrl('');
      setKimiOAuthMessage('Signed out of Kimi.');
      setKimiOAuthError('');
      await refreshKimiStatus();
    } catch (error) {
      setKimiOAuthError(error instanceof Error ? error.message : 'Could not sign out of Kimi.');
    } finally {
      setKimiBusy(false);
    }
  }

                                                                            
                                                   
  useEffect(() => {
    void refreshAccounts();
    void refreshOpenAIAccounts();
  }, []);

  const primaryActionCls = `h-7 px-3 rounded-md bg-accent hover:bg-accent-hover text-accent-foreground text-xs font-semibold transition inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed ${focusRing}`;
  const quietActionCls = `h-7 px-2.5 rounded-md border border-border-subtle text-xs text-text-secondary hover:bg-bg-hover hover:text-text-primary transition inline-flex items-center gap-1.5 disabled:opacity-50 ${focusRing}`;

                                                                              
  const claudeAccountsList = (
    <>
      <div className="rounded-lg border border-border-subtle bg-bg-input/40 divide-y divide-border-subtle overflow-hidden">
        {accounts.length === 0 && <div className="px-3 py-2.5 text-xs text-text-tertiary">No saved accounts yet.</div>}
        {accounts.map((a) => {
          const label = accountLabel(a);
          const removing = acct.busy?.provider === 'claude' && acct.busy.kind === 'remove' && acct.busy.id === a.id;
          return (
            <div key={a.id} className="flex items-center gap-3 px-3 py-2">
              <div className="w-7 h-7 rounded-full bg-accent/20 text-accent flex items-center justify-center text-[11px] font-bold shrink-0">
                {label.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs text-text-primary truncate">{label}</span>
                  {a.active ? (
                    <span className="shrink-0 text-[10px] font-semibold text-success">Active</span>
                  ) : (
                    <span className="shrink-0 text-[10px] font-semibold text-text-muted">Saved</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <PlanBadge plan={a.plan} />
                  {a.role && <span className="text-[10px] text-text-muted">{a.role}</span>}
                </div>
              </div>
              {!a.active && (
                <button
                  onClick={() => void acct.switchTo('claude', a.id)}
                  disabled={!!acct.busy}
                  className={quietActionCls}
                >
                  {acct.busy?.provider === 'claude' && acct.busy.kind === 'switch' && acct.busy.id === a.id
                    ? <Loader2 size={11} className="animate-spin" />
                    : null}
                  Use
                </button>
              )}
              <button
                onClick={async () => {
                  const msg = `Remove saved Claude account ${label} from this app?`;
                  if (await ask.confirm(msg, { okLabel: 'Remove', danger: true })) {
                    await acct.removeAccount('claude', a.id);
                  }
                }}
                disabled={!!acct.busy}
                className={`h-7 px-2.5 rounded-md border border-danger/20 flex items-center gap-1.5 text-xs text-danger hover:bg-danger/10 transition disabled:opacity-50 shrink-0 ${focusRing}`}
              >
                {removing ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />}
                Remove
              </button>
            </div>
          );
        })}
      </div>
      {acct.error?.provider === 'claude' && <div className="text-[11px] text-danger">{acct.error.message}</div>}
    </>
  );

  const claudeSavedIdentitiesPane = (
    <div className="space-y-3">
      <p className="text-xs text-text-secondary leading-relaxed">
        Sign in with your Claude subscription (the same flow as the official CLI). The active account's
        token is stored encrypted and refreshes itself; an explicit Console API key still takes precedence.
      </p>
      {claudeAccountsList}
      <button
        onClick={() => void acct.addAccount('claude')}
        disabled={!!acct.busy}
        className={primaryActionCls}
      >
        {acct.busy?.provider === 'claude' && acct.busy.kind === 'add' ? (
          <Loader2 size={11} className="animate-spin" />
        ) : (
          <LogIn size={11} />
        )}
        {accounts.length > 0 ? 'Add another Claude account' : 'Sign in with Claude'}
      </button>
    </div>
  );

  const claudeApiKeyPane = (
    <div className="space-y-2">
      <p className="text-xs text-text-secondary">
        Use an Anthropic Console API key. The key stays encrypted and never returns to the renderer.
      </p>
      <div className="flex gap-2">
        <Input
          type={reveal ? 'text' : 'password'}
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="sk-ant-…"
          autoComplete="off"
          spellCheck={false}
          aria-label="Anthropic Console API key"
          error={apiKeyError || undefined}
          disabled={apiKeySaving}
          className="flex-1 font-mono"
        />
        <Button
          variant="ghost"
          size="md"
          onClick={() => setReveal((v) => !v)}
          disabled={apiKeySaving}
        >
          {reveal ? 'Hide' : 'Show'}
        </Button>
        <Button
          variant={apiKey.trim() ? 'primary' : apiKeySet ? 'danger' : 'secondary'}
          size="md"
          onClick={saveAnthropicKey}
          loading={apiKeySaving}
          disabled={apiKeySaving || (!apiKey.trim() && !apiKeySet)}
        >
          {apiKeySaving ? 'Saving...' : saved ? 'Saved' : apiKey.trim() ? 'Save' : 'Remove'}
        </Button>
      </div>
      {apiKeySet && !apiKey.trim() ? (
        <p className="text-[11px] text-success">Encrypted API key saved.</p>
      ) : null}
      {apiKeyError ? (
        <div role="alert" className="text-[11px] text-danger">
          {apiKeyError}
        </div>
      ) : null}
      <a
        href="https://console.anthropic.com/settings/keys"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-[11px] text-accent hover:text-accent-hover"
      >
        Get API key <ExternalLink size={10} />
      </a>
    </div>
  );

                                                                              
  const openaiPane = (
    <div className="space-y-3">
      <div className="rounded-lg border border-border-subtle bg-bg-input/40 divide-y divide-border-subtle overflow-hidden">
        {openaiAccounts.length === 0 && (
          <div className="px-3 py-2.5 text-xs text-text-tertiary">No saved ChatGPT accounts yet.</div>
        )}
        {openaiAccounts.map((a) => {
          const label = accountLabel(a);
          const switching = acct.busy?.provider === 'openai' && acct.busy.kind === 'switch' && acct.busy.id === a.id;
          const removing = acct.busy?.provider === 'openai' && acct.busy.kind === 'remove' && acct.busy.id === a.id;
          return (
            <div key={a.id} className="flex items-center gap-3 px-3 py-2">
              <div className="w-7 h-7 rounded-full bg-accent/15 text-accent flex items-center justify-center text-[11px] font-bold shrink-0">
                {label.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs text-text-primary truncate">{label}</span>
                  {a.active && (
                    <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-semibold text-success">
                      <Check size={10} /> Active
                    </span>
                  )}
                </div>
                <PlanBadge plan={a.planType} />
              </div>
              {!a.active && (
                <button
                  onClick={() => void acct.switchTo('openai', a.id)}
                  disabled={!!acct.busy}
                  className={`h-7 px-2.5 rounded-md border border-border-subtle flex items-center gap-1.5 text-xs text-text-secondary hover:bg-bg-hover hover:text-text-primary transition disabled:opacity-50 shrink-0 ${focusRing}`}
                >
                  {switching ? <Loader2 size={11} className="animate-spin" /> : <ArrowLeftRight size={11} />}
                  Switch
                </button>
              )}
              <button
                onClick={async () => {
                  const isLast = openaiAccounts.length <= 1;
                  const msg = isLast
                    ? `Remove ${label}? This is the only saved ChatGPT account, so Codex will be signed out.`
                    : a.active
                    ? `Remove ${label}? Another saved ChatGPT account will become active.`
                    : `Remove ${label} from this app?`;
                  if (await ask.confirm(msg, { okLabel: 'Remove', danger: true })) {
                    await acct.removeAccount('openai', a.id);
                  }
                }}
                disabled={!!acct.busy}
                className={`h-7 px-2.5 rounded-md border border-danger/20 flex items-center gap-1.5 text-xs text-danger hover:bg-danger/10 transition disabled:opacity-50 shrink-0 ${focusRing}`}
              >
                {removing ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />}
                Remove
              </button>
            </div>
          );
        })}
      </div>
      {acct.error?.provider === 'openai' && <div className="text-[11px] text-danger">{acct.error.message}</div>}
      {!acct.error && openaiAccountsError && (
        <div className="text-[11px] text-danger">Could not load ChatGPT accounts: {openaiAccountsError}</div>
      )}
      <div className="flex items-center gap-3">
        <button
          onClick={() => void acct.addAccount('openai')}
          disabled={!!acct.busy}
          className={`h-7 px-2.5 rounded-md border border-accent/30 flex items-center gap-1.5 text-xs text-accent hover:bg-accent/10 transition disabled:opacity-50 ${focusRing}`}
        >
          {acct.busy?.provider === 'openai' && acct.busy.kind === 'add' ? <Loader2 size={11} className="animate-spin" /> : <Plus size={11} />}
          {acct.busy?.provider === 'openai' && acct.busy.kind === 'add' ? 'Waiting for sign-in…' : 'Add ChatGPT account'}
        </button>
        {acct.busy?.provider === 'openai' && acct.busy.kind === 'add' && (
          <span className="text-[11px] text-text-tertiary">Finish signing in via the ChatGPT browser window.</span>
        )}
      </div>
      <div className="text-[11px] text-text-tertiary leading-relaxed">
        One ChatGPT account is active at a time. Codex threads and settings stay shared; only the subscription
        identity changes.
      </div>
    </div>
  );

                                                                              
  const xaiSubscriptionPane = (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3 rounded-lg bg-bg-input border border-border-subtle px-3 py-2.5">
        <div className="min-w-0">
          <div className="text-xs font-medium text-text-primary">
            {grokStatus?.mode === 'oauth'
              ? 'Signed in via Grok subscription'
              : grokStatus?.mode === 'cli'
              ? 'Grok CLI fallback is active'
              : grokStatus?.mode === 'apikey'
              ? 'Using API key'
              : 'Sign in with Grok'}
          </div>
          <div className="mt-1 text-[11px] text-text-tertiary leading-relaxed">
            {grokStatus?.mode === 'oauth' ? (
              'Grok models are ready as main agents and workers.'
            ) : grokStatus?.mode === 'cli' ? (
              'Your Grok CLI subscription is available as a fallback. Sign in here to let Apex own the connection directly.'
            ) : (
              "Sign in with your Grok subscription. Apex opens xAI's device verification page. Finish there, then this card updates live."
            )}
          </div>
        </div>
        <div className="flex flex-col gap-1.5 shrink-0">
          {grokStatus?.mode === 'oauth' ? (
            <Button variant="danger" size="sm" loading={grokBusy} onClick={doGrokSignOut}>
              <LogOut size={11} />
              Sign out
            </Button>
          ) : (
            <Button variant="primary" size="sm" disabled={grokBusy} loading={grokBusy} onClick={doGrokSignIn}>
              <LogIn size={11} />
              {grokBusy ? 'Waiting for Grok' : 'Sign in with Grok'}
            </Button>
          )}
          {grokBusy && (
            <Button variant="secondary" size="sm" onClick={cancelGrokSignIn}>
              Cancel sign-in
            </Button>
          )}
          <Button variant="secondary" size="sm" loading={grokChecking} onClick={refreshGrokStatus}>
            Check again
          </Button>
        </div>
      </div>
      {(grokUserCode || grokOAuthMessage || grokOAuthError) && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-lg border px-3 py-2.5 ${grokOAuthError ? 'border-danger/40 bg-danger/10' : 'border-accent/30 bg-accent/10'}`}
        >
          {grokUserCode && (
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[11px] font-medium text-text-secondary">Verification code</span>
              <code className="font-mono text-sm font-semibold tracking-widest text-accent">{grokUserCode}</code>
            </div>
          )}
          <div className={`text-[11px] leading-relaxed ${grokUserCode ? 'mt-1.5' : ''} ${grokOAuthError ? 'text-danger' : 'text-text-secondary'}`}>
            {grokOAuthError || grokOAuthMessage}
            {grokBusy && grokVerificationUrl ? ' You can finish in the browser Apex opened or continue from your phone.' : ''}
          </div>
        </div>
      )}
    </div>
  );

  const xaiApiKeyPane = (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs text-text-secondary">
          Use Grok models with an xAI API key. The key is stored locally with OS credential encryption and is never
          returned to the UI.
        </p>
        <Badge variant={xaiApiKeySet ? 'success' : 'warn'}>{xaiApiKeySet ? 'Key saved' : 'Needs key'}</Badge>
      </div>
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Input
            label={xaiApiKeySet ? 'Replace API key' : 'API key'}
            type={xaiReveal ? 'text' : 'password'}
            value={xaiApiKey}
            onChange={(event) => setXaiApiKey(event.target.value)}
            placeholder={xaiApiKeySet ? 'Paste a new key to replace the saved key' : 'Paste your xAI API key'}
            autoComplete="off"
            spellCheck={false}
            error={xaiError || undefined}
            className="font-mono"
          />
        </div>
        <Button variant="ghost" size="md" onClick={() => setXaiReveal((value) => !value)}>
          {xaiReveal ? 'Hide' : 'Show'}
        </Button>
        <Button
          variant={xaiApiKey.trim() ? 'primary' : xaiApiKeySet ? 'danger' : 'secondary'}
          size="md"
          loading={xaiSaving}
          disabled={!xaiApiKey.trim() && !xaiApiKeySet}
          onClick={saveXaiApiKey}
        >
          {xaiSaved ? 'Saved' : xaiApiKey.trim() ? 'Save key' : 'Remove key'}
        </Button>
      </div>
      <a
        href="https://console.x.ai/"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-[11px] text-accent hover:text-accent-hover"
      >
        Get xAI API key <ExternalLink size={10} />
      </a>
    </div>
  );

                                                                              
  const kimiSubscriptionPane = (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3 rounded-lg bg-bg-input border border-border-subtle px-3 py-2.5">
        <div className="min-w-0">
          <div className="text-xs font-medium text-text-primary">
            {kimiStatus?.mode === 'oauth'
              ? 'Signed in via Kimi subscription'
              : kimiStatus?.mode === 'cli'
              ? 'Kimi CLI fallback is active'
              : kimiStatus?.mode === 'apikey'
              ? 'Using API key'
              : 'Sign in with Kimi'}
          </div>
          <div className="mt-1 text-[11px] text-text-tertiary leading-relaxed">
            {kimiStatus?.mode === 'oauth' ? (
              'Kimi Code models are ready as main agents and workers.'
            ) : kimiStatus?.mode === 'cli' ? (
              'Your Kimi CLI subscription is available as a fallback. Sign in here to let Apex own the connection directly.'
            ) : (
              'Sign in with your Kimi subscription. Kimi opens its hosted page with email, phone, Google, and any other options it supports.'
            )}
          </div>
        </div>
        <div className="flex flex-col gap-1.5 shrink-0">
          {kimiStatus?.mode === 'oauth' ? (
            <Button variant="danger" size="sm" loading={kimiBusy} onClick={doKimiSignOut}>
              <LogOut size={11} />
              Sign out
            </Button>
          ) : (
            <Button variant="primary" size="sm" disabled={kimiBusy} loading={kimiBusy} onClick={doKimiSignIn}>
              <LogIn size={11} />
              {kimiBusy ? 'Waiting for Kimi' : 'Sign in with Kimi'}
            </Button>
          )}
          {kimiBusy && (
            <Button variant="secondary" size="sm" onClick={cancelKimiSignIn}>
              Cancel sign-in
            </Button>
          )}
          <Button variant="secondary" size="sm" loading={kimiChecking} onClick={refreshKimiStatus}>
            Check again
          </Button>
        </div>
      </div>
      {(kimiUserCode || kimiOAuthMessage || kimiOAuthError) && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-lg border px-3 py-2.5 ${kimiOAuthError ? 'border-danger/40 bg-danger/10' : 'border-accent/30 bg-accent/10'}`}
        >
          {kimiUserCode && (
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[11px] font-medium text-text-secondary">Verification code</span>
              <code className="font-mono text-sm font-semibold tracking-widest text-accent">{kimiUserCode}</code>
            </div>
          )}
          <div className={`text-[11px] leading-relaxed ${kimiUserCode ? 'mt-1.5' : ''} ${kimiOAuthError ? 'text-danger' : 'text-text-secondary'}`}>
            {kimiOAuthError || kimiOAuthMessage}
            {kimiBusy && kimiVerificationUrl ? ' You can finish in the browser Apex opened or continue from your phone.' : ''}
          </div>
        </div>
      )}
    </div>
  );

  const localRunnerPane = (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs text-text-secondary">
          Point Apex at any OpenAI-compatible server: one on this machine (llama.cpp
          <code className="mx-1">llama-server</code>, Ollama, LM Studio) or a cloud host (OpenRouter, Together, a
          rented GPU) so the model uses none of this PC's RAM or disk. Never spends a provider subscription window.
          Set the URL, add the host's API key if it needs one, then pick the model in the composer.
        </p>
        <Badge variant={localBaseUrl.trim() ? 'success' : 'neutral'}>
          {localBaseUrl.trim() ? 'Endpoint set' : 'Default endpoint'}
        </Badge>
      </div>
      <Input
        label="Server URL"
        value={localBaseUrl}
        onChange={(event) => setLocalBaseUrl(event.target.value)}
        placeholder="http://127.0.0.1:11434/v1 (Ollama) · http://127.0.0.1:8080/v1 (llama-server)"
        autoComplete="off"
        spellCheck={false}
        className="font-mono"
      />
      <Input
        label="Model name in your runner"
        value={localModelId}
        onChange={(event) => setLocalModelId(event.target.value)}
        placeholder="qwen3.8-27b-abliterated (leave blank to use the catalog id)"
        autoComplete="off"
        spellCheck={false}
        className="font-mono"
      />
      <Input
        label="API key (only for cloud hosts; local runners need none)"
        type="password"
        value={localModelApiKey}
        onChange={(event) => setLocalModelApiKey(event.target.value)}
        placeholder="sk-or-… (OpenRouter) · leave blank for Ollama/llama.cpp/LM Studio"
        autoComplete="off"
        spellCheck={false}
        className="font-mono"
      />
      <div className="flex items-center gap-2">
        <Button
          variant="primary"
          size="md"
          onClick={async () => {
            await window.api.settings.set({
              localBaseUrl: localBaseUrl.trim(),
              localModelId: localModelId.trim(),
              localModelApiKey: localModelApiKey.trim(),
            } as Record<string, unknown>);
            setLocalSaved(true);
            safeTimeout(() => setLocalSaved(false), 1500);
          }}
        >
          Save
        </Button>
        {localSaved && <span className="text-[11px] text-success">Saved</span>}
      </div>
    </div>
  );

  const kimiApiKeyPane = (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs text-text-secondary">
          Use Kimi K3 and other Moonshot models as main agents or workers. The key is stored locally with OS
          credential encryption and is never returned to the UI.
        </p>
        <Badge variant={moonshotApiKeySet ? 'success' : 'warn'}>{moonshotApiKeySet ? 'Key saved' : 'Needs key'}</Badge>
      </div>
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Input
            label={moonshotApiKeySet ? 'Replace API key' : 'API key'}
            type={moonshotReveal ? 'text' : 'password'}
            value={moonshotApiKey}
            onChange={(event) => setMoonshotApiKey(event.target.value)}
            placeholder={moonshotApiKeySet ? 'Paste a new key to replace the saved key' : 'Paste your Kimi API key'}
            autoComplete="off"
            spellCheck={false}
            error={moonshotError || undefined}
            className="font-mono"
          />
        </div>
        <Button variant="ghost" size="md" onClick={() => setMoonshotReveal((value) => !value)}>
          {moonshotReveal ? 'Hide' : 'Show'}
        </Button>
        <Button
          variant={moonshotApiKey.trim() ? 'primary' : moonshotApiKeySet ? 'danger' : 'secondary'}
          size="md"
          loading={moonshotSaving}
          disabled={!moonshotApiKey.trim() && !moonshotApiKeySet}
          onClick={saveMoonshot}
        >
          {moonshotSaved ? 'Saved' : moonshotApiKey.trim() ? 'Save key' : 'Remove key'}
        </Button>
      </div>
      <a
        href="https://platform.kimi.ai/console/api-keys"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-[11px] text-accent hover:text-accent-hover"
      >
        Get Kimi API key <ExternalLink size={10} />
      </a>
    </div>
  );

                                                                             
  const activeOpenai = openaiAccounts.find((a) => a.active);
  const openaiPlan = activeOpenai?.planType
    ? activeOpenai.planType.charAt(0).toUpperCase() + activeOpenai.planType.slice(1)
    : '';
  const openaiAuthPresentation = providerAuthPresentation({
    hasSavedAccount: openaiAccounts.length > 0,
    inferenceVerified: openaiInferenceVerified,
    needsReauth: openaiNeedsReauth });
  const openaiNeedsLogin = openaiAuthPresentation.action === 'sign-in'
    || openaiAuthPresentation.action === 'sign-in-again';
  const openaiStatusBadge = openaiAuthPresentation.connected
    ? `Connected${openaiPlan ? ` · ${openaiPlan}` : ''}`
    : openaiAuthPresentation.state === 'needs-reauth'
      ? 'Needs reauth'
      : openaiAuthPresentation.state === 'unverified'
        ? 'Not verified'
        : 'Not signed in';

  const providers: Array<{
    id: 'claude' | 'openai' | 'xai' | 'moonshot' | 'local';
    name: string;
    tagline: string;
    mark: React.ReactNode;
    badge: string;
    badgeTone: ProviderBadgeTone;
    action?: React.ReactNode;
    methods: Partial<Record<AccountMethodId, { label: string; pane: React.ReactNode }>>;
  }> = [
    {
      id: 'claude',
      name: 'Claude',
      tagline: 'Anthropic · subscription or Console API key',
      mark: <ClaudeMark size={15} />,
      badge: auth.signedIn && auth.mode === 'oauth'
        ? 'Signed in via Claude subscription'
        : apiKeySet
        ? 'API key set'
        : auth.savedIdentityCount > 0
        ? 'Signed out (saved identity)'
        : 'Not signed in',
      badgeTone: (auth.signedIn && auth.mode === 'oauth') || apiKeySet ? 'ok' : auth.savedIdentityCount > 0 ? 'accent' : 'muted',
      action: auth.signedIn || apiKeySet ? (
        <button
          onClick={() => openCard('claude', auth.signedIn && auth.mode === 'oauth' ? 'subscription' : 'apiKey')}
          aria-expanded={!!expandedCards.claude}
          aria-label={expandedCards.claude ? 'Hide Claude account settings' : 'Manage Claude account settings'}
          className={quietActionCls}
        >
          Manage
        </button>
      ) : (
        <button
          onClick={async () => {
            const ok = await acct.addAccount('claude');
            if (ok) openCard('claude', 'subscription');
          }}
          disabled={!!acct.busy}
          className={primaryActionCls}
        >
          {acct.busy?.provider === 'claude' && acct.busy.kind === 'add' ? (
            <Loader2 size={11} className="animate-spin" />
          ) : (
            <LogIn size={11} />
          )}
          Sign in with Claude
        </button>
      ),
      methods: {
        subscription: { label: 'Subscription', pane: claudeSavedIdentitiesPane },
        apiKey: { label: 'API key', pane: claudeApiKeyPane },
      },
    },
    {
      id: 'openai',
      name: 'ChatGPT',
      tagline: 'OpenAI Codex · subscription accounts',
      mark: <OpenAIMark size={15} />,
      badge: openaiStatusBadge,
      badgeTone: openaiAuthPresentation.connected ? 'ok' : openaiNeedsReauth ? 'accent' : 'muted',
      action: !openaiNeedsLogin ? (
        <button
          onClick={() => toggleCard('openai')}
          aria-expanded={!!expandedCards.openai}
          aria-label={expandedCards.openai ? 'Hide ChatGPT account settings' : 'Manage ChatGPT account settings'}
          className={quietActionCls}
        >
          Manage
        </button>
      ) : (
        <button onClick={() => void acct.addAccount('openai')} disabled={!!acct.busy} className={primaryActionCls}>
          {acct.busy?.provider === 'openai' && acct.busy.kind === 'add' ? (
            <Loader2 size={11} className="animate-spin" />
          ) : (
            <LogIn size={11} />
          )}
          {openaiAuthPresentation.label}
        </button>
      ),
      methods: {
        subscription: { label: 'Accounts', pane: openaiPane },
      },
    },
    {
      id: 'xai',
      name: 'Grok',
      tagline: 'xAI · subscription or API key',
      mark: <GrokMark size={15} />,
      badge:
        grokStatus === null
          ? 'Checking…'
          : grokStatus.mode === 'oauth'
          ? 'Signed in via Grok subscription'
          : grokStatus.mode === 'cli'
          ? 'Grok CLI fallback'
          : grokStatus.mode === 'apikey'
          ? 'Using API key'
          : 'Not signed in',
      badgeTone: grokStatus?.mode === 'oauth' || grokStatus?.mode === 'cli' ? 'ok' : grokStatus?.mode === 'apikey' ? 'accent' : 'muted',
      action:
        grokStatus?.signedIn ? (
          <button
            onClick={() => toggleCard('xai')}
            aria-expanded={!!expandedCards.xai}
            aria-label={expandedCards.xai ? 'Hide Grok account settings' : 'Manage Grok account settings'}
            className={quietActionCls}
          >
            Manage
          </button>
        ) : (
          <button onClick={() => openCard('xai', 'subscription')} className={primaryActionCls}>
            <LogIn size={11} />
            Sign in
          </button>
        ),
      methods: {
        subscription: { label: 'Subscription', pane: xaiSubscriptionPane },
        apiKey: { label: 'API key', pane: xaiApiKeyPane },
      },
    },
    {
      id: 'moonshot',
      name: 'Kimi',
      tagline: 'Moonshot AI · subscription or API key',
      mark: <KimiMark size={14} />,
      badge:
        kimiStatus === null
          ? 'Checking…'
          : kimiStatus.mode === 'oauth'
          ? 'Signed in via Kimi subscription'
          : kimiStatus.mode === 'cli'
          ? 'Kimi CLI fallback'
          : kimiStatus.mode === 'apikey'
          ? 'Using API key'
          : 'Not signed in',
      badgeTone: kimiStatus?.mode === 'oauth' || kimiStatus?.mode === 'cli' ? 'ok' : kimiStatus?.mode === 'apikey' ? 'accent' : 'muted',
      action:
        kimiStatus?.signedIn ? (
          <button
            onClick={() => toggleCard('moonshot')}
            aria-expanded={!!expandedCards.moonshot}
            aria-label={expandedCards.moonshot ? 'Hide Kimi account settings' : 'Manage Kimi account settings'}
            className={quietActionCls}
          >
            Manage
          </button>
        ) : (
          <button onClick={() => openCard('moonshot', 'subscription')} className={primaryActionCls}>
            <LogIn size={11} />
            Sign in
          </button>
        ),
      methods: {
        subscription: { label: 'Subscription', pane: kimiSubscriptionPane },
        apiKey: { label: 'API key', pane: kimiApiKeyPane },
      },
    },
    {
      id: 'local' as const,
      name: 'Local',
      tagline: 'Your machine · llama.cpp, Ollama, or LM Studio',
      mark: <Cpu size={15} />,
      badge: localBaseUrl.trim() ? 'Custom endpoint' : 'Default endpoint',
      badgeTone: 'ok' as ProviderBadgeTone,
      action: (
        <button
          onClick={() => openCard('local', 'apiKey')}
          aria-expanded={!!expandedCards.local}
          aria-label={expandedCards.local ? 'Hide local model settings' : 'Manage local model settings'}
          className={quietActionCls}
        >
          Manage
        </button>
      ),
      methods: {
        apiKey: { label: 'Server', pane: localRunnerPane },
      },
    },
  ];

  return (
    <section className="mb-8">
      <h2 className="text-base font-semibold mb-1">Providers</h2>
      <p className="text-xs text-text-tertiary mb-3.5">
        Claude signs in with your subscription (or a Console API key). ChatGPT, Grok, and Kimi use their supported sign-in or API-key options.
      </p>
      <div className="space-y-2.5">
        {providers.map((p) => {
          const methodIds = (['subscription', 'apiKey'] as const).filter((m) => p.methods[m]);
          const activeMethod: AccountMethodId = p.methods[cardMethod[p.id] || methodIds[0]]
            ? cardMethod[p.id] || methodIds[0]
            : methodIds[0];
          return (
            <ProviderCard
              key={p.id}
              id={p.id}
              name={p.name}
              tagline={p.tagline}
              mark={p.mark}
              badge={p.badge}
              badgeTone={p.badgeTone}
              action={p.action}
              expanded={!!expandedCards[p.id]}
              onToggle={() => toggleCard(p.id)}
            >
              {methodIds.length > 1 && (
                <ProviderMethodSwitch
                  value={activeMethod}
                  onChange={(m) => setCardMethod((v) => ({ ...v, [p.id]: m }))}
                  methods={methodIds.map((m) => ({ id: m, label: p.methods[m]!.label }))}
                />
              )}
              {p.methods[activeMethod]?.pane}
            </ProviderCard>
          );
        })}
      </div>
    </section>
  );
}

function requireSavedReceipt(receipt: boolean, message: string): void {
  if (receipt !== true) throw new Error(message);
}

function PrivacyTab() {
  const ask = usePrompt();
  const advanced = useAdvancedMode();
  const [contentProtection, setContentProtection] = useState(false);
  const [incognito, setIncognito] = useState(false);
  const [historyEnabled, setHistoryEnabled] = useState(true);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [privacyErr, setPrivacyErr] = useState<string | null>(null);
  const [privacyLoaded, setPrivacyLoaded] = useState(false);
  const [privacyWriteBusy, setPrivacyWriteBusy] = useState<string | null>(null);
  const privacyWriteRef = useRef<string | null>(null);
  const beginPrivacyWrite = (key: string): string | null => {
    if (privacyWriteRef.current) return null;
    const id = `${key}:${Date.now()}:${Math.random()}`;
    privacyWriteRef.current = id;
    setPrivacyWriteBusy(key);
    setPrivacyErr(null);
    return id;
  };
  const finishPrivacyWrite = (id: string) => {
    if (privacyWriteRef.current !== id) return;
    privacyWriteRef.current = null;
    setPrivacyWriteBusy(null);
  };
  const reportPrivacyFailure = useCallback((what: string, error: unknown) =>
    setPrivacyErr(`${what}: ${error instanceof Error ? error.message : String(error)}`), []);
  const loadPrivacySettings = useCallback(() => {
    setPrivacyErr(null);
    setPrivacyLoaded(false);
    window.api.settings
      .get()
      .then((s) => {
        setContentProtection(!!s.contentProtection);
        setIncognito(!!s.incognito);
        setHistoryEnabled(s.historyEnabled !== false);
        setPrivacyLoaded(true);
      })
      .catch((error) => {
        setPrivacyLoaded(false);
        reportPrivacyFailure('Could not read your privacy settings, so the controls below are locked', error);
      });
  }, [reportPrivacyFailure]);
  useEffect(() => {
    loadPrivacySettings();
                                                                          
                                                
    const off = window.api.window.onIncognitoChanged?.((on) => setIncognito(on));
    return () => off?.();
  }, [loadPrivacySettings]);
  return (
    <>
      {privacyErr && (
        <div role="alert" className="mb-3 flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
          <AlertCircle size={13} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{privacyErr}</span>
          {!privacyLoaded && <Button variant="ghost" size="sm" onClick={loadPrivacySettings}>Retry</Button>}
        </div>
      )}
      <Section title="Window privacy">
        <Row
          label="Hide window from screen capture"
          hint="Stops screen-recording and screen-sharing tools from seeing this window. Leave it off if you use Apex to control your own computer."
          control={
            <Toggle
              checked={contentProtection}
              disabled={!privacyLoaded || privacyWriteBusy !== null}
              onChange={async (v) => {
                const writeId = beginPrivacyWrite('contentProtection');
                if (!writeId) return;
                const previous = contentProtection;
                setContentProtection(v);
                try {
                  const receipt = await window.api.window.setContentProtection(v);
                  requireSavedReceipt(receipt, 'Apex did not confirm contentProtection was saved.');
                } catch (error) {
                  if (privacyWriteRef.current === writeId) {
                    setContentProtection(previous);
                    reportPrivacyFailure('Could not save screen-capture protection', error);
                  }
                } finally {
                  finishPrivacyWrite(writeId);
                }
              }}
            />
          }
        />
        <Row
          label="Incognito mode"
          hint="Skips persistence of new conversation history. Toggle off to resume normal."
          control={
            <Toggle
              checked={incognito}
              disabled={!privacyLoaded || privacyWriteBusy !== null}
              onChange={async (v) => {
                const writeId = beginPrivacyWrite('incognito');
                if (!writeId) return;
                const previous = incognito;
                setIncognito(v);
                try {
                  const receipt = await window.api.window.setIncognitoMode(v);
                  requireSavedReceipt(receipt, 'Apex did not confirm setIncognitoMode was saved.');
                } catch (error) {
                  if (privacyWriteRef.current === writeId) {
                    setIncognito(previous);
                    reportPrivacyFailure('Could not save incognito mode', error);
                  }
                } finally {
                  finishPrivacyWrite(writeId);
                }
              }}
            />
          }
        />
      </Section>
      <ComputerUseSection />
      {                                                                       
                                                                      }
      {advanced && <ActionLedgerSection />}
      <Section title="Data">
        <Row
          label="Store conversation history locally"
          hint="Sessions saved to userData/store.json. Tokens encrypted via OS keychain (DPAPI on Windows)."
          control={
            <Toggle
              checked={historyEnabled}
              disabled={!privacyLoaded || privacyWriteBusy !== null}
              onChange={async (v) => {
                const writeId = beginPrivacyWrite('historyEnabled');
                if (!writeId) return;
                const previous = historyEnabled;
                setHistoryEnabled(v);
                try {
                  const receipt = await window.api.settings.set({ historyEnabled: v });
                  requireSavedReceipt(receipt, 'Apex did not confirm historyEnabled was saved.');
                } catch (error) {
                  if (privacyWriteRef.current === writeId) {
                    setHistoryEnabled(previous);
                    reportPrivacyFailure('Could not save local history storage', error);
                  }
                } finally {
                  finishPrivacyWrite(writeId);
                }
              }}
            />
          }
        />
      </Section>
      <Section title="Local data">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => window.api.app.openUserData()}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary transition inline-flex items-center gap-1.5"
          >
            Open userData folder <ExternalLink size={11} />
          </button>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'trust' }))}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary transition"
          >
            Manage trusted folders
          </button>
          <button
            onClick={async () => {
              setBackupMsg(null);
              const r = await window.api.backup.exportUserData();
              if (r.canceled) return;
              setBackupMsg(r.ok ? `Backup exported: ${r.files || 0} files.` : `Backup failed: ${r.error || 'unknown error'}`);
            }}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary transition"
          >
            Export backup
          </button>
          <button
            onClick={async () => {
              const ok = await ask.confirm(
                'Restore a Apex backup into this app data folder? A pre-restore copy will be made first. Restart the app after restore.',
                { okLabel: 'Restore', danger: true },
              );
              if (!ok) return;
              setBackupMsg(null);
              const r = await window.api.backup.restoreUserData();
              if (r.canceled) return;
              setBackupMsg(
                r.ok
                  ? `Backup restored: ${r.files || 0} files. Pre-restore copy: ${r.preRestorePath || '(unknown)'}`
                  : `Restore failed: ${r.error || 'unknown error'}`,
              );
            }}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-danger/10 hover:text-danger border border-border-subtle text-text-secondary transition"
          >
            Restore backup
          </button>
          <button
            onClick={async () => {
              const passphrase = await ask.prompt(
                'Choose a passphrase for this encrypted sync archive. Keep it somewhere safe; it cannot be recovered.',
                { title: 'Encrypted sync', placeholder: 'At least 8 characters', inputType: 'password', okLabel: 'Export' },
              );
              if (!passphrase) return;
              setBackupMsg(null);
              const r = await window.api.sync.exportEncrypted(passphrase);
              if (r.canceled) return;
              setBackupMsg(r.ok ? `Encrypted sync exported: ${r.files || 0} files.` : `Encrypted sync failed: ${r.error || 'unknown error'}`);
            }}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary transition"
          >
            Export encrypted sync
          </button>
          <button
            onClick={async () => {
              const ok = await ask.confirm(
                'Import an encrypted sync archive into this app data folder? A pre-import copy will be made first. Restart the app after import.',
                { okLabel: 'Import', danger: true },
              );
              if (!ok) return;
              const passphrase = await ask.prompt(
                'Enter the passphrase for the encrypted sync archive.',
                { title: 'Encrypted sync', placeholder: 'Archive passphrase', inputType: 'password', okLabel: 'Import' },
              );
              if (!passphrase) return;
              setBackupMsg(null);
              const r = await window.api.sync.importEncrypted(passphrase);
              if (r.canceled) return;
              setBackupMsg(
                r.ok
                  ? `Encrypted sync imported: ${r.files || 0} files. Pre-import copy: ${r.preRestorePath || '(unknown)'}`
                  : `Encrypted sync import failed: ${r.error || 'unknown error'}`,
              );
            }}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-danger/10 hover:text-danger border border-border-subtle text-text-secondary transition"
          >
            Import encrypted sync
          </button>
        </div>
        <p className="mt-2 text-[11px] text-text-tertiary">
          Encrypted sync writes a passphrase-protected local archive and excludes OAuth tokens, OS keychain data, and credential blobs. S3/Dropbox upload requires user-provided credentials before cloud transfer can run.
        </p>
        {backupMsg && <p className="mt-2 text-[11px] text-text-tertiary break-words">{backupMsg}</p>}
      </Section>
    </>
  );
}

                                                 
                                                                             
                                                                     
                                                                               
function ComputerUseSection() {
  const [apps, setApps] = useState<Record<string, ComputerUseAppPolicy>>({});
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [ledgerEntries, setLedgerEntries] = useState<ComputerUseLedgerEntry[] | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  async function refresh() {
    setLoading(true);
    setErr(null);
    try {
      const r = await window.api.computerUsePolicy.list();
      if (r.ok) setApps(r.apps || {});
      else setErr('Could not load stored app policies.');
    } catch {
      setErr('Could not load stored app policies.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function changePolicy(appId: string, policy: 'allow-always' | 'deny' | null) {
    setErr(null);
    try {
      const r = await window.api.computerUsePolicy.set(appId, policy);
      if (r.ok && r.apps) setApps(r.apps);
      else if (r.ok) await refresh();
      else setErr(r.error || 'Could not update the app policy.');
    } catch {
      setErr('Could not update the app policy.');
    }
  }

  async function loadLedger() {
    setLedgerLoading(true);
    try {
      const r = await window.api.computerUsePolicy.ledger(200);
                                                 
      setLedgerEntries(r.ok ? [...(r.entries || [])].sort((a, b) => b.ts - a.ts) : []);
    } catch {
      setLedgerEntries([]);
    } finally {
      setLedgerLoading(false);
    }
  }

  const appIds = Object.keys(apps).sort((a, b) => a.localeCompare(b));

  return (
    <Section title="Computer use">
      <p className="text-[11px] text-text-tertiary -mt-1">
        Per-app permissions for agent-driven desktop control (screen actions, opening or embedding native apps). "Always allow"
        skips the permission prompt for that app; "Deny" blocks it. Clearing a decision means you get asked again next time.
      </p>
      <div className="flex items-center justify-between gap-4">
        <div className="text-sm text-text-primary">Stored app decisions</div>
        <button
          onClick={refresh}
          disabled={loading}
          className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary transition inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw size={11} className={loading ? 'animate-spin' : undefined} /> Refresh
        </button>
      </div>
      {err && <p className="text-[11px] text-danger break-words">{err}</p>}
      {loading && appIds.length === 0 ? (
        <p className="text-[11px] text-text-tertiary">Loading…</p>
      ) : appIds.length === 0 ? (
        <p className="text-[11px] text-text-tertiary">
          No stored decisions yet. When an agent asks to control a desktop app and you choose "always" or "never", the
          decision is saved here for review.
        </p>
      ) : (
        <div className="rounded-md border border-border-subtle divide-y divide-[var(--hairline)]">
          {appIds.map((appId) => {
            const p = apps[appId];
            return (
              <div key={appId} className="flex items-center justify-between gap-4 px-3 py-2">
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-text-primary truncate" title={appId}>{appId}</div>
                  <div className="text-[11px] text-text-tertiary mt-0.5">
                    {p.policy === 'allow-always' ? 'Always allowed' : 'Denied'}
                    {p.updatedAt ? ` · updated ${new Date(p.updatedAt).toLocaleString()}` : ''}
                  </div>
                </div>
                <div className="shrink-0 inline-flex items-center gap-2">
                  <Select
                    size="sm"
                    value={p.policy}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === 'allow-always' || v === 'deny') changePolicy(appId, v);
                    }}
                  >
                    <option value="allow-always">Always allow</option>
                    <option value="deny">Deny</option>
                  </Select>
                  <button
                    onClick={() => changePolicy(appId, null)}
                    title="Clear this stored decision (ask again next time)"
                    className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-danger/10 hover:text-danger border border-border-subtle text-text-secondary transition inline-flex items-center gap-1.5"
                  >
                    <Trash2 size={11} /> Clear
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div>
        <button
          onClick={() => {
            const next = !ledgerOpen;
            setLedgerOpen(next);
            if (next && ledgerEntries === null) loadLedger();
          }}
          className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary transition"
        >
          {ledgerOpen ? 'Hide action ledger' : 'View action ledger'}
        </button>
        {ledgerOpen && (
          <div className="mt-2">
            <p className="text-[11px] text-text-tertiary mb-1.5">
              Recent gated desktop actions (read-only, newest first, last 200).
            </p>
            {ledgerLoading ? (
              <p className="text-[11px] text-text-tertiary">Loading…</p>
            ) : !ledgerEntries || ledgerEntries.length === 0 ? (
              <p className="text-[11px] text-text-tertiary">No gated desktop actions recorded yet.</p>
            ) : (
              <div className="rounded-md border border-border-subtle max-h-64 overflow-y-auto">
                <table className="w-full text-[11px]">
                  <thead className="sticky top-0 bg-bg-input text-text-tertiary">
                    <tr>
                      <th className="text-left font-medium px-2 py-1.5">Time</th>
                      <th className="text-left font-medium px-2 py-1.5">App</th>
                      <th className="text-left font-medium px-2 py-1.5">Action</th>
                      <th className="text-left font-medium px-2 py-1.5">Verdict</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--hairline)]">
                    {ledgerEntries.map((e, i) => (
                      <tr key={`${e.ts}-${i}`}>
                        <td className="px-2 py-1.5 text-text-tertiary whitespace-nowrap">{new Date(e.ts).toLocaleString()}</td>
                        <td className="px-2 py-1.5 text-text-secondary break-all">{e.appId}</td>
                        <td className="px-2 py-1.5 text-text-secondary break-all">{e.tool}{e.action ? ` · ${e.action}` : ''}</td>
                        <td className={`px-2 py-1.5 whitespace-nowrap ${/deny|block/i.test(e.decision) ? 'text-danger' : 'text-text-secondary'}`}>
                          {e.decision}{e.mode ? ` (${e.mode})` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </Section>
  );
}

function BillingTab() {
  return (
    <Section title="Billing">
      <div className="rounded-lg bg-bg-panel border border-border-subtle p-4 text-sm text-text-secondary">
        <p>Your Claude subscription or Anthropic API key pays for Claude messages.</p>
        {                                                                    
                                                                           
                                                                           
                                                                          }
        <p className="mt-1 text-[11px] text-text-tertiary">
          Claude inference uses your subscription sign-in (claude_code scope) or an Anthropic Console API key.
        </p>
        {                                                                     
                                                                           }
        <a
          href="https://claude.ai/settings/billing"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 text-accent hover:text-accent-hover inline-flex items-center gap-1"
        >
          Manage billing at claude.ai <ExternalLink size={10} />
        </a>
      </div>
    </Section>
  );
}

   
                                                           
                                                                              
                                                                               
   
function UsageTab() {
  const [usage, setUsage] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [usageError, setUsageError] = useState<string | null>(null);
  async function refresh() {
    setLoading(true);
    setUsageError(null);
    try {
      const uv = await window.api.account.usage().catch(() => null);
      if (uv?.ok) {
        const data = uv.data || {};
        setUsage(data);
        setLastUpdated(Date.now());
      } else {
        setUsageError(uv?.error || 'No Claude Console API-key usage snapshot is available yet.');
      }
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);

                                                                               
                                                                        
                                                                            
  const planName: string =
    usage?.plan?.display_name ||
    usage?.plan_display_name ||
    usage?.subscription?.plan_display_name ||
    '';

                                                                              
  const session = usage?.current_session || usage?.session || null;
  const sessionPct = pickPct(session?.percent_used, session?.used, session?.limit);
  const sessionResetIn = pickResetTime(session?.resets_at || session?.reset_at);

                                                                          
  const weekly: Array<{ key: string; label: string; sub?: string; pct: number; resetAt?: string }> = [];
  if (Array.isArray(usage?.weekly_limits)) {
    for (const b of usage.weekly_limits) {
      weekly.push({
        key: b.key || b.label || 'bucket',
        label: b.display_name || b.label || b.key,
        sub: b.subtitle || b.description,
        pct: typeof b.percent_used === 'number' ? Math.round(b.percent_used) : 0,
        resetAt: b.resets_at || b.reset_at,
      });
    }
  }

  return (
    <>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-base font-semibold">
          Claude usage{' '}
          <span className="text-accent text-sm font-normal ml-1">{planName || 'not reported'}</span>
        </h2>
      </div>
      {                                                                       
                                                                              
                                                                               
                                                           }
      <p className="mb-4 text-[12px] text-text-tertiary">
        Claude Console API-key limit snapshot. Updates passively after successful Claude Console API-key turns.
        Apex never sends a billing probe.
      </p>

      {usageError && (
        <div role="status" className="mb-4 rounded-md bg-warn/10 px-3 py-2 text-[11px] text-warn">
          {usageError}
        </div>
      )}

      {session && (
        <UsageBar
          label="Current session"
          sub={sessionResetIn ? `Resets in ${sessionResetIn}` : 'Resets in current session window'}
          pct={sessionPct}
        />
      )}

      <div className="mt-6 mb-3">
        <div className="text-base font-semibold">Weekly limits</div>
        <a
          href="https://support.claude.com/en/articles/11145838-using-claude-code-with-your-anthropic-console-account"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[12px] text-accent hover:underline inline-flex items-center gap-0.5 mt-1"
        >
          Learn more about usage limits <ExternalLink size={10} />
        </a>
      </div>

      {weekly.length > 0 ? (
        <div className="space-y-3">
          {weekly.map((b) => (
          <UsageBar
            key={b.key}
            label={b.label}
            sub={
              b.resetAt
                ? `Resets ${new Date(b.resetAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`
                : b.sub || (b.pct === 0 ? `You haven't used ${b.label} yet` : undefined)
            }
            pct={b.pct}
          />
          ))}
        </div>
      ) : (
                                                                                
                                                                     
        <EmptyState
          icon={<Gauge size={20} aria-hidden="true" />}
          title="No weekly limit data yet"
          description="It appears after your first few messages."
          action={
            <Button variant="secondary" size="sm" onClick={refresh} loading={loading} leftIcon={<RefreshCw size={12} />}>
              Refresh
            </Button>
          }
        />
      )}

      <div className="mt-4 flex items-center gap-2 text-[11px] text-text-tertiary">
        {lastUpdated && (
          <span>
            Last updated:{' '}
            <span className="text-text-secondary">
              {formatRelative(lastUpdated)}
            </span>
          </span>
        )}
        {                                                                   }
        {weekly.length > 0 && (
          <Button variant="ghost" size="sm" onClick={refresh} loading={loading} leftIcon={<RefreshCw size={12} />}>
            Refresh
          </Button>
        )}
      </div>

      <div className="mt-8 mb-3">
        <div className="text-base font-semibold">ChatGPT usage</div>
      </div>
      <div className="text-[13px] text-text-secondary mb-3">
        Your ChatGPT limits and recent activity live in the usage panel, next to the Claude numbers above.
      </div>
      <button
        onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'usage' }))}
        className="text-[12px] text-accent hover:underline inline-flex items-center gap-1"
      >
        Open provider usage panel <ExternalLink size={10} />
      </button>

      {                                                                    
                                                                          }
      <UsageStatsPanel />
    </>
  );
}

                                                                               
function UsageBar({
  label,
  sub,
  pct,
  rightText,
}: {
  label: string;
  sub?: string;
  pct: number;
  rightText?: string;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <div>
          <div className="text-[14px] font-semibold text-text-primary">{label}</div>
          {sub && <div className="text-[12px] text-text-tertiary">{sub}</div>}
        </div>
        <div className="text-[12px] text-text-secondary tabular-nums whitespace-nowrap">
          {rightText || `${clamped}% used`}
        </div>
      </div>
      <div className="w-full h-1.5 bg-bg-input rounded-full overflow-hidden">
        <div
          className="h-full bg-accent transition-all"
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

function pickPct(
  explicit: unknown,
  used: unknown,
  limit: unknown,
): number {
  if (typeof explicit === 'number') return Math.round(explicit);
  if (typeof used === 'number' && typeof limit === 'number' && limit > 0) {
    return Math.round((used / limit) * 100);
  }
  return 0;
}

function pickResetTime(iso: string | undefined): string | null {
  let ts: number | null = null;
  if (iso) ts = new Date(iso).getTime();
  if (!ts) return null;
  const mins = Math.max(0, Math.round((ts - Date.now()) / 60000));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr`;
  return `${Math.round(hrs / 24)} d`;
}

function formatRelative(ts: number): string {
  const diff = Date.now() - ts;
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins === 1) return '1 minute ago';
  if (mins < 60) return `${mins} minutes ago`;
  const hrs = Math.round(mins / 60);
  if (hrs === 1) return '1 hour ago';
  if (hrs < 24) return `${hrs} hours ago`;
  return new Date(ts).toLocaleString();
}

function CapabilitiesTab() {
  const { toolsEnabledDefault } = useSessions();
  const advanced = useAdvancedMode();
  const [sandboxMode, setSandboxMode] = useState<'host' | 'sandbox-preferred' | 'sandbox-required'>('sandbox-preferred');
  const [autoScreenshotOnNavigate, setAutoScreenshotOnNavigate] = useState(false);
  const [cancelStreamOnSessionSwitch, setCancelStreamOnSessionSwitch] = useState(false);
  const [ioErr, setIoErr] = useState<string | null>(null);
                                                                                
                                                                                  
                                                                         
                                                                    
  const [policyUnknown, setPolicyUnknown] = useState(false);
  const [capabilityLoaded, setCapabilityLoaded] = useState(false);
  const [capabilityWriteBusy, setCapabilityWriteBusy] = useState<string | null>(null);
  const capabilityWriteRef = useRef<string | null>(null);
  const beginCapabilityWrite = (key: string): string | null => {
    if (capabilityWriteRef.current) return null;
    const id = `${key}:${Date.now()}:${Math.random()}`;
    capabilityWriteRef.current = id;
    setCapabilityWriteBusy(key);
    setIoErr(null);
    return id;
  };
  const finishCapabilityWrite = (id: string) => {
    if (capabilityWriteRef.current !== id) return;
    capabilityWriteRef.current = null;
    setCapabilityWriteBusy(null);
  };
  const reportIoFailure = useCallback((what: string, e: unknown) =>
    setIoErr(`${what}: ${e instanceof Error ? e.message : String(e)}`), []);
  const loadCapabilitySettings = useCallback(() => {
    setIoErr(null);
    setCapabilityLoaded(false);
    window.api.settings
      .get()
      .then((s: any) => {
        setSandboxMode(s.sandboxMode === 'host' || s.sandboxMode === 'sandbox-required' ? s.sandboxMode : 'sandbox-preferred');
        setAutoScreenshotOnNavigate(!!s.autoScreenshotOnNavigate);
        setCancelStreamOnSessionSwitch(!!s.cancelStreamOnSessionSwitch);
        setPolicyUnknown(false);
        setCapabilityLoaded(true);
      })
      .catch((e) => {
        setPolicyUnknown(true);
        setCapabilityLoaded(false);
        reportIoFailure('Could not read your capability settings, so the sandbox policy below is NOT your saved value', e);
      });
  }, [reportIoFailure]);
  useEffect(() => {
    loadCapabilitySettings();
  }, [loadCapabilitySettings]);
  return (
    <>
      {ioErr && (
        <div role="alert" className="mb-3 flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
          <AlertCircle size={13} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{ioErr}</span>
          <Button variant="ghost" size="sm" onClick={() => loadCapabilitySettings()}>Retry</Button>
        </div>
      )}
      <Section title="What Apex can do">
        <Row
          label="Let Apex use your computer in new chats"
          hint="Run commands, read and write files, and use the built-in browser. Your permission setting still decides what happens without asking."
          control={
            <Toggle
              checked={toolsEnabledDefault}
              disabled={!capabilityLoaded || capabilityWriteBusy !== null}
              onChange={async (v) => {
                                                                          
                                                                          
                                                                    
                const writeId = beginCapabilityWrite('toolsEnabledDefault');
                if (!writeId) return;
                const previous = toolsEnabledDefault;
                useSessions.setState({ toolsEnabledDefault: v });
                try {
                  const receipt = await window.api.settings.set({ toolsEnabledDefault: v });
                  requireSavedReceipt(receipt, 'Apex did not confirm toolsEnabledDefault was saved.');
                } catch (error) {
                  if (capabilityWriteRef.current === writeId) {
                    useSessions.setState({ toolsEnabledDefault: previous });
                    reportIoFailure('Could not save the default agent-tools setting', error);
                  }
                } finally {
                  finishCapabilityWrite(writeId);
                }
              }}
            />
          }
        />
        <Row
          label="Take pictures of web pages"
          hint="Apex can capture what the browser is showing so it can look at the page."
          control={<span className="text-xs text-success">On</span>}
        />
        <Row
          label="Take a picture after every page it opens"
          hint="Apex sees each page it opens without being asked to look."
          control={
            <Toggle
              checked={autoScreenshotOnNavigate}
              disabled={!capabilityLoaded || capabilityWriteBusy !== null}
              onChange={async (v) => {
                const writeId = beginCapabilityWrite('autoScreenshotOnNavigate');
                if (!writeId) return;
                const previous = autoScreenshotOnNavigate;
                setAutoScreenshotOnNavigate(v);
                try {
                  const receipt = await window.api.settings.set({ autoScreenshotOnNavigate: v });
                  requireSavedReceipt(receipt, 'Apex did not confirm autoScreenshotOnNavigate was saved.');
                } catch (error) {
                  if (capabilityWriteRef.current === writeId) {
                    setAutoScreenshotOnNavigate(previous);
                    reportIoFailure('Could not save the auto-screenshot setting', error);
                  }
                } finally {
                  finishCapabilityWrite(writeId);
                }
              }}
            />
          }
        />
        <Row
          label="Run code on web pages"
          hint="Lets Apex act on a page the way you would, which is powerful and worth watching."
          control={<span className="text-xs text-warn">Asks first</span>}
        />
        {                                                                   
                                                               }
        {advanced && (
        <>
        {                                                                  
                                                                          }
        <Row
          label="Run commands in a safe container when possible"
          hint="Choose whether commands may fall back to running directly on this computer when a container is not available. Sandbox required means: Refuse to run sandboxed commands on the host if Docker is unavailable."
          control={
            <Select
              size="sm"
              value={sandboxMode}
              aria-label="Sandbox execution policy"
              disabled={policyUnknown || !capabilityLoaded || capabilityWriteBusy !== null}
              onChange={async (e) => {
                const mode = e.target.value as 'host' | 'sandbox-preferred' | 'sandbox-required';
                const writeId = beginCapabilityWrite('sandboxMode');
                if (!writeId) return;
                const previous = sandboxMode;
                setSandboxMode(mode);
                try {
                  const receipt = await window.api.settings.set({ sandboxMode: mode });
                  requireSavedReceipt(receipt, 'Apex did not confirm sandboxMode was saved.');
                } catch (error) {
                  if (capabilityWriteRef.current === writeId) {
                    setSandboxMode(previous);
                    reportIoFailure('Could not save the sandbox execution policy, so it is unchanged', error);
                  }
                } finally {
                  finishCapabilityWrite(writeId);
                }
              }}
            >
              <option value="host">Host</option>
              <option value="sandbox-preferred">Sandbox preferred</option>
              <option value="sandbox-required">Sandbox required</option>
            </Select>
          }
        />
        <Row
          label="Stop the reply when you switch chats"
          hint="Leaving a chat that is still answering ends that answer instead of letting it finish in the background."
          control={
            <Toggle
              checked={cancelStreamOnSessionSwitch}
              disabled={!capabilityLoaded || capabilityWriteBusy !== null}
              onChange={async (v) => {
                const writeId = beginCapabilityWrite('cancelStreamOnSessionSwitch');
                if (!writeId) return;
                const previous = cancelStreamOnSessionSwitch;
                setCancelStreamOnSessionSwitch(v);
                try {
                  const receipt = await window.api.settings.set({ cancelStreamOnSessionSwitch: v });
                  requireSavedReceipt(receipt, 'Apex did not confirm cancelStreamOnSessionSwitch was saved.');
                } catch (error) {
                  if (capabilityWriteRef.current === writeId) {
                    setCancelStreamOnSessionSwitch(previous);
                    reportIoFailure('Could not save the cancel-on-switch setting', error);
                  }
                } finally {
                  finishCapabilityWrite(writeId);
                }
              }}
            />
          }
        />
        </>
        )}
      </Section>
      <OfflineSection />
    </>
  );
}

interface PluginHealthEntry {
  name: string;
  enabled: boolean;
  manifestError?: string;
  sourceUrl?: string;
}

function connectorState(
  server: MCPServer | undefined,
  status: ConnectorRuntimeStatus | undefined,
): { label: string; variant: 'success' | 'warn' | 'danger' | 'neutral'; dot: string } {
  if (status?.error) return { label: 'Needs attention', variant: 'danger', dot: 'bg-danger' };
  if (status?.ready) return { label: 'Ready', variant: 'success', dot: 'bg-success' };
  if (status?.running) return { label: 'Starting', variant: 'warn', dot: 'bg-warn' };
  if (server?.enabled === false) return { label: 'Disabled', variant: 'neutral', dot: 'bg-text-muted' };
  return { label: 'Stopped', variant: 'neutral', dot: 'bg-text-muted' };
}

   
                                            
  
                                                                           
                                                                               
                                                                                
   
function ConnectorSpendGrantCard({ connectors }: { connectors: string[] }) {
  const [grants, setGrants] = useState<ConnectorSpendGrant[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const list = await window.api.connectorGrant?.list?.();
      setGrants(Array.isArray(list) ? list : []);
    } catch {
      setGrants([]);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

                                                                                
                                                               
  const names = Array.from(new Set([...connectors, ...grants.map((g) => g.connector)]))
    .sort((a, b) => a.localeCompare(b));
  if (names.length === 0) return null;

  async function toggle(connector: string, granted: boolean) {
    setBusy(connector);
    setError(null);
    try {
      const result = await window.api.connectorGrant.set(connector, granted);
      if (!result?.ok && result?.error && result.error !== 'cancelled') {
        setError(result.error);
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-6 rounded-lg border border-border-subtle bg-bg-panel p-4">
      <div className="flex items-start gap-3">
        <ShieldAlert size={15} className="mt-0.5 shrink-0 text-warn" aria-hidden />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-text-primary">Spend authorization</h3>
          <p className="mt-1 text-xs leading-relaxed text-text-secondary">
            Off by default. Turn this on for a connector and the agent may move real money through it
            without asking you first. Every spend is still checked by the safety verifier, written to
            the durable action ledger, and announced with a notification, so you see each one after
            the fact. Calls that return credentials or change account access stay blocked either way.
          </p>
        </div>
      </div>

      <ul className="mt-3 divide-y divide-border-subtle" aria-label="Connector spend grants">
        {names.map((name) => {
          const grant = grants.find((entry) => entry.connector === name) || null;
          return (
            <li key={name} className="flex items-center justify-between gap-4 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm text-text-primary">{name}</span>
                  {grant && <Badge variant="warn">Can spend</Badge>}
                </div>
                <div className="mt-0.5 text-[11px] text-text-tertiary">
                  {grant
                    ? `Granted ${new Date(grant.grantedAt).toLocaleString()} - money-moving calls execute with a durable record.`
                    : 'Money-moving calls are denied.'}
                </div>
              </div>
              <Switch
                checked={!!grant}
                disabled={busy === name}
                aria-busy={busy === name}
                onCheckedChange={(value) => void toggle(name, value)}
                aria-label={`Allow ${name} to move money`}
              />
            </li>
          );
        })}
      </ul>

      {error && <div role="alert" className="mt-3 text-xs text-danger">{error}</div>}
    </div>
  );
}

                                                                              
function TrustedDeployReceiptsCard() {
  const [receipts, setReceipts] = useState<TrustedDeployReceipt[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const list = await window.api.deployReceipt?.list?.();
      setReceipts(Array.isArray(list) ? list : []);
    } catch {
      setError('Could not read trusted deploys.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const revoke = useCallback(async (id: string) => {
    setBusy(id);
    setError('');
    try {
      const result = await window.api.deployReceipt.revoke(id);
      if (!result?.ok) setError(result?.error || 'Could not revoke that deploy authorization.');
      await load();
    } catch {
      setError('Could not revoke that deploy authorization.');
    } finally {
      setBusy(null);
    }
  }, [load]);

  return (
    <div className="mt-4 rounded-lg border border-border-subtle p-3">
      <div className="text-sm font-medium text-text-primary">Trusted deploys</div>
      <div className="mt-0.5 text-[11px] text-text-tertiary">
        Each receipt lets the agent run ONE exact deploy command shape, in ONE workspace, until it expires.
        Receipts are created only by confirming the native prompt when a deploy is attempted in a prompting
        permission mode - never from chat, and never by an agent.
      </div>
      {receipts.length === 0 ? (
        <div className="mt-3 text-xs text-text-tertiary">No deploy is authorized. Deploys stay verifier-gated.</div>
      ) : (
        <ul className="mt-2 divide-y divide-border-subtle">
          {receipts.map((receipt) => (
            <li key={receipt.id} className="flex items-center justify-between gap-4 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm text-text-primary">{receipt.canonicalCommand}</span>
                  <Badge variant="warn">Autonomous</Badge>
                </div>
                <div className="mt-0.5 truncate text-[11px] text-text-tertiary">
                  {receipt.shape} - {receipt.workspaceDir} - expires {new Date(receipt.expiresAt).toLocaleString()}
                </div>
              </div>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy === receipt.id}
                aria-busy={busy === receipt.id}
                onClick={() => void revoke(receipt.id)}
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error && <div role="alert" className="mt-3 text-xs text-danger">{error}</div>}
    </div>
  );
}

function ConnectorsTab() {
  const [servers, setServers] = useState<MCPServer[]>([]);
  const [statuses, setStatuses] = useState<ConnectorRuntimeStatus[] | null>(null);
  const [plugins, setPlugins] = useState<PluginHealthEntry[]>([]);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [busyName, setBusyName] = useState<string | null>(null);

  const refreshHealth = useCallback(async () => {
    setLoadErr(null);
    const mcpApi = window.api.mcp;
    const pluginApi = window.api.plugins;
    const [configResult, statusResult, pluginResult] = await Promise.allSettled([
      mcpApi?.listConfig?.(),
      mcpApi?.status?.(),
      pluginApi?.list?.(),
    ]);

    const errors: string[] = [];
    if (configResult.status === 'fulfilled') {
      setServers(Array.isArray(configResult.value?.servers) ? configResult.value.servers : []);
    } else {
      setServers([]);
      errors.push('configuration');
    }
    if (statusResult.status === 'fulfilled') {
      setStatuses(Array.isArray(statusResult.value) ? statusResult.value : []);
    } else {
      setStatuses([]);
      errors.push('runtime status');
    }
    if (pluginResult.status === 'fulfilled') {
      setPlugins(Array.isArray(pluginResult.value) ? pluginResult.value : []);
    } else {
      setPlugins([]);
      errors.push('plugins');
    }
    if (errors.length > 0) setLoadErr(`Could not read ${errors.join(', ')}.`);
  }, []);

  useEffect(() => {
    void refreshHealth();
    const onStatusChanged = window.api.mcp?.onStatusChanged;
    if (!onStatusChanged) return;
    return onStatusChanged(() => void refreshHealth());
  }, [refreshHealth]);

  const statusByName = new Map((statuses ?? []).map((status) => [status.name, status]));
  const allNames = Array.from(new Set([
    ...servers.map((server) => server.name),
    ...(statuses ?? []).map((status) => status.name),
  ])).sort((a, b) => a.localeCompare(b));

  const readyCount = (statuses ?? []).filter((status) => status.ready).length;
  const startingCount = (statuses ?? []).filter((status) => status.running && !status.ready && !status.error).length;
  const stoppedCount = allNames.filter((name) => !statusByName.get(name)?.running).length;
  const attentionCount = (statuses ?? []).filter((status) => !!status.error).length
    + plugins.filter((plugin) => !!plugin.manifestError).length;

  async function toggleServer(name: string, running: boolean) {
    setBusyName(name);
    setLoadErr(null);
    try {
      if (running) {
        const result = await window.api.mcp.stop(name);
        if (!result.ok) throw new Error('The connector did not stop.');
      } else {
        const result = await window.api.mcp.start(name);
        if (!result.ok) throw new Error(result.error || 'The connector did not start.');
      }
      await refreshHealth();
    } catch (error) {
      setLoadErr(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyName(null);
    }
  }

  return (
    <Section title="Connector health">
      <div className="mb-4 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs leading-relaxed text-text-secondary">
            One live view of MCP runtimes and plugin readiness. Status updates when a server starts, becomes ready, or stops.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void refreshHealth()} aria-label="Refresh connector health">
          <RefreshCw size={13} />
        </Button>
      </div>

      <div className="mb-4 grid grid-cols-4 overflow-hidden rounded-lg border border-border-subtle bg-bg-panel" aria-label="Connector health summary">
        {[
          { label: 'Ready', value: readyCount, tone: 'text-success' },
          { label: 'Starting', value: startingCount, tone: 'text-warn' },
          { label: 'Stopped', value: stoppedCount, tone: 'text-text-secondary' },
          { label: 'Attention', value: attentionCount, tone: attentionCount ? 'text-danger' : 'text-text-secondary' },
        ].map((item, index) => (
          <div key={item.label} className={`px-3 py-2.5 ${index > 0 ? 'border-l border-border-subtle' : ''}`}>
            <div className={`text-base font-semibold tabular-nums ${item.tone}`}>{item.value}</div>
            <div className="text-[10px] uppercase tracking-wide text-text-muted">{item.label}</div>
          </div>
        ))}
      </div>

      {loadErr && (
        <div role="alert" className="mb-3 flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
          <AlertCircle size={13} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{loadErr}</span>
          <Button variant="ghost" size="sm" onClick={() => void refreshHealth()}>Retry</Button>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-border-subtle">
        <div className="flex items-center gap-2 border-b border-border-subtle bg-bg-elevated px-3 py-2">
          <Cable size={13} className="text-accent" aria-hidden="true" />
          <span className="text-xs font-semibold text-text-primary">MCP runtimes</span>
          <span className="ml-auto text-[10px] tabular-nums text-text-muted">{allNames.length}</span>
        </div>
        {statuses == null ? (
          <div className="px-3 py-5 text-center text-xs text-text-muted">Reading connector status...</div>
        ) : allNames.length === 0 ? (
          <div className="px-3 py-5 text-center">
            <p className="text-xs text-text-secondary">No MCP connectors configured.</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-2"
              onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'mcp' }))}
            >
              Configure MCP
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-border-subtle" aria-label="MCP connector status">
            {allNames.map((name) => {
              const server = servers.find((item) => item.name === name);
              const status = statusByName.get(name);
              const state = connectorState(server, status);
              const running = !!status?.running;
              return (
                <li key={name} className="flex items-center gap-2.5 bg-bg-panel px-3 py-2.5">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${state.dot}`} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-text-primary">{name}</div>
                    <div className="truncate text-[10.5px] text-text-tertiary" title={status?.error}>
                      {status?.error
                        ? status.error
                        : status?.ready
                          ? `${status.tools} tool${status.tools === 1 ? '' : 's'} ready`
                          : server?.transport === 'http'
                            ? 'Remote HTTP connector'
                            : 'Local process connector'}
                    </div>
                  </div>
                  <Badge variant={state.variant}>{state.label}</Badge>
                  <Button
                    variant={running ? 'ghost' : 'secondary'}
                    size="sm"
                    loading={busyName === name}
                    disabled={busyName != null}
                    onClick={() => void toggleServer(name, running)}
                    leftIcon={running ? <Square size={10} /> : <Play size={10} />}
                  >
                    {running ? 'Stop' : 'Start'}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="mt-3 overflow-hidden rounded-lg border border-border-subtle">
        <div className="flex items-center gap-2 border-b border-border-subtle bg-bg-elevated px-3 py-2">
          <Puzzle size={13} className="text-accent" aria-hidden="true" />
          <span className="text-xs font-semibold text-text-primary">Plugins</span>
          <span className="ml-auto text-[10px] tabular-nums text-text-muted">{plugins.length}</span>
        </div>
        {plugins.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs text-text-muted">No plugins installed.</div>
        ) : (
          <ul className="divide-y divide-border-subtle" aria-label="Plugin health">
            {plugins.map((plugin) => (
              <li key={plugin.name} className="flex items-center gap-2.5 bg-bg-panel px-3 py-2.5">
                <CircleDot
                  size={12}
                  className={plugin.manifestError ? 'text-danger' : plugin.enabled ? 'text-success' : 'text-text-muted'}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-text-primary">{plugin.name}</div>
                  <div className="truncate text-[10.5px] text-text-tertiary" title={plugin.manifestError}>
                    {plugin.manifestError || (plugin.enabled ? 'Loaded and available' : 'Disabled')}
                  </div>
                </div>
                <Badge variant={plugin.manifestError ? 'danger' : plugin.enabled ? 'success' : 'neutral'}>
                  {plugin.manifestError ? 'Invalid' : plugin.enabled ? 'Enabled' : 'Disabled'}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'mcp' }))}
        >
          Manage MCP
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'plugins' }))}
        >
          Manage plugins
        </Button>
      </div>

      <ConnectorSpendGrantCard connectors={allNames} />
    </Section>
  );
}

function ClaudeCodeTab() {
  const [defaultModel, setDefaultModel] = useState('claude-opus-5');
  const [defaultEffort, setDefaultEffort] = useState('ultracode');
  const [defaultPerm, setDefaultPerm] = useState('default');
  useEffect(() => {
    window.api.settings.get().then((s) => {
      const c = (s.customize as any) || {};
      if (c.defaultModel) setDefaultModel(c.defaultModel);
      if (c.defaultEffort) setDefaultEffort(c.defaultEffort);
      if (c.defaultPermissionMode) setDefaultPerm(c.defaultPermissionMode);
    });
  }, []);
  async function persistCustomize(patch: Record<string, string>) {
    const cur = await window.api.settings.get();
    const c = (cur.customize as any) || {};
    const next = { ...c, ...patch };
    await window.api.settings.set({ customize: next });
    try {
      (window as any).__cab_customize = next;
    } catch {}
  }
  return (
    <>
      <Section title="Session defaults">
        <Row
          label="Default model"
          hint="Applied when you create a new session."
          control={
            <div className="w-52">
              <Select
                size="sm"
                value={defaultModel}
                onChange={(e) => {
                  setDefaultModel(e.target.value);
                  persistCustomize({ defaultModel: e.target.value });
                }}
              >
                {PROVIDER_ORDER.map((provider) => (
                  <optgroup key={provider} label={providerLabel(provider)}>
                    {MODEL_CATALOG.filter((m) => m.provider === provider).map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </div>
          }
        />
        <Row
          label="Default effort"
          control={
            <div className="w-40">
              <Select
                size="sm"
                value={normalizeEffortAlias(defaultEffort) || defaultEffort}
                onChange={(e) => {
                  setDefaultEffort(e.target.value);
                  persistCustomize({ defaultEffort: e.target.value });
                }}
              >
                {                                                          
                                                                               
                                                                                   
                                                                              
                                                                               
                                                                             }
                {(() => {
                  const levels = effortLevelsForModel(defaultModel);
                  const cur = normalizeEffortAlias(defaultEffort);
                  const opts = levels.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ));
                  if (cur && !levels.some((l) => l.id === cur)) {
                    opts.unshift(<option key={cur} value={cur}>{cur}</option>);
                  }
                  return opts;
                })()}
              </Select>
            </div>
          }
        />
        <Row
          label="What Apex may do without asking"
          hint={permissionModeDescription(defaultPerm)}
          control={
            <div className="w-52">
              <Select
                size="sm"
                value={defaultPerm}
                aria-label="What Apex may do without asking"
                onChange={(e) => {
                  setDefaultPerm(e.target.value);
                  persistCustomize({ defaultPermissionMode: e.target.value });
                }}
              >
                {                                                                 
                                                                             }
                {PERMISSION_MODES.map((mode) => (
                  <option key={mode.id} value={mode.id}>{mode.label}</option>
                ))}
              </Select>
            </div>
          }
        />
        <TrustedDeployReceiptsCard />
      </Section>
      <Section title="Customize">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'customize' }))}
            className="h-8 px-3 rounded-md text-xs bg-accent hover:bg-accent-hover text-accent-foreground font-semibold transition"
          >
            Open customize panel
          </button>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'keybindings' }))}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary transition"
          >
            Keybindings
          </button>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'theme' }))}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary transition"
          >
            Theme
          </button>
        </div>
      </Section>
    </>
  );
}

function CoworkTab() {
  const { sessions, activeId, updateSession, setPermissionMode: setSessionPermissionMode } = useSessions();
  const active = sessions.find((session) => session.id === activeId) ?? null;
  const workspace = resolveSessionWorkspace(active).trim();
  const toolsEnabled = active?.toolsEnabled !== false;
  const ready = !!active && !!workspace && toolsEnabled;
  const [busy, setBusy] = useState(false);
  const [workspaceErr, setWorkspaceErr] = useState<string | null>(null);
  const [permissionErr, setPermissionErr] = useState<string | null>(null);

  async function chooseWorkspace() {
    if (!active) return;
    setBusy(true);
    setWorkspaceErr(null);
    try {
      const folder = await window.api.workspace.pick();
      if (!folder) return;
      updateSession(active.id, {
        workspaceDir: folder,
        cwd: folder,
        originCwd: folder,
      });
    } catch (error) {
      setWorkspaceErr(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function applyPermissionMode(permissionMode: PermissionMode) {
    if (!active) return;
    setPermissionErr(null);
    const receipt = await setSessionPermissionMode(active.id, permissionMode);
    if (!receipt.ok) {
      setPermissionErr(receipt.error || 'Permission policy was not changed.');
    }
  }

  return (
    <>
      <Section title="Local Cowork">
        <div className="overflow-hidden rounded-lg border border-border-subtle bg-bg-panel">
          <div className="flex items-center gap-3 border-b border-border-subtle px-4 py-3">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${ready ? 'bg-success/10 text-success' : 'bg-warn/10 text-warn'}`}
              aria-hidden="true"
            >
              <Users size={15} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-text-primary">
                {active ? active.title : 'No active session'}
              </div>
              <div className="text-[11px] text-text-tertiary">
                {ready
                  ? 'Workspace tools are ready under this session\'s approval policy.'
                  : !active
                    ? 'Open a session to configure its local workspace.'
                    : !workspace
                      ? 'Choose a workspace folder to start local Cowork.'
                      : 'Turn on session tools to start local Cowork.'}
              </div>
            </div>
            <Badge variant={ready ? 'success' : 'warn'}>{ready ? 'Ready' : 'Setup needed'}</Badge>
          </div>
          <div className="px-4 py-3 text-xs leading-relaxed text-text-secondary">
            Apex Cowork runs the current session against folders and apps on this computer. File, browser, and app tools stay behind the approval mode you choose. Enabling it does not upload the workspace.
          </div>
        </div>

        {workspaceErr && (
          <div role="alert" className="flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
            <AlertCircle size={13} aria-hidden="true" />
            {workspaceErr}
          </div>
        )}

        {permissionErr && (
          <div role="alert" className="flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
            <AlertCircle size={13} aria-hidden="true" />
            {permissionErr}
          </div>
        )}

        <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle px-3">
          <Row
            label="Workspace folder"
            hint={workspace || 'No folder selected'}
            control={(
              <div className="flex items-center gap-1.5">
                {workspace && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void window.api.workspace.openInExplorer(workspace)}
                    aria-label="Open workspace folder"
                  >
                    <FolderOpen size={13} />
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busy}
                  disabled={!active}
                  onClick={() => void chooseWorkspace()}
                >
                  {workspace ? 'Change' : 'Choose'}
                </Button>
              </div>
            )}
          />
          <Row
            label="Session tools"
            hint="File, browser, terminal, and app controls for this session."
            control={(
              <Switch
                checked={toolsEnabled}
                disabled={!active}
                onCheckedChange={(value) => {
                  if (active) updateSession(active.id, { toolsEnabled: value });
                }}
                aria-label="Enable session tools"
              />
            )}
          />
          <Row
            label="What Apex may do without asking"
            hint={permissionModeDescription(active?.permissionMode || 'default')}
            control={(
              <Select
                size="sm"
                value={active?.permissionMode || 'default'}
                disabled={!active}
                aria-label="What Apex may do without asking"
                onChange={(event) => { void applyPermissionMode(event.target.value as PermissionMode); }}
              >
                {PERMISSION_MODES.map((mode) => (
                  <option key={mode.id} value={mode.id}>{mode.label}</option>
                ))}
              </Select>
            )}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={!active}
            onClick={() => void window.api.window.openMissionControlWindow()}
            leftIcon={<Activity size={13} />}
          >
            Open live activity
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'projects' as any }))}
          >
            Projects
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'spaces' }))}
          >
            Spaces
          </Button>
        </div>
      </Section>
    </>
  );
}

function ClaudeInChromeTab() {
  const ask = usePrompt();
  const [connectorErr, setConnectorErr] = useState<string | null>(null);
  return (
    <>
      <Section title="Embedded browser">
        <div className="rounded-lg bg-bg-panel border border-border-subtle p-4 text-sm text-text-secondary mb-3">
          Apex has a built-in browser. You stay signed in to sites between restarts, and Apex can
          open pages, click around and read them for you when you ask.
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => {
              setConnectorErr(null);
              window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'cookie-sync' }));
            }}
            className="h-8 px-3 rounded-md text-xs bg-accent hover:bg-accent-hover text-accent-foreground font-semibold transition"
          >
            Import Chrome logins
          </button>
          <button
            onClick={async () => {
              setConnectorErr(null);
              const r = await window.api.app.openChromeConnector();
              if (!r.ok) setConnectorErr(r.error || 'Could not open the connector folder.');
            }}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary transition"
          >
            Open connector folder
          </button>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'browser-extensions' }))}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary transition"
          >
            Manage browser extensions
          </button>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'browser-history' }))}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary transition"
          >
            Browser history
          </button>
          <button
            onClick={async () => {
              if (await ask.confirm('Clear cookies for the embedded browser? Logins will be lost.', { okLabel: 'Clear', danger: true })) {
                await window.api.browser.clearCookies();
              }
            }}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-danger/10 hover:text-danger border border-border-subtle text-text-secondary transition"
          >
            Clear cookies
          </button>
          <button
            onClick={async () => {
              if (await ask.confirm('Clear browser cache?', { okLabel: 'Clear', danger: true })) await window.api.browser.clearCache();
            }}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-danger/10 hover:text-danger border border-border-subtle text-text-secondary transition"
          >
            Clear cache
          </button>
        </div>
        {connectorErr && <div className="mt-3 text-xs text-danger">{connectorErr}</div>}
      </Section>
    </>
  );
}

function DesktopGeneralTab() {
  const [version, setVersion] = useState('');
  useEffect(() => {
    window.api.app.version().then(setVersion);
  }, []);
  return (
    <>
      <Section title="About">
        <Row label="App" control={<span className="text-xs">Apex</span>} />
        <Row label="Version" control={<span className="text-xs font-mono">{version}</span>} />
      </Section>
      <Section title="Storage">
        <div className="flex gap-2">
          <button
            onClick={() => window.api.app.openUserData()}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary inline-flex items-center gap-1.5"
          >
            Open app data folder
          </button>
          <button
            onClick={() => window.api.exporter.openExports()}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary inline-flex items-center gap-1.5"
          >
            Open exports
          </button>
        </div>
      </Section>
    </>
  );
}

function DesktopExtensionsTab() {
  return (
    <Section title="Extensions">
      <p className="text-xs text-text-secondary mb-3">
        Skills + plugins are the extension surface. Install + manage:
      </p>
      <div className="flex flex-col gap-2">
        <button
          onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'skills' }))}
          className="text-left rounded-lg bg-bg-panel border border-border-subtle p-3 hover:border-accent/30 transition"
        >
          <div className="text-sm font-semibold">Skills marketplace</div>
          <div className="text-[11px] text-text-tertiary">Official Anthropic skills + custom URL install</div>
        </button>
        <button
          onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'plugins' }))}
          className="text-left rounded-lg bg-bg-panel border border-border-subtle p-3 hover:border-accent/30 transition"
        >
          <div className="text-sm font-semibold">Plugins</div>
          <div className="text-[11px] text-text-tertiary">Install from URL</div>
        </button>
      </div>
    </Section>
  );
}

function DesktopDeveloperTab() {
                                                                               
                                                                             
                                                                     
  return (
    <>
      <Section title="Debug">
        <div className="flex gap-2">
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'hooks' }))}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary"
          >
            Hooks
          </button>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'terminal' }))}
            className="h-8 px-3 rounded-md text-xs bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary"
          >
            Terminal
          </button>
        </div>
      </Section>
    </>
  );
}

                                                                        
                                                                         
                                                                        

const NOTIF_CATEGORIES: NotificationCategory[] = ['worker', 'update', 'error', 'mention', 'system'];
const NOTIF_CATEGORY_HINT: Record<NotificationCategory, string> = {
  worker: 'Sub-agent / background worker completions and failures.',
  update: 'App update staged, ready, or applied.',
  error: 'Tool, provider, and stream errors.',
  mention: 'Mentions and direct messages routed to you.',
  system: 'Everything else the app announces.',
};

function NotificationsSection() {
  const [policy, setPolicy] = useState<NotificationPolicy | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [wsInput, setWsInput] = useState('');

  useEffect(() => {
    window.api.notifications
      .getPolicy()
      .then((p) => setPolicy(p))
      .catch(() => setSaveError('Could not load the notification policy.'));
  }, []);

                                                                            
                              
  const apply = useCallback(
    async (next: NotificationPolicy) => {
      const prev = policy;
      setPolicy(next);
      setSaveError(null);
      try {
        const saved = await window.api.notifications.setPolicy(next);
        if (saved) setPolicy(saved);
      } catch {
        setPolicy(prev);
        setSaveError('Saving the notification policy failed, so the change was rolled back.');
      }
    },
    [policy],
  );

  if (!policy) {
    return (
      <Section title="Notifications">
        <p className="text-xs text-text-tertiary">{saveError || 'Loading notification policy…'}</p>
      </Section>
    );
  }

  const addWorkspace = () => {
    const w = wsInput.trim();
    if (!w || policy.mutedWorkspaces.includes(w)) return;
    setWsInput('');
    void apply({ ...policy, mutedWorkspaces: [...policy.mutedWorkspaces, w] });
  };

  return (
    <Section title="Notifications">
      {saveError && (
        <p role="alert" className="text-[11px] text-danger">
          {saveError}
        </p>
      )}
      <Row
        label="Do Not Disturb"
        hint="Silences all notifications. Errors are still delivered during Do Not Disturb."
        control={
          <Switch
            checked={policy.dnd}
            onCheckedChange={(v) =>
              void apply({ ...policy, dnd: v, dndUntil: v ? policy.dndUntil : undefined })
            }
            aria-label="Do Not Disturb"
          />
        }
      />
      {policy.dnd && (
        <Row
          label="DND until"
          hint={
            policy.dndUntil
              ? `Do Not Disturb ends ${new Date(policy.dndUntil).toLocaleString()}.`
              : 'Stays on until you turn it off.'
          }
          control={
            <Select
              size="sm"
              aria-label="Do Not Disturb duration"
              value=""
              onChange={(e) => {
                const min = Number(e.target.value);
                void apply({
                  ...policy,
                  dndUntil: Number.isFinite(min) && min > 0 ? Date.now() + min * 60_000 : undefined,
                });
              }}
            >
              <option value="">Until turned off</option>
              <option value="30">For 30 minutes</option>
              <option value="60">For 1 hour</option>
              <option value="240">For 4 hours</option>
              <option value="1440">For 24 hours</option>
            </Select>
          }
        />
      )}
      {NOTIF_CATEGORIES.map((c) => (
        <Row
          key={c}
          label={`Mute ${c} notifications`}
          hint={NOTIF_CATEGORY_HINT[c]}
          control={
            <Switch
              checked={!!policy.mutedCategories[c]}
              onCheckedChange={(v) =>
                void apply({ ...policy, mutedCategories: { ...policy.mutedCategories, [c]: v } })
              }
              aria-label={`Mute ${c} notifications`}
            />
          }
        />
      ))}
      <div>
        <div className="text-sm text-text-primary">Muted workspaces</div>
        <div className="text-[11px] text-text-tertiary mt-0.5 mb-2">
          Notifications from these workspace folders are silenced.
        </div>
        {policy.mutedWorkspaces.length > 0 && (
          <ul className="space-y-1 mb-2">
            {policy.mutedWorkspaces.map((w) => (
              <li
                key={w}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-border-subtle bg-bg-elevated"
              >
                <span className="text-xs font-mono text-text-secondary truncate">{w}</span>
                <button
                  onClick={() => void apply({ ...policy, mutedWorkspaces: policy.mutedWorkspaces.filter((x) => x !== w) })}
                  aria-label={`Unmute workspace ${w}`}
                  className={`shrink-0 p-1 rounded hover:bg-bg-hover text-text-tertiary hover:text-danger transition ${focusRing}`}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <Input
              size="sm"
              value={wsInput}
              onChange={(e) => setWsInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addWorkspace();
              }}
              placeholder="C:\path\to\workspace"
              aria-label="Workspace folder to mute"
              spellCheck={false}
            />
          </div>
          <Button size="sm" variant="secondary" onClick={addWorkspace} disabled={!wsInput.trim()}>
            Mute workspace
          </Button>
        </div>
      </div>
    </Section>
  );
}

                                                                        
                                                                         
                                                                        

const DECISION_BADGE: Record<ActionLedgerDecision, 'success' | 'danger' | 'neutral'> = {
  approve: 'success',
  deny: 'danger',
  'auto-allow': 'neutral',
};

                                                                             
const DECISION_LABEL: Record<ActionLedgerDecision, string> = {
  approve: 'You approved',
  deny: 'Blocked',
  'auto-allow': 'Allowed automatically',
};

function ActionLedgerSection() {
  const [entries, setEntries] = useState<ActionLedgerEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [toolFilter, setToolFilter] = useState('');
  const [decisionFilter, setDecisionFilter] = useState<'' | ActionLedgerDecision>('');
  const [sessionFilter, setSessionFilter] = useState('');
  const [limit, setLimit] = useState(100);

  useEffect(() => {
    let cancelled = false;
    const t = window.setTimeout(() => {
      window.api.actionLedger
        .list({
          tool: toolFilter.trim() || undefined,
          decision: decisionFilter || undefined,
          sessionId: sessionFilter.trim() || undefined,
          limit,
        })
        .then((list) => {
          if (cancelled) return;
          setError(null);
                                                                 
          setEntries((Array.isArray(list) ? list : []).slice().sort((a, b) => b.ts - a.ts));
        })
        .catch((e: any) => {
          if (!cancelled) setError(e?.message || 'Failed to load the action ledger.');
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [toolFilter, decisionFilter, sessionFilter, limit]);

  return (
    <Section title="Action ledger">
      <p className="text-[11px] text-text-tertiary -mt-1">
        Every action that needed a decision, newest first. Apex records these on this computer and sends them nowhere.
      </p>
      <div className="flex items-end gap-2 flex-wrap">
        <div className="w-40">
          <Input
            size="sm"
            label="Tool"
            value={toolFilter}
            onChange={(e) => setToolFilter(e.target.value)}
            placeholder="Any tool"
            spellCheck={false}
          />
        </div>
        <div className="w-36">
          <Select
            size="sm"
            label="Decision"
            value={decisionFilter}
            onChange={(e) => setDecisionFilter(e.target.value as '' | ActionLedgerDecision)}
          >
            <option value="">All decisions</option>
            <option value="approve">Approve</option>
            <option value="deny">Deny</option>
            <option value="auto-allow">Auto-allow</option>
          </Select>
        </div>
        <div className="w-40">
          <Input
            size="sm"
            label="Session"
            value={sessionFilter}
            onChange={(e) => setSessionFilter(e.target.value)}
            placeholder="Any session"
            spellCheck={false}
          />
        </div>
        <div className="w-28">
          <Select size="sm" label="Show last" value={String(limit)} onChange={(e) => setLimit(Number(e.target.value) || 100)}>
            <option value="50">50</option>
            <option value="100">100</option>
            <option value="200">200</option>
            <option value="500">500</option>
          </Select>
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : entries.length === 0 ? (
        <p className="text-xs text-text-tertiary">No ledger entries match the current filters.</p>
      ) : (
        <div className="max-h-80 overflow-y-auto rounded-xl border border-border-subtle">
          <table className="w-full text-left border-collapse" aria-label="Action ledger entries">
            <thead className="sticky top-0 bg-bg-elevated">
              <tr className="text-[10px] uppercase tracking-wide text-text-tertiary">
                <th scope="col" className="px-2.5 py-1.5 font-medium">Time</th>
                <th scope="col" className="px-2.5 py-1.5 font-medium min-w-[7rem]">Tool</th>
                <th scope="col" className="px-2.5 py-1.5 font-medium">Tier</th>
                <th scope="col" className="px-2.5 py-1.5 font-medium">Decision</th>
                <th scope="col" className="px-2.5 py-1.5 font-medium">Risk</th>
                <th scope="col" className="px-2.5 py-1.5 font-medium">Reason</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e, i) => (
                <tr key={`${e.ts}-${i}`} className="border-t border-border-subtle text-xs align-top">
                  <td className="px-2.5 py-1.5 whitespace-nowrap text-text-tertiary tabular-nums">
                    {new Date(e.ts).toLocaleString()}
                  </td>
                  {                                                         }
                  <td className="px-2.5 py-1.5 font-mono text-text-secondary whitespace-nowrap">{e.tool}</td>
                  <td className="px-2.5 py-1.5 text-text-secondary">{e.tier}</td>
                  <td className="px-2.5 py-1.5">
                    <Badge variant={DECISION_BADGE[e.decision] || 'neutral'}>
                      {DECISION_LABEL[e.decision] || e.decision}
                    </Badge>
                  </td>
                  {                                                         
                                                                              }
                  <td className="px-2.5 py-1.5 text-text-secondary">
                    <span className="block max-w-[12rem] truncate" title={e.riskClass}>{e.riskClass}</span>
                  </td>
                  <td className="px-2.5 py-1.5 text-text-secondary">
                    <span className="block max-w-[18rem] truncate" title={e.reason}>{e.reason}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

                                                                        
                                                                         
                                                                        

function OfflineSection() {
  const advanced = useAdvancedMode();
  const [state, setState] = useState<OfflineState | null>(null);
                                                                            
                                                                    
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoadErr(null);
    window.api.offline
      ?.get()
      .then((s) => {
        if (!cancelled && s) setState(s);
      })
      .catch((e) => {
        if (!cancelled) setLoadErr(`Could not read offline status: ${e instanceof Error ? e.message : String(e)}`);
      });
    const unsubscribe = window.api.offline?.onOffline((s) => {
      if (s) setState(s);
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [reloadNonce]);

  const rows: Array<{ label: string; hint: string; items: string[]; badge: 'success' | 'warn' | 'danger' }> = state
    ? [
        { label: 'Works offline', hint: 'Runs entirely on this computer, so a lost connection changes nothing.', items: state.matrix.works, badge: 'success' },
        { label: 'Queues until online', hint: 'Accepted now, delivered when the connection returns.', items: state.matrix.queues, badge: 'warn' },
        { label: 'Blocked offline', hint: 'Needs a live connection; fails fast while offline.', items: state.matrix.blocked, badge: 'danger' },
      ]
    : [];

  return (
    <Section title="Offline behavior">
      {!state && loadErr ? (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
          <AlertCircle size={13} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{loadErr}</span>
          <Button variant="ghost" size="sm" onClick={() => setReloadNonce((n) => n + 1)}>Retry</Button>
        </div>
      ) : !state ? (
        <p className="text-xs text-text-tertiary">Loading offline status…</p>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${state.offline ? 'bg-danger' : 'bg-success'}`} aria-hidden="true" />
            <span className="text-sm text-text-primary">{state.offline ? 'Offline' : 'Online'}</span>
            {state.offline && state.reason && <span className="text-[11px] text-text-tertiary">({state.reason})</span>}
          </div>
          {                                                                    }
          {advanced && (
          <div className="rounded-xl border border-border-subtle overflow-hidden">
            <table className="w-full text-left border-collapse" aria-label="Offline capability matrix">
              <thead className="bg-bg-elevated">
                <tr className="text-[10px] uppercase tracking-wide text-text-tertiary">
                  <th scope="col" className="px-2.5 py-1.5 font-medium w-44">While offline</th>
                  <th scope="col" className="px-2.5 py-1.5 font-medium">Tool families</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.label} className="border-t border-border-subtle text-xs align-top">
                    <td className="px-2.5 py-2 whitespace-nowrap">
                      <Badge variant={r.badge}>{r.label}</Badge>
                      <div className="text-[10px] text-text-tertiary mt-1 whitespace-normal">{r.hint}</div>
                    </td>
                    <td className="px-2.5 py-2 text-text-secondary">
                      {r.items.length === 0 ? (
                        <span className="text-text-tertiary">None</span>
                      ) : (
                        r.items.join(', ')
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </>
      )}
    </Section>
  );
}
