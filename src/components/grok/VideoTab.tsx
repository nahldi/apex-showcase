                                                                         
                                                                            
                                                                            
                                                                        

import { useEffect, useRef, useState } from 'react';
import { Clapperboard, Film, Send, Loader2 } from 'lucide-react';
import { Button, Textarea, Select, Input } from '../ui';
import { parseGrokMedia } from '../../lib/grokMedia';
import type { GrokMediaItem } from '../../lib/grokMedia';
import { grokCall, grokJson } from './grokCall';
import { MediaResult } from './MediaView';

const VIDEO_MODELS = [
  { id: 'grok-imagine-video-1.5', label: 'Imagine Video 1.5 (newest)' },
  { id: 'grok-imagine-video', label: 'Imagine Video' },
];
const VIDEO_ASPECTS = ['16:9', '9:16', '1:1'];
const POLL_INTERVAL_MS = 5000;
const POLL_TIMEOUT_MS = 5 * 60 * 1000;

interface Props {
  onGenerated: (items: GrokMediaItem[], prompt: string) => void;
  onSendToChat?: (item: GrokMediaItem) => void;
}

const sleep = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

                                                                           
                                                                                 
                                                                               
                                                                                 
                                                   
const PER_CALL_TIMEOUT_MS = 60000;

async function callWithTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function VideoTab({ onGenerated, onSendToChat }: Props) {
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState(VIDEO_MODELS[0].id);
  const [duration, setDuration] = useState(5);
  const [aspect, setAspect] = useState('16:9');
  const [sourceImage, setSourceImage] = useState('');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GrokMediaItem | null>(null);

                                                                     
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const canGenerate = prompt.trim().length > 0 && !busy;

  async function generate() {
    const text = prompt.trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setPhase('Submitting');
    setElapsed(0);
    const startedAt = Date.now();
    try {
                                                                                      
                                                                                    
                                                                                    
                                                                                        
      let imageArg = sourceImage.trim();
      if (!imageArg && /1\.5/.test(model)) {
        setPhase('Creating seed image');
        const seed = await callWithTimeout(
          grokCall('generate_grok_image', { prompt: text, model: 'grok-imagine-image', n: 1, save_artifacts: true }),
          PER_CALL_TIMEOUT_MS,
          'Seed image',
        );
        if (!seed.ok) {
          setError(seed.error || 'Could not create a seed image for the 1.5 (image-to-video) model. Try the base model or attach a source image.');
          return;
        }
        const img = parseGrokMedia(seed).find((m) => m.kind === 'image');
        if (img) imageArg = img.path || img.url || '';
        if (!imageArg) {
          setError('The seed image generated but produced no usable file. Try the base model, or attach a source image.');
          return;
        }
      }
      const args: Record<string, unknown> = {
        prompt: text,
        model,
        duration,
        aspect_ratio: aspect,
      };
      if (imageArg) args.image = imageArg;

      setPhase('Submitting');
      const start = await callWithTimeout(
        grokCall('generate_grok_video', args),
        PER_CALL_TIMEOUT_MS,
        'Starting the video',
      );
      if (!start.ok) {
        setError(start.error || 'Video generation failed to start.');
        return;
      }
      const startJson = grokJson(start.result) || {};
      const requestId: string | undefined =
        startJson.request_id || startJson.requestId || startJson.id;
                                                                                   
      const immediate = parseGrokMedia(start).filter((m) => m.kind === 'video');
      if (immediate.length > 0) {
        finish(immediate[0], text);
        return;
      }
      if (!requestId) {
        setError('Grok did not return a video request id to poll.');
        return;
      }

      setPhase('Generating');
                   
      while (aliveRef.current) {
        if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
          setError('Video generation timed out after 5 minutes. The job may still finish on Grok.');
          return;
        }
        await sleep(POLL_INTERVAL_MS);
        if (!aliveRef.current) return;
        setElapsed(Math.round((Date.now() - startedAt) / 1000));

        let poll: Awaited<ReturnType<typeof grokCall>>;
        try {
                                                                               
                                                                             
          poll = await callWithTimeout(
            grokCall('poll_grok_video', { request_id: requestId, save_artifact: true }),
            PER_CALL_TIMEOUT_MS,
            'Polling the video',
          );
        } catch {
          if (!aliveRef.current) return;
          continue;
        }
        if (!aliveRef.current) return;
        if (!poll.ok) {
                                                                   
          continue;
        }
        const pj = grokJson(poll.result) || {};
        const status = String(pj.status || '').toLowerCase();
        if (status === 'failed' || status === 'error') {
          setError(pj.error || pj.message || 'Grok reported the video job failed.');
          return;
        }
        if (status === 'done' || status === 'completed' || status === 'succeeded') {
          const media = parseGrokMedia(poll).filter((m) => m.kind === 'video');
          if (media.length > 0) {
            finish(media[0], text);
            return;
          }
          setError('The video finished but no artifact was returned.');
          return;
        }
                                                  
      }
    } catch (e) {
      if (aliveRef.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (aliveRef.current) {
        setBusy(false);
        setPhase(null);
      }
    }
  }

  function finish(item: GrokMediaItem, text: string) {
    setResult(item);
    onGenerated([item], text);
  }

  return (
    <div className="flex flex-col gap-4">
      <Textarea
        label="Prompt"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder="A slow cinematic dolly through a misty terracotta canyon at golden hour"
        rows={3}
        disabled={busy}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Select label="Model" value={model} onChange={(e) => setModel(e.target.value)} disabled={busy}>
          {VIDEO_MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </Select>
        <Select label="Aspect" value={aspect} onChange={(e) => setAspect(e.target.value)} disabled={busy}>
          {VIDEO_ASPECTS.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </Select>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="grok-vid-dur" className="text-xs font-medium text-text-secondary select-none">
            Duration: <span className="tabular-nums text-text-primary">{duration}s</span>
          </label>
          <input
            id="grok-vid-dur"
            type="range"
            min={1}
            max={15}
            step={1}
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value))}
            disabled={busy}
            className="accent-accent h-9 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          />
        </div>
      </div>

      <Input
        label="Source image (optional path or URL, animates an image)"
        value={sourceImage}
        onChange={(e) => setSourceImage(e.target.value)}
        placeholder="C:\path\to\image.png  or  https://..."
        disabled={busy}
        className="font-mono text-xs"
      />

      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] text-text-muted">Video generation is async and can take 1-3 minutes.</span>
        <Button
          variant="primary"
          onClick={generate}
          disabled={!canGenerate}
          loading={busy}
          leftIcon={<Clapperboard size={15} />}
        >
          {busy ? 'Generating' : 'Generate video'}
        </Button>
      </div>

      {busy && phase && (
        <div className="flex items-center gap-3 rounded-xl border border-accent/30 bg-accent/5 px-4 py-3 animate-fade-in">
          <Loader2 size={16} className="animate-spin text-accent motion-reduce:animate-none" aria-hidden="true" />
          <div className="flex-1">
            <div className="text-[13px] font-medium text-text-primary">{phase} your video…</div>
            <div className="text-[11px] text-text-tertiary tabular-nums">
              {elapsed > 0 ? `${elapsed}s elapsed` : 'Starting'} · polling Grok every 5s
            </div>
          </div>
        </div>
      )}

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
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border-subtle bg-bg-panel/40 py-10 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent/10 text-accent">
            <Film size={20} aria-hidden="true" />
          </span>
          <p className="text-[13px] font-medium text-text-primary">Describe a clip to create</p>
          <p className="max-w-xs text-[12px] text-text-tertiary">Optionally animate a still by giving a source image.</p>
        </div>
      )}
    </div>
  );
}
