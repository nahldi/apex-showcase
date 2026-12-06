                                                                              
                                                                               
                                                                               
                                                                            
                                                                                  
  
                                                                               
                                                                               
  
          
                                                                                  
                                                                              
                                                                              
                                                                             
                                                                                 
                                       
                                                                                
                                                                               
                                                                               
                                                        
  
                                         

import type { GrokRealtimeEvent } from '../types';

const TARGET_SAMPLE_RATE = 24000;

// ---------------------------------------------------------------------------
                                                                             
                                                                              
//                                                 
// ---------------------------------------------------------------------------
const CAPTURE_WORKLET_SOURCE = `
class ApexCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    // ~20ms at the context rate; render quantum is 128 frames so we accumulate.
    this._frame = Math.max(256, Math.round(sampleRate * 0.02));
    this._buf = new Float32Array(this._frame);
    this._fill = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (input && input[0]) {
      const ch = input[0];
      for (let i = 0; i < ch.length; i++) {
        this._buf[this._fill++] = ch[i];
        if (this._fill >= this._frame) {
          // Transfer a copy so the buffer can be reused immediately.
          const out = this._buf.slice(0, this._fill);
          this.port.postMessage(out, [out.buffer]);
          this._fill = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('apex-capture', ApexCaptureProcessor);
`;

// ---------------------------------------------------------------------------
//                   
// ---------------------------------------------------------------------------

                                                                    
function resampleLinear(input: Float32Array, inRate: number, outRate: number): Float32Array {
  if (inRate === outRate) return input;
  const ratio = inRate / outRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcPos = i * ratio;
    const i0 = Math.floor(srcPos);
    const i1 = Math.min(i0 + 1, input.length - 1);
    const frac = srcPos - i0;
    out[i] = input[i0] * (1 - frac) + input[i1] * frac;
  }
  return out;
}

                                             
function floatToPcm16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

                                                                          
                                       
function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, i + CHUNK);
    binary += String.fromCharCode.apply(null, slice as unknown as number[]);
  }
  return btoa(binary);
}

                                                 
function base64Pcm16ToFloat32(b64: string): Float32Array {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
                                                                                 
                                                          
  const sampleCount = Math.floor(len / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return out;
}

// ---------------------------------------------------------------------------
//                                                                      
// ---------------------------------------------------------------------------
class PlaybackScheduler {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserBuf: Float32Array | null = null;
  private nextStartTime = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private level = 0;
  private sinkId: string | undefined;

                                                                                
                                                                                   
                                                                                     
  setSink(id?: string): void {
    this.sinkId = id || undefined;
    const ctx = this.ctx as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (ctx && this.sinkId !== undefined && typeof ctx.setSinkId === 'function') {
      ctx.setSinkId(this.sinkId).catch(() => {});
    }
  }

  async ensure(): Promise<AudioContext> {
    if (this.ctx && this.ctx.state !== 'closed') {
      if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
      return this.ctx;
    }
                                                                               
                                     
    const Ctor: typeof AudioContext =
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
      window.AudioContext;
    this.ctx = new Ctor({ sampleRate: TARGET_SAMPLE_RATE });
    if (this.sinkId) {
      const c = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
      if (typeof c.setSinkId === 'function') { try { await c.setSinkId(this.sinkId); } catch {} }
    }
    this.gain = this.ctx.createGain();
    this.gain.gain.value = 1;
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyserBuf = new Float32Array(this.analyser.fftSize);
    this.gain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);
    this.nextStartTime = 0;
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
    return this.ctx;
  }

                                                                            
  isReady(): boolean {
    return !!this.ctx && this.ctx.state !== 'closed';
  }

  enqueue(float32: Float32Array): void {
    if (!this.ctx || !this.gain || float32.length === 0) return;
    const buffer = this.ctx.createBuffer(1, float32.length, TARGET_SAMPLE_RATE);
    buffer.copyToChannel(float32 as Float32Array<ArrayBuffer>, 0);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.gain);
    const now = this.ctx.currentTime;
                                                                                
                                                                                 
    const startAt = Math.max(this.nextStartTime, now + 0.02);
    this.nextStartTime = startAt + buffer.duration;
    this.sources.add(src);
    src.onended = () => {
      this.sources.delete(src);
      try {
        src.disconnect();
      } catch {}
    };
    src.start(startAt);
  }

                                                                                
  flush(): void {
    for (const src of this.sources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {}
    }
    this.sources.clear();
    this.nextStartTime = this.ctx ? this.ctx.currentTime : 0;
  }

                                                                  
  outputLevel(): number {
    if (!this.analyser || !this.analyserBuf) return 0;
    this.analyser.getFloatTimeDomainData(this.analyserBuf as Float32Array<ArrayBuffer>);
    let sum = 0;
    for (let i = 0; i < this.analyserBuf.length; i++) {
      const v = this.analyserBuf[i];
      sum += v * v;
    }
    const rms = Math.sqrt(sum / this.analyserBuf.length);
                                                    
    this.level = this.level * 0.6 + rms * 0.4;
    return this.level;
  }

  async close(): Promise<void> {
    this.flush();
    const ctx = this.ctx;
    this.ctx = null;
    this.gain = null;
    this.analyser = null;
    this.analyserBuf = null;
    this.level = 0;
    if (ctx && ctx.state !== 'closed') {
      try {
        await ctx.close();
      } catch {}
    }
  }
}

// ---------------------------------------------------------------------------
//                            
// ---------------------------------------------------------------------------
export type GrokCallPhase = 'idle' | 'connecting' | 'live' | 'closed' | 'error';

export interface GrokRealtimeCallbacks {
                                                                    
  onPhase?: (phase: GrokCallPhase) => void;
                                                                         
                                                                                
                                                                          
  onTranscript?: (ev: { role: 'user' | 'assistant'; text: string; final: boolean; id?: string }) => void;
                                             
  onInfo?: (text: string) => void;
                                                                         
  onError?: (error: string) => void;
}

export interface GrokRealtimeStartOptions {
  model?: string;
                                                                                           
  inputDeviceId?: string;
                                                                                                           
  outputDeviceId?: string;
                                                                                 
                                                                             
  voiceId?: string;
                                                                                  
                                                                                    
  personaInstruction?: string;
}

                                                                                
                                                                                   
                                                                                 
export async function listAudioDevices(): Promise<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }> {
  try {
    const devs = await navigator.mediaDevices.enumerateDevices();
    return {
      inputs: devs.filter((d) => d.kind === 'audioinput'),
      outputs: devs.filter((d) => d.kind === 'audiooutput'),
    };
  } catch {
    return { inputs: [], outputs: [] };
  }
}

   
                                                                             
                                                                                
  
                                                                           
                        
                         
                                                          
                                                              
                                               
                       
   
export class GrokRealtimeCall {
  private cb: GrokRealtimeCallbacks;
  private playback = new PlaybackScheduler();

  private micStream: MediaStream | null = null;
  private captureCtx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;                 
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletUrl: string | null = null;
  private inputDeviceId: string | undefined;
  private outputDeviceId: string | undefined;

  private unsubscribe: (() => void) | null = null;
  private muted = false;
  private micLevelValue = 0;
  private started = false;
  private stopped = false;
  private lifecycleGeneration = 0;
  private phase: GrokCallPhase = 'idle';

  constructor(callbacks: GrokRealtimeCallbacks = {}) {
    this.cb = callbacks;
  }

  getPhase(): GrokCallPhase {
    return this.phase;
  }

  private setPhase(p: GrokCallPhase) {
    if (this.phase === p) return;
    this.phase = p;
    this.cb.onPhase?.(p);
  }

     
                                                                                
                                                                                 
                                                                             
     
  async start(opts: GrokRealtimeStartOptions = {}): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.stopped = false;
    const generation = ++this.lifecycleGeneration;
    this.inputDeviceId = opts.inputDeviceId || undefined;
    this.outputDeviceId = opts.outputDeviceId || undefined;
    this.playback.setSink(this.outputDeviceId);
    this.setPhase('connecting');

                                                                                   
    this.unsubscribe = window.api.grok.onRealtimeEvent((ev: GrokRealtimeEvent) => {
      this.handleEvent(ev);
    });

                                                                                
                                                                    
                                                                                 
                                                                            
    const startPayload: { model?: string; voiceId?: string; personaInstruction?: string } = {};
    if (opts.model) startPayload.model = opts.model;
    if (opts.voiceId) startPayload.voiceId = opts.voiceId;
    if (opts.personaInstruction) startPayload.personaInstruction = opts.personaInstruction;

    let res: { ok: boolean; error?: string };
    try {
      res = await window.api.grok.realtimeStart(
        startPayload as Parameters<typeof window.api.grok.realtimeStart>[0],
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to start the voice session.';
      this.fail(msg);
      return;
    }
    if (this.stopped) return;                        
    if (!res || !res.ok) {
      this.fail(res?.error || 'The voice service could not start.');
      return;
    }

                                                                            
                                                                          
    try {
      await this.openMic(generation);
    } catch (e) {
      const msg = micErrorMessage(e);
      this.fail(msg);
      return;
    }
                                                                                 
                                                                                
                                             
    try {
      await this.playback.ensure();
    } catch {
                                                                                 
    }
                                                                               
                                                                      
  }

  private handleEvent(ev: GrokRealtimeEvent) {
    if (this.stopped) return;
    switch (ev.type) {
      case 'state':
        if (ev.state === 'connecting') this.setPhase('connecting');
        else if (ev.state === 'live') this.setPhase('live');
        else if (ev.state === 'closed') {
                                                                                  
                                                                                  
          void this.stop(false);
        }
        break;
      case 'audio':
        if (ev.audio) this.playChunk(ev.audio);
        break;
      case 'transcript':
        if (ev.role && typeof ev.text === 'string') {
                                                                                 
                                                                           
          this.cb.onTranscript?.({ role: ev.role, text: ev.text, final: !!ev.final, id: ev.id });
        }
        break;
      case 'info':
        if (ev.text) this.cb.onInfo?.(ev.text);
        break;
      case 'error':
                                                                               
                                       
        this.cb.onError?.(ev.error || 'Voice session error.');
        break;
    }
  }

  private playChunk(b64: string) {
    let float32: Float32Array;
    try {
      float32 = base64Pcm16ToFloat32(b64);
    } catch {
      return;
    }
                                                                             
                                                              
    if (this.playback.isReady()) {
      this.playback.enqueue(float32);
    } else {
      this.playback
        .ensure()
        .then(() => {
          if (!this.stopped) this.playback.enqueue(float32);
        })
        .catch(() => {});
    }
  }

                                                                             
  private async openMic(generation = this.lifecycleGeneration): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        ...(this.inputDeviceId ? { deviceId: { exact: this.inputDeviceId } } : {}),
      },
      video: false,
    });
    if (this.stopped || generation !== this.lifecycleGeneration) {
      for (const track of stream.getTracks()) { try { track.stop(); } catch {} }
      return;
    }
    this.micStream = stream;

    const Ctor: typeof AudioContext =
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
      window.AudioContext;
    const context = new Ctor();
    this.captureCtx = context;
    if (context.state === 'suspended') await context.resume().catch(() => {});
    if (this.stopped || generation !== this.lifecycleGeneration) {
      for (const track of stream.getTracks()) { try { track.stop(); } catch {} }
      if (context.state !== 'closed') await context.close().catch(() => {});
      if (this.micStream === stream) this.micStream = null;
      if (this.captureCtx === context) this.captureCtx = null;
      return;
    }
    this.sourceNode = context.createMediaStreamSource(stream);
    const inRate = context.sampleRate;

                                                                        
    const supportsWorklet =
      typeof AudioWorkletNode !== 'undefined' && !!this.captureCtx.audioWorklet;
    if (supportsWorklet) {
      try {
        const blob = new Blob([CAPTURE_WORKLET_SOURCE], { type: 'application/javascript' });
        this.workletUrl = URL.createObjectURL(blob);
        await this.captureCtx.audioWorklet.addModule(this.workletUrl);
        this.workletNode = new AudioWorkletNode(this.captureCtx, 'apex-capture', {
          numberOfInputs: 1,
          numberOfOutputs: 0,
          channelCount: 1,
        });
        this.workletNode.port.onmessage = (e: MessageEvent) => {
          this.onCaptureFrame(e.data as Float32Array, inRate);
        };
        this.sourceNode.connect(this.workletNode);
        return;
      } catch {
                                           
        this.workletNode = null;
      }
    }

                                                                                
                                                                                
                                                              
    const proc = this.captureCtx.createScriptProcessor(2048, 1, 1);
    this.scriptNode = proc;
    const sink = this.captureCtx.createGain();
    sink.gain.value = 0;
    proc.onaudioprocess = (e: AudioProcessingEvent) => {
      const ch = e.inputBuffer.getChannelData(0);
                                                       
      this.onCaptureFrame(new Float32Array(ch), inRate);
    };
    this.sourceNode.connect(proc);
    proc.connect(sink);
    sink.connect(this.captureCtx.destination);
  }

                                                                              
                                                      
  private async closeMic(): Promise<void> {
    if (this.workletNode) { try { this.workletNode.port.onmessage = null; this.workletNode.disconnect(); } catch {} this.workletNode = null; }
    if (this.scriptNode) { try { this.scriptNode.onaudioprocess = null; this.scriptNode.disconnect(); } catch {} this.scriptNode = null; }
    if (this.sourceNode) { try { this.sourceNode.disconnect(); } catch {} this.sourceNode = null; }
    if (this.micStream) { for (const t of this.micStream.getTracks()) { try { t.stop(); } catch {} } this.micStream = null; }
    if (this.captureCtx) { const ctx = this.captureCtx; this.captureCtx = null; if (ctx.state !== 'closed') { try { await ctx.close(); } catch {} } }
    if (this.workletUrl) { try { URL.revokeObjectURL(this.workletUrl); } catch {} this.workletUrl = null; }
  }

                                                                                 
  setOutputDevice(deviceId?: string): void {
    this.outputDeviceId = deviceId || undefined;
    this.playback.setSink(this.outputDeviceId);
  }

                                                                              
                                                                               
                                                                              
                                                                                   
  async setInputDevice(deviceId?: string): Promise<boolean> {
    if (!this.started || this.stopped) {
      this.inputDeviceId = deviceId || undefined;
      return false;
    }
    const prev = this.inputDeviceId;
    const want = deviceId || undefined;
    this.inputDeviceId = want;
    try { await this.closeMic(); } catch {}
    try {
      await this.openMic();
      return true;
    } catch {
      if (this.stopped) return false;
                                                                              
                                                                        
      for (const fallback of [prev, undefined] as (string | undefined)[]) {
        if (fallback === want) continue;                                   
        this.inputDeviceId = fallback;
        try { await this.closeMic(); } catch {}
        try {
          await this.openMic();
          this.cb.onInfo?.('Could not switch to that microphone; kept the previous one.');
          return false;
        } catch {
          if (this.stopped) return false;
        }
      }
                                                                                
                                                                             
      this.cb.onError?.('Microphone is unavailable. Pick a different input device.');
      return false;
    }
  }

  private onCaptureFrame(frame: Float32Array, inRate: number) {
    if (this.stopped) return;
                                                                                
                                                                      
    this.micLevelValue = rmsLevel(frame, this.micLevelValue);
    if (this.muted) return;
    const resampled = resampleLinear(frame, inRate, TARGET_SAMPLE_RATE);
    const pcm = floatToPcm16(resampled);
    const b64 = arrayBufferToBase64(pcm.buffer as ArrayBuffer);
    try {
      window.api.grok.realtimeSendAudio(b64);
    } catch {
                                                    
    }
  }

                                                                             
  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.micLevelValue = 0;
  }

  isMuted(): boolean {
    return this.muted;
  }

                                     
  micLevel(): number {
    return this.muted ? 0 : this.micLevelValue;
  }

                                                
  outputLevel(): number {
    return this.playback.outputLevel();
  }

                                                                  
  commit(): void {
    try {
      window.api.grok.realtimeCommit();
    } catch {}
  }

                                                                                
  interrupt(): void {
    this.playback.flush();
    try {
      window.api.grok.realtimeInterrupt();
    } catch {}
  }

  private fail(message: string) {
    this.setPhase('error');
    this.cb.onError?.(message);
                                                                                   
    void this.stop();
  }

                                                                              
  async stop(notifyMain = true): Promise<void> {
    if (this.stopped) {
                                                                
      if (this.phase !== 'error') this.setPhase('closed');
      return;
    }
    this.stopped = true;
    this.lifecycleGeneration++;

                                                                              
    await this.closeMic();

    await this.playback.close();

                                      
    if (this.unsubscribe) {
      try {
        this.unsubscribe();
      } catch {}
      this.unsubscribe = null;
    }

                                                                                  
    if (notifyMain) {
      try {
        await window.api.grok.realtimeStop();
      } catch {}
    }

    if (this.phase !== 'error') this.setPhase('closed');
  }
}

// ---------------------------------------------------------------------------
//                     
// ---------------------------------------------------------------------------

                                               
function rmsLevel(frame: Float32Array, prev: number): number {
  let sum = 0;
  for (let i = 0; i < frame.length; i++) {
    const v = frame[i];
    sum += v * v;
  }
  const rms = Math.sqrt(sum / Math.max(1, frame.length));
  return prev * 0.6 + rms * 0.4;
}

function micErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone access was denied. Allow the mic to start a call.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No microphone was found. Connect a mic and try again.';
  }
  if (name === 'NotReadableError') {
    return 'The microphone is in use by another app. Close it and try again.';
  }
  return e instanceof Error ? e.message : 'Could not open the microphone.';
}
