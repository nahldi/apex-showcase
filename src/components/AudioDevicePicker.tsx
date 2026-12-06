                                                                               
                                                                              
                                                                               
                                                                                   
                                                        
  
                                                                              
                                                                             
import { useCallback, useEffect, useState } from 'react';
import { Mic, Volume2, RefreshCw } from 'lucide-react';
import { Select } from './ui';
import { listAudioDevices } from '../lib/grokRealtime';

export const AUDIO_INPUT_KEY = 'audioInputDeviceId';
export const AUDIO_OUTPUT_KEY = 'audioOutputDeviceId';

interface Props {
                                                                                    
  onInputChange?: (deviceId: string) => void;
                                                                                        
  onOutputChange?: (deviceId: string) => void;
  className?: string;
}

export function AudioDevicePicker({ onInputChange, onOutputChange, className }: Props) {
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [inputId, setInputId] = useState('');
  const [outputId, setOutputId] = useState('');
  const [needPerm, setNeedPerm] = useState(false);
  const [saving, setSaving] = useState<'input' | 'output' | null>(null);
  const [error, setError] = useState('');
                                                                              
                                                                                 
  const outputSupported = typeof (window.AudioContext?.prototype as unknown as { setSinkId?: unknown })?.setSinkId === 'function';

  const load = useCallback(async () => {
    const { inputs: ins, outputs: outs } = await listAudioDevices();
    setInputs(ins);
    setOutputs(outs);
                                                                             
    setNeedPerm(ins.length > 0 && !ins.some((d) => d.label));
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const s = (await window.api.settings.get().catch(() => ({}))) as Record<string, unknown>;
      if (!alive) return;
      setInputId(typeof s[AUDIO_INPUT_KEY] === 'string' ? (s[AUDIO_INPUT_KEY] as string) : '');
      setOutputId(typeof s[AUDIO_OUTPUT_KEY] === 'string' ? (s[AUDIO_OUTPUT_KEY] as string) : '');
      await load();
    })();
    const md = navigator.mediaDevices;
    md?.addEventListener?.('devicechange', load);
    return () => { alive = false; md?.removeEventListener?.('devicechange', load); };
  }, [load]);

  const grant = useCallback(async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
    } catch {                                                       }
    await load();
  }, [load]);

  const pickInput = useCallback(async (id: string) => {
    if (saving) return;
    setSaving('input');
    setError('');
    try {
      await window.api.settings.set({ [AUDIO_INPUT_KEY]: id });
      setInputId(id);
      onInputChange?.(id);
    } catch (cause) {
      setError(`Microphone change was not saved: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setSaving(null);
    }
  }, [onInputChange, saving]);

  const pickOutput = useCallback(async (id: string) => {
    if (saving) return;
    setSaving('output');
    setError('');
    try {
      await window.api.settings.set({ [AUDIO_OUTPUT_KEY]: id });
      setOutputId(id);
      onOutputChange?.(id);
    } catch (cause) {
      setError(`Speaker change was not saved: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setSaving(null);
    }
  }, [onOutputChange, saving]);

  return (
    <div className={['flex flex-col gap-3', className || ''].join(' ')}>
      {                                                                       
                                                                        
                                                                               
                                                                                 }
      <Select
        label="Microphone"
        value={needPerm ? '' : inputId}
        disabled={needPerm || saving !== null}
        onChange={(e) => void pickInput(e.target.value)}
      >
        <option value="">System default</option>
        {!needPerm && inputs.map((d, i) => (
          <option key={d.deviceId || i} value={d.deviceId}>
            {d.label || `Microphone ${i + 1}`}
          </option>
        ))}
      </Select>

      {outputSupported && (
        <Select
          label="Speaker / headset"
          value={needPerm ? '' : outputId}
          disabled={needPerm || saving !== null}
          onChange={(e) => void pickOutput(e.target.value)}
        >
          <option value="">System default</option>
          {!needPerm && outputs.map((d, i) => (
            <option key={d.deviceId || i} value={d.deviceId}>
              {d.label || `Output ${i + 1}`}
            </option>
          ))}
        </Select>
      )}

      {error && <div role="alert" className="text-[11px] text-danger">{error}</div>}
      <div className="flex items-center gap-2 text-[11px] text-text-tertiary">
        {needPerm ? (
          <button
            onClick={() => void grant()}
            className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-bg-panel px-2 py-1 text-text-secondary hover:text-text-primary hover:border-border transition-colors"
          >
            <Mic size={12} /> Allow mic to show device names
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <Volume2 size={12} className="text-text-muted" />
            Used for the Grok voice call.
          </span>
        )}
        <button
          onClick={() => void load()}
          title="Refresh device list"
          aria-label="Refresh device list"
          className="ml-auto inline-flex items-center justify-center h-6 w-6 rounded-md text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors"
        >
          <RefreshCw size={12} />
        </button>
      </div>
    </div>
  );
}
