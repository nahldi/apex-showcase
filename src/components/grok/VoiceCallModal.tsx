                                                                           
                                                                                 
                                                                              
                                                                 
                                                
  
                                                                                
                                                                             
                                                                              
  
                                                                          

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Hand,
  AlertCircle,
  RefreshCw,
  Radio,
} from 'lucide-react';
import { Modal, Button, Badge, Spinner, Select } from '../ui';
import { cn } from '../ui/cn';
import { GrokRealtimeCall, type GrokCallPhase } from '../../lib/grokRealtime';
import { AudioDevicePicker, AUDIO_INPUT_KEY, AUDIO_OUTPUT_KEY } from '../AudioDevicePicker';
import { SlidersHorizontal } from 'lucide-react';
import { useSessions } from '../../stores/sessions';
import {
  GROK_PERSONAS,
  grokVoicesOrdered,
  grokVoiceLabel,
  grokPersonaById,
} from '../../lib/grokVoices';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface TranscriptLine {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  final: boolean;
}

const STATUS_LABEL: Record<GrokCallPhase, string> = {
  idle: 'Ready',
  connecting: 'Connecting',
  live: 'Live',
  closed: 'Call ended',
  error: 'Connection error',
};

export function VoiceCallModal({ open, onClose }: Props) {
  const callRef = useRef<GrokRealtimeCall | null>(null);
  const [phase, setPhase] = useState<GrokCallPhase>('idle');
  const [muted, setMuted] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);

                                                                                  
                                                                                
                                                                                    
  const activeId = useSessions((s) => s.activeId);
  const sessionVoiceId = useSessions(
    (s) => s.sessions.find((x) => x.id === s.activeId)?.voiceId,
  );
  const sessionPersona = useSessions(
    (s) => s.sessions.find((x) => x.id === s.activeId)?.grokPersona,
  );
  const voices = useRef(grokVoicesOrdered()).current;                          
  const [voiceId, setVoiceId] = useState<string>(sessionVoiceId || 'eve');
  const [personaId, setPersonaId] = useState<string>(sessionPersona || 'default');
                                                                                  
                                                                                  
  useEffect(() => {
    if (sessionVoiceId) setVoiceId(sessionVoiceId);
  }, [sessionVoiceId]);
  useEffect(() => {
    if (sessionPersona) setPersonaId(sessionPersona);
  }, [sessionPersona]);
                                                                                 
                              
  const voiceIdRef = useRef(voiceId);
  voiceIdRef.current = voiceId;
  const personaIdRef = useRef(personaId);
  personaIdRef.current = personaId;

  const onPickVoice = useCallback(
    (id: string) => {
      setVoiceId(id);
      if (activeId) useSessions.getState().setSessionVoice(activeId, id);
    },
    [activeId],
  );
  const onPickPersona = useCallback(
    (id: string) => {
      setPersonaId(id);
      if (activeId) useSessions.getState().setSessionGrokPersona(activeId, id);
    },
    [activeId],
  );
  const [error, setError] = useState<string | null>(null);
                                                                             
                                                                          
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showNotice = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(null), 4000);
  }, []);
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const transcriptRef = useRef<HTMLDivElement>(null);

                                                                               
                                                     
  const micLevelRef = useRef(0);
  const outLevelRef = useRef(0);

                                                                                 
                                                                              
                                                                              
                                                                               
                                                                          
  const lifecycleRef = useRef<Promise<void>>(Promise.resolve());

                                                                            
                                                                               
                                                                              
                                                                               
                                   
  const pttActiveRef = useRef(false);
  const pttPrevMutedRef = useRef(false);

                                                                            
                                                                                
                                                                                 
                                                                                   
                                                                                   
                                                                                
                                                                                   
             
  const pushTranscript = useCallback(
    (ev: { role: 'user' | 'assistant'; text: string; final: boolean; id?: string }) => {
      setLines((prev) => {
        const next = [...prev];
        if (ev.id) {
          const idx = next.findIndex((l) => l.id === ev.id && l.role === ev.role);
          if (idx >= 0) {
            next[idx] = { ...next[idx], text: ev.text, final: ev.final };
          } else {
            next.push({ id: ev.id, role: ev.role, text: ev.text, final: ev.final });
          }
          return next;
        }
                                                               
        const lastIdx = next.length - 1;
        const last = lastIdx >= 0 ? next[lastIdx] : null;
        if (last && last.role === ev.role && !last.final) {
          next[lastIdx] = { ...last, text: ev.text, final: ev.final };
        } else {
          next.push({
            id: `${ev.role}-${Date.now()}-${next.length}`,
            role: ev.role,
            text: ev.text,
            final: ev.final,
          });
        }
        return next;
      });
    },
    [],
  );

                                                                            
                                                                             
  const runLifecycle = useCallback((step: () => Promise<void>): Promise<void> => {
    const next = lifecycleRef.current.then(step).catch(() => {
                                                                   
    });
    lifecycleRef.current = next;
    return next;
  }, []);

  const doStart = useCallback(async () => {
                                                                                 
                                                                               
    if (callRef.current) return;
    setError(null);
    setLines([]);
    setMuted(false);
    setPhase('connecting');
    const call = new GrokRealtimeCall({
                                                                            
                                                                                    
                                                                                
                                                                                  
                                                                        
      onPhase: (p) => setPhase(p),
      onTranscript: pushTranscript,
      onError: (msg) => setError(msg),
      onInfo: (text) => {
                                                                             
                                                          
        if (text) showNotice(text);
      },
    });
    callRef.current = call;
                                                                                   
                                        
    const s = (await window.api.settings.get().catch(() => ({}))) as Record<string, unknown>;
    const inputDeviceId = typeof s[AUDIO_INPUT_KEY] === 'string' ? (s[AUDIO_INPUT_KEY] as string) : undefined;
    const outputDeviceId = typeof s[AUDIO_OUTPUT_KEY] === 'string' ? (s[AUDIO_OUTPUT_KEY] as string) : undefined;
                                                                                
                                                                            
                                                                        
    const chosenVoiceId = voiceIdRef.current || undefined;
    const personaInstruction = grokPersonaById(personaIdRef.current).instruction || undefined;
                                                                                 
                                                                         
    try {
      await call.start({ inputDeviceId, outputDeviceId, voiceId: chosenVoiceId, personaInstruction });
    } catch {
                                                                           
    }
  }, [pushTranscript, showNotice]);

  const doStop = useCallback(async () => {
    const call = callRef.current;
    callRef.current = null;
    if (call) {
      try {
        await call.stop();
      } catch {
                    
      }
    }
  }, []);

  const startCall = useCallback(() => runLifecycle(doStart), [runLifecycle, doStart]);
  const stopCall = useCallback(() => runLifecycle(doStop), [runLifecycle, doStop]);

                                                                     
  useEffect(() => {
    if (open) {
      startCall();
    } else {
      void stopCall();
      setPhase('idle');
      setNotice(null);
      if (noticeTimerRef.current) { clearTimeout(noticeTimerRef.current); noticeTimerRef.current = null; }
    }
                                                   
    return () => {
      void stopCall();
      if (noticeTimerRef.current) { clearTimeout(noticeTimerRef.current); noticeTimerRef.current = null; }
    };
                                                                               
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

                                                                            
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    const tick = () => {
      const call = callRef.current;
      if (call) {
        micLevelRef.current = call.micLevel();
        outLevelRef.current = call.outputLevel();
      } else {
        micLevelRef.current = 0;
        outLevelRef.current = 0;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open]);

                                                                            
  useEffect(() => {
    const el = transcriptRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

                                                                             
  const toggleMute = useCallback(() => {
    const call = callRef.current;
    if (!call) return;
    const nextMuted = !call.isMuted();
    call.setMuted(nextMuted);
    setMuted(nextMuted);
  }, []);

  const interrupt = useCallback(() => {
    callRef.current?.interrupt();
  }, []);

  const endCall = useCallback(() => {
    void stopCall();
    onClose();
  }, [stopCall, onClose]);

  const retry = useCallback(() => {
                                                                                
                                                                                 
    void stopCall();
    void startCall();
  }, [stopCall, startCall]);

                                                                               
                                                                            
                                                                               
  const pttPress = useCallback(() => {
    if (pttActiveRef.current) return;                                                     
    const call = callRef.current;
    if (!call) return;
    pttActiveRef.current = true;
    pttPrevMutedRef.current = call.isMuted();
    call.setMuted(false);
    setMuted(false);
  }, []);

  const pttRelease = useCallback(() => {
    if (!pttActiveRef.current) return;                                   
    pttActiveRef.current = false;
    const call = callRef.current;
    if (!call) return;
                                                               
    call.setMuted(pttPrevMutedRef.current);
    setMuted(pttPrevMutedRef.current);
    call.commit();
  }, []);

  const connecting = phase === 'connecting';
  const live = phase === 'live';
  const errored = phase === 'error' || !!error;
  const ended = phase === 'closed' && !error;

  return (
    <Modal
      open={open}
      onClose={endCall}
      title="Voice call with Grok"
      icon={<Radio size={16} className="text-accent" aria-hidden="true" />}
      size="md"
      disableBackdropClose
    >
      <div className="flex flex-col items-center gap-5">
        {                }
        <div className="flex items-center gap-2" aria-live="polite">
          <StatusDot phase={phase} hasError={!!error} />
          <span className="text-[13px] font-medium text-text-secondary">
            {errored ? STATUS_LABEL.error : STATUS_LABEL[phase]}
          </span>
          {live && (
            <Badge variant="success" className="ml-1">
              {muted ? 'Mic muted' : 'Listening'}
            </Badge>
          )}
        </div>

        {                                                                          
                                                                }
        <div className="w-full flex flex-col items-center gap-2">
          <button
            onClick={() => setDevicesOpen((v) => !v)}
            aria-expanded={devicesOpen}
            className="inline-flex items-center gap-1.5 text-[11px] text-text-tertiary hover:text-text-secondary transition-colors"
          >
            <SlidersHorizontal size={12} /> {devicesOpen ? 'Hide audio devices' : 'Audio devices (mic / speaker)'}
          </button>
          {notice && (
            <div className="inline-flex items-center gap-1.5 text-[11px] text-warn animate-fade-in" role="status">
              <AlertCircle size={12} /> {notice}
            </div>
          )}
          {devicesOpen && (
            <div className="w-full rounded-xl border border-border-subtle bg-bg-panel p-3 animate-fade-in">
              <AudioDevicePicker
                onInputChange={(id) => { void callRef.current?.setInputDevice(id); }}
                onOutputChange={(id) => { callRef.current?.setOutputDevice(id); }}
              />
            </div>
          )}
        </div>

        {                                                                         
                                                                               
                                                                                   }
        <div className="w-full grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="Voice"
            value={voiceId}
            onChange={(e) => onPickVoice(e.target.value)}
          >
            {voices.map((v) => (
              <option key={v.voice_id} value={v.voice_id}>
                {grokVoiceLabel(v)}
              </option>
            ))}
          </Select>
          <div className="flex flex-col gap-1">
            <Select
              label="Persona"
              value={personaId}
              onChange={(e) => onPickPersona(e.target.value)}
            >
              {GROK_PERSONAS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <span className="text-[11px] leading-snug text-text-tertiary">
              {grokPersonaById(personaId).blurb}
            </span>
          </div>
        </div>

        {                 }
        <VoiceOrb
          micLevelRef={micLevelRef}
          outLevelRef={outLevelRef}
          phase={phase}
          muted={muted}
          active={open && (connecting || live)}
        />

        {                                                     }
        {connecting && (
          <div className="flex items-center gap-2 text-text-tertiary text-xs">
            <Spinner size={14} />
            <span>Opening a secure voice session...</span>
          </div>
        )}

        {errored && (
          <div
            role="alert"
            className="w-full rounded-lg border border-danger/40 bg-danger/15 px-3 py-2.5 flex items-start gap-2"
          >
            <AlertCircle size={15} className="text-danger shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <p className="text-[13px] text-text-primary">
                {error || 'The voice connection failed.'}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw size={13} />}
              onClick={retry}
            >
              Retry
            </Button>
          </div>
        )}

        {ended && (
          <p className="text-text-tertiary text-xs">The call ended. Start again to keep talking.</p>
        )}

        {                }
        <div
          ref={transcriptRef}
          aria-live="polite"
          aria-label="Call transcript"
          className={cn(
            'w-full min-h-[120px] max-h-[34vh] overflow-y-auto rounded-xl border border-border-subtle bg-bg-panel p-3 flex flex-col gap-2',
          )}
        >
          {lines.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-center px-4">
              <p className="text-text-muted text-xs leading-relaxed">
                {live
                  ? 'Say something. Grok is listening and will reply out loud.'
                  : 'Your conversation will appear here as you and Grok speak.'}
              </p>
            </div>
          ) : (
            lines.map((line) => <TranscriptBubble key={line.id} line={line} />)
          )}
        </div>

        {              }
        <div className="w-full flex items-center justify-center gap-2 flex-wrap">
          <Button
            variant={muted ? 'danger' : 'secondary'}
            size="md"
            leftIcon={muted ? <MicOff size={15} /> : <Mic size={15} />}
            onClick={toggleMute}
            disabled={!live && !connecting}
            aria-pressed={muted}
          >
            {muted ? 'Unmute' : 'Mute'}
          </Button>

          <Button
            variant="secondary"
            size="md"
            leftIcon={<Hand size={15} />}
            onClick={interrupt}
            disabled={!live}
            title="Stop Grok and let yourself talk"
          >
            Let me talk
          </Button>

          {                                                                   }
          <Button
            variant="ghost"
            size="md"
                                                                              
                                                                                  
                                                                                  
                                                                                   
            onPointerDown={pttPress}
            onPointerUp={pttRelease}
            onPointerLeave={pttRelease}
            onPointerCancel={pttRelease}
            onKeyDown={(e) => {
              if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
                e.preventDefault();
                pttPress();
              }
            }}
            onKeyUp={(e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault();
                pttRelease();
              }
            }}
            onBlur={pttRelease}
            disabled={!live}
            aria-label="Push to talk: hold (mouse) or hold Space/Enter to speak one phrase, release to let Grok respond"
            title="Hold (or press and hold Space/Enter) to send one phrase, release to let Grok respond"
          >
            Hold to talk
          </Button>

          <Button
            variant="danger"
            size="md"
            leftIcon={<PhoneOff size={15} />}
            onClick={endCall}
          >
            End call
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
//                              
// ---------------------------------------------------------------------------
function StatusDot({ phase, hasError }: { phase: GrokCallPhase; hasError: boolean }) {
  const tone = hasError
    ? 'bg-danger'
    : phase === 'live'
      ? 'bg-success'
      : phase === 'connecting'
        ? 'bg-warn'
        : 'bg-text-muted';
  const pulse = phase === 'live' || phase === 'connecting';
  return (
    <span className="relative inline-flex h-2.5 w-2.5" aria-hidden="true">
      {pulse && (
        <span
          className={cn(
            'absolute inset-0 rounded-full opacity-60 animate-ping motion-reduce:animate-none',
            tone,
          )}
        />
      )}
      <span className={cn('relative inline-flex h-2.5 w-2.5 rounded-full', tone)} />
    </span>
  );
}

// ---------------------------------------------------------------------------
//                                
// ---------------------------------------------------------------------------
function TranscriptBubble({ line }: { line: TranscriptLine }) {
  const isUser = line.role === 'user';
  return (
    <div className={cn('flex', isUser ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[85%] rounded-2xl px-3 py-2 text-[13px] leading-relaxed',
          isUser
            ? 'bg-accent/15 text-text-primary rounded-br-sm'
            : 'bg-bg-elevated text-text-secondary rounded-bl-sm',
          !line.final && 'opacity-80',
        )}
      >
        <span className="block text-2xs font-semibold mb-0.5 text-text-tertiary">
          {isUser ? 'You' : 'Grok'}
        </span>
        {line.text || (
          <span className="inline-flex gap-0.5 align-middle" aria-hidden="true">
            <Dot /> <Dot d={150} /> <Dot d={300} />
          </span>
        )}
      </div>
    </div>
  );
}

function Dot({ d = 0 }: { d?: number }) {
  return (
    <span
      className="inline-block h-1 w-1 rounded-full bg-text-muted animate-pulse motion-reduce:animate-none"
      style={{ animationDelay: `${d}ms` }}
    />
  );
}

// ---------------------------------------------------------------------------
                                                                             
                                                                              
                                                                                
//                    
// ---------------------------------------------------------------------------
function VoiceOrb({
  micLevelRef,
  outLevelRef,
  phase,
  muted,
  active,
}: {
  micLevelRef: MutableRefObject<number>;
  outLevelRef: MutableRefObject<number>;
  phase: GrokCallPhase;
  muted: boolean;
  active: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

                                                                                  
  const colorsRef = useRef<{ accent: string; accentRgb: string; muted: string }>({
    accent: '#cc785c',
    accentRgb: '204 120 92',
    muted: '#8a8073',
  });
  useEffect(() => {
    try {
      const cs = getComputedStyle(document.documentElement);
      const accent = cs.getPropertyValue('--accent').trim() || '#cc785c';
      const accentRgb = cs.getPropertyValue('--accent-rgb').trim() || '204 120 92';
      const muted = cs.getPropertyValue('--text-muted').trim() || '#8a8073';
      colorsRef.current = { accent, accentRgb, muted };
    } catch {
                         
    }
  }, [phase]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const SIZE = 168;
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    ctx.scale(dpr, dpr);
    const cx = SIZE / 2;
    const cy = SIZE / 2;
    const baseR = 42;

    let raf = 0;
    let t = 0;
    let smoothMic = 0;
    let smoothOut = 0;

    const draw = () => {
      t += 0.016;
      const { accentRgb, muted: mutedColor } = colorsRef.current;
      const rgb = accentRgb || '204 120 92';

                                                                               
                                                        
      const micRaw = active && !muted ? micLevelRef.current : 0;
      const outRaw = active ? outLevelRef.current : 0;
      smoothMic = smoothMic * 0.82 + micRaw * 0.18;
      smoothOut = smoothOut * 0.82 + outRaw * 0.18;

      const ampScale = reducedMotion ? 0.4 : 1;
      const breathe = active ? (Math.sin(t * 1.6) * 0.5 + 0.5) * 3 * ampScale : 0;
      const micSwell = Math.min(1, smoothMic * 7) * 26 * ampScale;
      const outSwell = Math.min(1, smoothOut * 5) * 30 * ampScale;
      const energy = Math.max(micSwell, outSwell);

      ctx.clearRect(0, 0, SIZE, SIZE);

                                                                                 
      const drawRing = (radius: number, alpha: number, width: number) => {
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${rgb} / ${alpha})`;
        ctx.lineWidth = width;
        ctx.stroke();
      };

                                                                
      if (outSwell > 0.5) {
        drawRing(baseR + 18 + outSwell, Math.min(0.5, 0.12 + smoothOut * 2), 2);
        drawRing(baseR + 30 + outSwell * 1.4, Math.min(0.3, 0.06 + smoothOut * 1.2), 1.5);
      }
                                                
      if (micSwell > 0.5 && !muted) {
        drawRing(baseR + 10 + micSwell * 0.7, Math.min(0.45, 0.1 + smoothMic * 2.2), 2);
      }

                                       
      const coreR = baseR + breathe + energy * 0.5;
      const grad = ctx.createRadialGradient(cx, cy - coreR * 0.25, coreR * 0.1, cx, cy, coreR);
      if (muted && active) {
                                                                   
        grad.addColorStop(0, hexWithAlpha(mutedColor, 0.55));
        grad.addColorStop(1, hexWithAlpha(mutedColor, 0.08));
      } else {
        const peak = Math.min(1, 0.5 + smoothOut * 3 + smoothMic * 2);
        grad.addColorStop(0, `rgba(${rgb} / ${0.85 * (active ? 1 : 0.4)})`);
        grad.addColorStop(0.6, `rgba(${rgb} / ${0.4 * (active ? 1 : 0.3)})`);
        grad.addColorStop(1, `rgba(${rgb} / ${0.05})`);
                                                   
        if (peak > 0.6 && !reducedMotion) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const hl = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 0.7);
          hl.addColorStop(0, `rgba(${rgb} / ${(peak - 0.6) * 0.5})`);
          hl.addColorStop(1, `rgba(${rgb} / 0)`);
          ctx.fillStyle = hl;
          ctx.beginPath();
          ctx.arc(cx, cy, coreR * 0.7, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

                            
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${rgb} / ${active ? 0.5 : 0.2})`;
      ctx.lineWidth = 1.25;
      ctx.stroke();

      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
                                                              
  }, [active, muted, reducedMotion, micLevelRef, outLevelRef]);

  return (
    <div className="relative flex items-center justify-center" style={{ width: 168, height: 168 }}>
      <canvas
        ref={canvasRef}
        style={{ width: 168, height: 168 }}
        role="img"
        aria-label={
          muted
            ? 'Microphone muted'
            : phase === 'live'
              ? 'Voice call active'
              : phase === 'connecting'
                ? 'Connecting voice call'
                : 'Voice call idle'
        }
      />
      {                                                             }
      <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
        {muted && phase !== 'idle' ? (
          <MicOff size={22} className="text-text-secondary" aria-hidden="true" />
        ) : (
          <Mic
            size={22}
            className={cn(
              phase === 'live' ? 'text-accent-foreground' : 'text-text-tertiary',
              'transition-colors',
            )}
            aria-hidden="true"
          />
        )}
      </span>
    </div>
  );
}

                                                                                   
function hexWithAlpha(color: string, alpha: number): string {
  const c = color.trim();
  if (c.startsWith('#')) {
    const hex = c.slice(1);
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((ch) => ch + ch)
            .join('')
        : hex;
    const r = parseInt(full.slice(0, 2), 16);
    const g = parseInt(full.slice(2, 4), 16);
    const b = parseInt(full.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
                                 
  const parts = c.split(/[\s,]+/).filter(Boolean);
  if (parts.length >= 3) return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`;
  return `rgba(204, 120, 92, ${alpha})`;
}
