                                                                                    
                                                                       

import { useState } from 'react';
import { Sparkles, ImagePlus, Send } from 'lucide-react';
import { Button, Textarea, Select, Badge } from '../ui';
import { parseGrokMedia } from '../../lib/grokMedia';
import type { GrokMediaItem } from '../../lib/grokMedia';
import { grokCall } from './grokCall';
import { MediaResult } from './MediaView';

const IMAGE_MODELS = [
  { id: 'grok-imagine-image-quality', label: 'Imagine Image (Quality)' },
  { id: 'grok-imagine-image', label: 'Imagine Image (Fast)' },
];
const ASPECT_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'];

interface Props {
                                                                               
  onGenerated: (items: GrokMediaItem[], prompt: string) => void;
                                                                                
  onSendToChat?: (item: GrokMediaItem) => void;
}

export function ImageTab({ onGenerated, onSendToChat }: Props) {
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState(IMAGE_MODELS[0].id);
  const [aspect, setAspect] = useState('1:1');
  const [resolution, setResolution] = useState<'1k' | '2k'>('1k');
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<GrokMediaItem[]>([]);

  const canGenerate = prompt.trim().length > 0 && !busy;

  async function generate() {
    const text = prompt.trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    try {
      const r = await grokCall('generate_grok_image', {
        prompt: text,
        model,
        n: count,
        aspect_ratio: aspect,
        resolution,
        save_artifacts: true,
      });
      if (!r.ok) {
        setError(r.error || 'Image generation failed.');
        return;
      }
      const media = parseGrokMedia(r).filter((m) => m.kind === 'image');
      if (media.length === 0) {
        setError('Grok returned no image. Try a different prompt.');
        return;
      }
      setResults(media);
      onGenerated(media, text);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Textarea
        label="Prompt"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            if (canGenerate) generate();
          }
        }}
        placeholder="A terracotta-glazed ceramic robot reading a book in a sunlit studio, warm editorial photography"
        rows={3}
        disabled={busy}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Select label="Model" value={model} onChange={(e) => setModel(e.target.value)} disabled={busy}>
          {IMAGE_MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </Select>
        <Select label="Aspect" value={aspect} onChange={(e) => setAspect(e.target.value)} disabled={busy}>
          {ASPECT_RATIOS.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </Select>
        <Select
          label="Resolution"
          value={resolution}
          onChange={(e) => setResolution(e.target.value as '1k' | '2k')}
          disabled={busy}
        >
          <option value="1k">1K</option>
          <option value="2k">2K</option>
        </Select>
        <Select label="Count" value={String(count)} onChange={(e) => setCount(Number(e.target.value))} disabled={busy}>
          {[1, 2, 3, 4].map((n) => (
            <option key={n} value={n}>
              {n} {n === 1 ? 'image' : 'images'}
            </option>
          ))}
        </Select>
      </div>

      <div className="flex items-center justify-between">
        <span className="text-[11px] text-text-muted">Press Cmd/Ctrl + Enter to generate.</span>
        <Button variant="primary" onClick={generate} disabled={!canGenerate} loading={busy} leftIcon={<Sparkles size={15} />}>
          {busy ? 'Generating' : 'Generate image'}
        </Button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[12px] text-danger animate-fade-in">
          <span className="flex-1">{error}</span>
        </div>
      )}

      {results.length > 0 && (
        <div className="flex flex-col gap-2 animate-fade-in">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-tertiary">Result</span>
            <Badge variant="accent">{results.length}</Badge>
          </div>
          <div className={results.length > 1 ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-1 gap-3'}>
            {results.map((m, i) => (
              <div key={m.path || m.url || i} className="flex flex-col gap-2">
                <MediaResult item={m} />
                {onSendToChat && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onSendToChat(m)}
                    leftIcon={<Send size={13} />}
                    className="self-start"
                  >
                    Send to chat
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {results.length === 0 && !error && !busy && (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border-subtle bg-bg-panel/40 py-10 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent/10 text-accent">
            <ImagePlus size={20} aria-hidden="true" />
          </span>
          <p className="text-[13px] font-medium text-text-primary">Describe an image to create</p>
          <p className="max-w-xs text-[12px] text-text-tertiary">Grok Imagine renders it. Results land here and in your gallery.</p>
        </div>
      )}
    </div>
  );
}
