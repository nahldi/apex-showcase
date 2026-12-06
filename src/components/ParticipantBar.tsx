                                                                           
                                                                            
                                                                        
                                                                            
                                                                              
                                                                             
                                                                            
                                     
  
                                                                             
                                                                                   
                                                                               
                                                                               
                                                                         
                                                                      
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus, Settings, VolumeX, X } from 'lucide-react';
import type { Effort, Participant } from '../types';
import { MODEL_CATALOG, providerLabel } from '../lib/models';
import { participantHandle } from '../lib/participants';
import { Input, Select } from './ui';

const PARTICIPANT_EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const POPOVER_W = 224;                                
                                                                              
                                                                         
                                                                    
const ROOM_SETTINGS_ID = '__room_settings__';
const DEFAULT_MAX_HOPS = 6;                                         
const MAX_CONFIGURABLE_HOPS = 50;

interface Props {
  participants: Participant[];
  chatMode: 'all' | 'mention';
                                                         
  chatMaxHops?: number;
  onUpdate: (patch: { participants?: Participant[]; chatMode?: 'all' | 'mention'; chatMaxHops?: number }) => void;
}

export function ParticipantBar({ participants, chatMode, chatMaxHops, onUpdate }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
                                                                          
                                                                             
                                                                           
  const [hover, setHover] = useState<{ id: string; left: number; top: number } | null>(null);
                                                                        
                                                                             
  const [nameDraft, setNameDraft] = useState('');
  const btnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const popRef = useRef<HTMLDivElement | null>(null);

  const openP = participants.find((p) => p.id === openId) || null;

                                                                             
                                                                              
                                                                              
                                      
  useLayoutEffect(() => {
    if (!openId) { setPos(null); return; }
    const place = () => {
      const b = btnRefs.current.get(openId)?.getBoundingClientRect();
      if (!b) return;
      const margin = 8;
      const left = Math.min(Math.max(margin, b.left), window.innerWidth - POPOVER_W - margin);
      const popH = popRef.current?.offsetHeight || 240;
      const spaceBelow = window.innerHeight - b.bottom;
      let top: number;
      if (spaceBelow >= popH + margin + 6) top = b.bottom + 6;
      else if (b.top >= popH + margin + 6) top = b.top - 6 - popH;
      else top = Math.max(margin, window.innerHeight - popH - margin);
      top = Math.max(margin, Math.min(top, window.innerHeight - popH - margin));
      setPos({ left, top });
    };
    place();
    const raf = requestAnimationFrame(place);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [openId]);

                                                                                
                                                                                 
  useEffect(() => {
    if (!openId) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (popRef.current?.contains(t)) return;
      if (btnRefs.current.get(openId)?.contains(t)) return;
      setOpenId(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenId(null); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [openId]);

  const patchParticipant = (id: string, patch: Partial<Participant>) => {
    onUpdate({ participants: participants.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  };
  const commitRename = () => {
    if (!openP) return;
    const v = nameDraft.trim();
    if (!v || v === openP.name) return;
    patchParticipant(openP.id, { name: v, handle: participantHandle(v) });
  };
  const removeParticipant = (id: string) => {
    setOpenId(null);
                                                                             
    onUpdate({ participants: participants.filter((p) => p.id !== id) });
  };

  const shortModel = (id: string) => MODEL_CATALOG.find((m) => m.id === id)?.name || id;
  const effortLabel = (ef: string) => (ef ? ef.charAt(0).toUpperCase() + ef.slice(1) : '');

                                                                          
                                                              
  useEffect(() => {
    if (!hover) return;
    const dismiss = () => setHover(null);
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('mousedown', dismiss);
    return () => {
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('mousedown', dismiss);
    };
  }, [hover]);

  const showHover = (id: string) => {
    if (openId) return;                               
    const b = btnRefs.current.get(id)?.getBoundingClientRect();
    if (!b) return;
    const margin = 8;
    const CARD_W = 216;
    const left = Math.min(Math.max(margin, b.left), window.innerWidth - CARD_W - margin);
    setHover({ id, left, top: b.bottom + 6 });
  };
  const hoverP = hover ? participants.find((p) => p.id === hover.id) || null : null;

                                                                          
                                                                                   
  const isInfiniteHops = chatMaxHops === 0;
  const hops = isInfiniteHops
    ? 0
    : Math.min(MAX_CONFIGURABLE_HOPS, Math.max(1, Math.round(chatMaxHops ?? DEFAULT_MAX_HOPS)));
  const setHops = (n: number) => {
    if (!Number.isFinite(n)) return;                                       
                                                                               
    const next = n <= 0 ? 0 : Math.min(MAX_CONFIGURABLE_HOPS, Math.max(1, Math.round(n)));
    onUpdate({ chatMaxHops: next });
  };

  return (
    <div
      className="flex items-center gap-1.5 px-3 py-1.5 border-b border-border-subtle bg-bg-panel overflow-x-auto"
      role="toolbar"
      aria-label="Chatroom participants"
    >
      {participants.map((p) => (
        <div key={p.id} className="shrink-0">
          <button
            ref={(el) => { if (el) btnRefs.current.set(p.id, el); else btnRefs.current.delete(p.id); }}
            onClick={() => {
              setHover(null);
              const next = openId === p.id ? null : p.id;
              setOpenId(next);
              if (next) setNameDraft(p.name);
            }}
            onMouseEnter={() => showHover(p.id)}
            onMouseLeave={() => setHover(null)}
            aria-label={`Participant ${p.name}${p.active ? '' : ' (muted)'}`}
            aria-expanded={openId === p.id}
            className={`flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full border text-[11px] transition-colors ${
              openId === p.id ? 'border-accent/50 bg-bg-hover' : 'border-border bg-bg-elevated hover:bg-bg-hover'
            } ${p.active ? 'text-text-secondary' : 'opacity-50 text-text-muted'}`}
          >
            {                                                                   
                                                                                      }
            <span
              className="w-4 h-4 rounded-full shrink-0 flex items-center justify-center text-[9px] font-semibold leading-none uppercase"
              style={{ background: `${p.color}2b`, color: p.color, boxShadow: `inset 0 0 0 1px ${p.color}55` }}
              aria-hidden="true"
            >
              {(p.name || '?').trim().charAt(0)}
            </span>
            <span className="font-medium text-text-primary">{p.name}</span>
            <span className="text-text-tertiary">{shortModel(p.model)}</span>
            {!p.active && <VolumeX size={10} className="text-text-muted" aria-hidden="true" />}
          </button>
        </div>
      ))}
      <button
        ref={(el) => { if (el) btnRefs.current.set(ROOM_SETTINGS_ID, el); else btnRefs.current.delete(ROOM_SETTINGS_ID); }}
        onClick={() => setOpenId(openId === ROOM_SETTINGS_ID ? null : ROOM_SETTINGS_ID)}
        title="Room settings"
        aria-label="Room settings"
        aria-expanded={openId === ROOM_SETTINGS_ID}
        className={`ml-auto shrink-0 flex items-center justify-center w-6 h-6 rounded-full border transition-colors ${
          openId === ROOM_SETTINGS_ID
            ? 'border-accent/50 bg-bg-hover text-text-primary'
            : 'border-border bg-bg-elevated text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
        }`}
      >
        <Settings size={12} aria-hidden="true" />
      </button>

      {                                                                     
                                                                            
                                                                                }
      {hoverP && hover && !openId && createPortal(
        <div
          data-participant-hovercard
          role="tooltip"
          style={{ position: 'fixed', left: hover.left, top: hover.top, width: 216, zIndex: 200 }}
          className="rounded-lg border border-border bg-bg-overlay shadow-xl p-2.5 flex flex-col gap-1.5 pointer-events-none"
        >
          <div className="flex items-center gap-2">
            <span
              className="w-6 h-6 rounded-full shrink-0 flex items-center justify-center text-[11px] font-semibold leading-none uppercase"
              style={{ background: `${hoverP.color}2b`, color: hoverP.color, boxShadow: `inset 0 0 0 1px ${hoverP.color}55` }}
              aria-hidden="true"
            >
              {(hoverP.name || '?').trim().charAt(0)}
            </span>
            <div className="min-w-0">
              <div className="text-[12px] font-medium text-text-primary truncate">{hoverP.name}</div>
              <div className="text-[10px] truncate" style={{ color: hoverP.color }}>@{hoverP.handle}</div>
            </div>
          </div>
          <div className="flex flex-col gap-0.5 text-[10px] text-text-tertiary">
            <div className="flex items-center justify-between gap-2"><span>Model</span><span className="text-text-secondary truncate">{shortModel(hoverP.model)}</span></div>
            <div className="flex items-center justify-between gap-2"><span>Provider</span><span className="text-text-secondary">{providerLabel(hoverP.provider)}</span></div>
            <div className="flex items-center justify-between gap-2"><span>Effort</span><span className="text-text-secondary">{effortLabel(hoverP.effort)}</span></div>
            {!hoverP.active && <div className="text-text-muted">Muted — keeps history, never takes turns</div>}
          </div>
        </div>,
        document.body,
      )}

      {openP && pos && createPortal(
        <div
          ref={popRef}
          style={{ position: 'fixed', left: pos.left, top: pos.top, width: POPOVER_W }}
          className="z-[200] rounded-lg border border-border bg-bg-overlay shadow-xl p-2 flex flex-col gap-2"
          role="menu"
          aria-label={`Options for ${openP.name}`}
        >
          <div className="flex items-center gap-1.5 text-[11px] text-text-tertiary">
            <span className="w-2 h-2 rounded-full" style={{ background: openP.color }} aria-hidden="true" />
            <span className="text-text-primary font-medium truncate">{openP.name}</span>
            <span className="truncate">@{openP.handle}</span>
          </div>
          <Input
            label="Name"
            size="sm"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitRename();
              }
            }}
            placeholder="Agent name"
            aria-label={`Name for ${openP.name}`}
          />
          <Select
            label="Model"
            size="sm"
            value={openP.model}
            onChange={(e) => patchParticipant(openP.id, { model: e.target.value })}
            aria-label={`Model for ${openP.name}`}
          >
            {MODEL_CATALOG.filter((m) => m.provider === openP.provider).map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </Select>
          <Select
            label="Effort"
            size="sm"
            value={openP.effort}
            onChange={(e) => patchParticipant(openP.id, { effort: e.target.value as Effort })}
            aria-label={`Effort for ${openP.name}`}
          >
            {(PARTICIPANT_EFFORTS.includes(openP.effort) ? PARTICIPANT_EFFORTS : [openP.effort, ...PARTICIPANT_EFFORTS]).map((ef) => (
              <option key={ef} value={ef}>{ef}</option>
            ))}
          </Select>
          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              onClick={() => patchParticipant(openP.id, { active: !openP.active })}
              className="flex-1 px-2 py-1 rounded border border-border text-[11px] text-text-secondary hover:bg-bg-hover transition-colors"
            >
              {openP.active ? 'Mute' : 'Unmute'}
            </button>
            <button
              onClick={() => removeParticipant(openP.id)}
              className="flex-1 px-2 py-1 rounded border border-border text-[11px] text-danger hover:bg-danger/15 transition-colors"
            >
              <span className="inline-flex items-center gap-1"><X size={10} aria-hidden="true" />Remove</span>
            </button>
          </div>
        </div>,
        document.body,
      )}

      {openId === ROOM_SETTINGS_ID && pos && createPortal(
        <div
          ref={popRef}
          style={{ position: 'fixed', left: pos.left, top: pos.top, width: POPOVER_W }}
          className="z-[200] rounded-lg border border-border bg-bg-overlay shadow-xl p-2 flex flex-col gap-2"
          role="menu"
          aria-label="Room settings"
        >
          <div className="text-[11px] font-medium text-text-primary">Room settings</div>
          <div className="flex flex-col gap-1">
            <span className="text-[10px] text-text-tertiary">Reply mode</span>
            <div
              className="self-start flex items-center rounded-full border border-border overflow-hidden"
              role="group"
              aria-label="Reply mode"
              title="'@-mention only': only @-mentioned agents reply (unaddressed messages go to the primary agent). 'All respond': every active agent answers each of your messages."
            >
              {(['mention', 'all'] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => onUpdate({ chatMode: mode })}
                  aria-pressed={chatMode === mode}
                  className={`px-2 py-0.5 text-[10px] transition-colors ${
                    chatMode === mode ? 'bg-accent-soft text-accent' : 'text-text-tertiary hover:bg-bg-hover'
                  }`}
                >
                  {mode === 'mention' ? '@-mention only' : 'All respond'}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[10px] text-text-tertiary flex items-center gap-1.5">
              Auto-reply hops
              {isInfiniteHops && (
                <span className="px-1.5 py-px rounded-full bg-accent-soft text-accent font-medium">
                  {'\u221E'} until you Stop
                </span>
              )}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setHops(hops - 1)}
                disabled={isInfiniteHops}
                aria-label="Fewer auto-reply hops"
                title="Below 1 = ∞ (agents talk until you press Stop)"
                className="w-6 h-6 flex items-center justify-center rounded border border-border text-text-secondary hover:bg-bg-hover transition-colors disabled:opacity-40 disabled:pointer-events-none"
              >
                <Minus size={10} aria-hidden="true" />
              </button>
              <Input
                size="sm"
                type="number"
                min={0}
                max={MAX_CONFIGURABLE_HOPS}
                value={hops}
                onChange={(e) => setHops(e.target.valueAsNumber)}
                aria-label="Auto-reply hops (0 = infinite, until Stop)"
                title="0 = infinite (agents talk until you press Stop)"
                className="w-14 text-center"
              />
              <button
                onClick={() => setHops(isInfiniteHops ? 1 : hops + 1)}
                disabled={!isInfiniteHops && hops >= MAX_CONFIGURABLE_HOPS}
                aria-label="More auto-reply hops"
                className="w-6 h-6 flex items-center justify-center rounded border border-border text-text-secondary hover:bg-bg-hover transition-colors disabled:opacity-40 disabled:pointer-events-none"
              >
                <Plus size={10} aria-hidden="true" />
              </button>
            </div>
            <span className="text-[10px] text-text-muted">
              {isInfiniteHops
                ? 'Infinite: agents keep replying to each other until you press Stop'
                : 'how many times agents reply to each other before pausing · 0 = \u221E (runs until you Stop)'}
            </span>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
