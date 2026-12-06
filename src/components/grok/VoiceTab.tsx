                                                                                  
                                                                          
                                                                                 
                                                                                 

import { useEffect, useMemo, useState } from 'react';
import { Mic, AudioLines, Search, Send, Phone, FileAudio, Loader2 } from 'lucide-react';
import { Button, Textarea, Select, Input } from '../ui';
import { parseGrokMedia } from '../../lib/grokMedia';
import type { GrokMediaItem } from '../../lib/grokMedia';
import { grokCall, grokJson } from './grokCall';
import { MediaResult } from './MediaView';
import type { GrokVoice } from './types';

const TEXT_MAX = 15000;
                                                                                 
const FALLBACK_VOICES: GrokVoice[] = [
  { voice_id: 'ara', name: 'Ara', language: 'Multilingual', gender: 'female' },
  { voice_id: 'eve', name: 'Eve', language: 'Multilingual', gender: 'female' },
  { voice_id: 'leo', name: 'Leo', language: 'Multilingual', gender: 'male' },
  { voice_id: 'rex', name: 'Rex', language: 'Multilingual', gender: 'male' },
  { voice_id: 'sal', name: 'Sal', language: 'Multilingual', gender: 'male' },
];

interface Props {
  onGenerated: (items: GrokMediaItem[], textOrPrompt: string) => void;
  onSendToChat?: (item: GrokMediaItem) => void;
                                                                           
  onStartLiveCall?: () => void;
}

function voiceLabel(v: GrokVoice): string {
  const name = v.name || v.voice_id;
  const bits = [v.gender, v.language].filter(Boolean).join(', ');
  return bits ? `${name} (${bits})` : name;
}

export function VoiceTab({ onGenerated, onSendToChat, onStartLiveCall }: Props) {
  const [text, setText] = useState('');
  const [voices, setVoices] = useState<GrokVoice[]>(FALLBACK_VOICES);
  const [voicesLoading, setVoicesLoading] = useState(true);
  const [voiceId, setVoiceId] = useState(FALLBACK_VOICES[0].voice_id);
  const [voiceQuery, setVoiceQuery] = useState('');
  const [speed, setSpeed] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GrokMediaItem | null>(null);

                              
  const [sttBusy, setSttBusy] = useState(false);
  const [sttText, setSttText] = useState<string | null>(null);
  const [sttError, setSttError] = useState<string | null>(null);

                                   
  useEffect(() => {
    let alive = true;
    (async () => {
      setVoicesLoading(true);
      try {
        const r = await grokCall('list_grok_voices', {});
        if (!alive) return;
        if (r.ok) {
          const j = grokJson(r.result);
          const list: GrokVoice[] = Array.isArray(j?.data?.voices)
            ? j.data.voices
            : Array.isArray(j?.voices)
              ? j.voices
              : [];
          const clean = list.filter((v: any) => v && typeof v.voice_id === 'string');
          if (clean.length > 0) {
            setVoices(clean);
                                                                       
            setVoiceId((cur) => (clean.some((v) => v.voice_id === cur) ? cur : clean[0].voice_id));
          }
        }
      } catch {
                                  
      } finally {
        if (alive) setVoicesLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

                                                      
  const grouped = useMemo(() => {
    const q = voiceQuery.trim().toLowerCase();
    const filtered = q
      ? voices.filter(
          (v) =>
            (v.name || '').toLowerCase().includes(q) ||
            v.voice_id.toLowerCase().includes(q) ||
            (v.language || '').toLowerCase().includes(q),
        )
      : voices;
    const map = new Map<string, GrokVoice[]>();
    for (const v of filtered) {
      const lang = v.language || 'Other';
      if (!map.has(lang)) map.set(lang, []);
      map.get(lang)!.push(v);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [voices, voiceQuery]);

  const filteredCount = grouped.reduce((n, [, vs]) => n + vs.length, 0);
  const canGenerate = text.trim().length > 0 && text.length <= TEXT_MAX && !busy;

  async function generate() {
    const t = text.trim();
    if (!t) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
                                                                               
                                                                                   
                                                                                    
                                                                                  
      const selVoice = voices.find((v) => v.voice_id === voiceId);
      const lang = selVoice?.language && selVoice.language.toLowerCase() !== 'multilingual'
        ? selVoice.language
        : undefined;
      const r = await grokCall('synthesize_speech', {
        text: t,
        voice_id: voiceId,
        speed,
        ...(lang ? { language: lang } : {}),
      });
      if (!r.ok) {
        setError(r.error || 'Speech synthesis failed.');
        return;
      }
      const media = parseGrokMedia(r).filter((m) => m.kind === 'audio');
      if (media.length === 0) {
        setError('Grok returned no audio. Try again.');
        return;
      }
      const item = media[0];
      setResult(item);
      onGenerated([item], t);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function transcribe() {
    setSttBusy(true);
    setSttError(null);
    setSttText(null);
    try {
      const picked = await window.api.attachment.pick();
      const file = (picked || []).find((a) => a && a.path);
      if (!file?.path) {
        setSttBusy(false);
        return;                                                     
      }
      const r = await grokCall('transcribe_audio', { file_path: file.path });
      if (!r.ok) {
        setSttError(r.error || 'Transcription failed.');
        return;
      }
      const j = grokJson(r.result);
                                                                               
                                                                                
                                                          
      const rawText = j?.data?.text ?? j?.text;
      if (j == null || typeof rawText !== 'string') {
        setSttError('Could not read the transcription response.');
        return;
      }
      setSttText(rawText.trim() ? rawText : 'No speech detected.');
    } catch (e) {
      setSttError(e instanceof Error ? e.message : String(e));
    } finally {
      setSttBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {                              }
      <div className="flex items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent/5 px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
            <Phone size={16} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-text-primary">Talk to Grok live</div>
            <div className="text-[11px] text-text-tertiary">Real-time two-way voice conversation.</div>
          </div>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={() => onStartLiveCall?.()}
          disabled={!onStartLiveCall}
          leftIcon={<Phone size={14} />}
          title={onStartLiveCall ? 'Start a live voice call' : 'Live voice call is not available here'}
        >
          Start live call
        </Button>
      </div>

      <Textarea
        label="Text to speak"
        value={text}
        onChange={(e) => setText(e.target.value.slice(0, TEXT_MAX))}
        placeholder="Type anything for Grok to read aloud."
        rows={4}
        disabled={busy}
        error={text.length >= TEXT_MAX ? `Max ${TEXT_MAX.toLocaleString()} characters.` : undefined}
      />
      <div className="-mt-2 text-right text-[10px] tabular-nums text-text-muted">
        {text.length.toLocaleString()} / {TEXT_MAX.toLocaleString()}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Input
            size="sm"
            value={voiceQuery}
            onChange={(e) => setVoiceQuery(e.target.value)}
            placeholder="Search voices by name or language"
            leftIcon={<Search size={13} />}
            aria-label="Search voices"
            disabled={busy}
          />
          <div className="relative">
            <Select
              label={
                <span className="flex items-center gap-1.5">
                  Voice
                  {voicesLoading && <Loader2 size={11} className="animate-spin text-text-tertiary" aria-hidden="true" />}
                  <span className="text-text-muted">({filteredCount})</span>
                </span>
              }
              value={voiceId}
              onChange={(e) => setVoiceId(e.target.value)}
              disabled={busy}
            >
              {grouped.length === 0 ? (
                <option value={voiceId} disabled>
                  No voices match
                </option>
              ) : (
                grouped.map(([lang, vs]) => (
                  <optgroup key={lang} label={lang}>
                    {vs.map((v) => (
                      <option key={v.voice_id} value={v.voice_id}>
                        {voiceLabel(v)}
                      </option>
                    ))}
                  </optgroup>
                ))
              )}
            </Select>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="grok-tts-speed" className="text-xs font-medium text-text-secondary select-none">
            Speed: <span className="tabular-nums text-text-primary">{speed.toFixed(2)}x</span>
          </label>
          <input
            id="grok-tts-speed"
            type="range"
            min={0.7}
            max={1.5}
            step={0.05}
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            disabled={busy}
            className="accent-accent h-9 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          />
          <div className="flex justify-between text-[10px] text-text-muted">
            <span>0.7x</span>
            <span>1.5x</span>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end">
        <Button variant="primary" onClick={generate} disabled={!canGenerate} loading={busy} leftIcon={<AudioLines size={15} />}>
          {busy ? 'Synthesizing' : 'Generate speech'}
        </Button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[12px] text-danger animate-fade-in">
          <span className="flex-1">{error}</span>
        </div>
      )}

      {result && (
        <div className="flex flex-col gap-2 animate-fade-in">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-tertiary">Result</span>
          <MediaResult item={result} />
          {onSendToChat && (
            <Button variant="ghost" size="sm" onClick={() => onSendToChat(result)} leftIcon={<Send size={13} />} className="self-start">
              Send to chat
            </Button>
          )}
        </div>
      )}

      {!result && !busy && !error && (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border-subtle bg-bg-panel/40 py-8 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent/10 text-accent">
            <Mic size={20} aria-hidden="true" />
          </span>
          <p className="text-[13px] font-medium text-text-primary">Type text to hear it spoken</p>
          <p className="max-w-xs text-[12px] text-text-tertiary">Pick from {voices.length} Grok voices, set the pace, and generate.</p>
        </div>
      )}

      {                           }
      <div className="rounded-xl border border-border-subtle bg-bg-panel/40 p-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <FileAudio size={15} className="text-text-tertiary shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-[12px] font-medium text-text-primary">Transcribe an audio file</div>
              <div className="text-[11px] text-text-tertiary truncate">Speech to text with Grok.</div>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={transcribe} loading={sttBusy} disabled={sttBusy}>
            {sttBusy ? 'Transcribing' : 'Pick file'}
          </Button>
        </div>
        {sttError && <p className="mt-2 text-[11px] text-danger">{sttError}</p>}
        {sttText && (
          <div className="mt-2.5 rounded-lg border border-border-subtle bg-bg-input p-2.5 text-[12px] leading-relaxed text-text-secondary">
            {sttText}
          </div>
        )}
      </div>
    </div>
  );
}
