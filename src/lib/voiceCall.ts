                                                                                 
                                                                                    
                                                                                   
                                                                                  
                                                                                 
                                                                                 
                                

import type { TtsEngine } from './voiceCatalog';
import { voicesForSession, resolveVoice } from './voiceCatalog';

export type VoiceCallState = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'error';

export interface VoiceCallCallbacks {
  onState?: (s: VoiceCallState) => void;
                                                                                      
  onUserText?: (text: string) => void;
  onError?: (msg: string) => void;
                                       
  onLevel?: (level: number) => void;
}

export interface VoiceCallOptions {
  inputDeviceId?: string;
  outputDeviceId?: string;
  voiceId?: string;                     
}

const SPEECH_RMS = 0.013;                                            
const SILENCE_HANGOVER_MS = 1100;                                             
const MIN_UTTERANCE_MS = 350;                         
const MIN_SENTENCE_CHARS = 2;                                                   
const MAX_SENTENCE_CHARS = 600;                                                

                                                                                 
                                                                                 
                                                                                  
                                                                               
                                                                                   
                                                              
const ABBREVIATIONS = /\b(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|e\.g|i\.e|a\.m|p\.m|u\.s|fig|no|approx)\.$/i;
function splitSentences(buf: string): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let start = 0;
  let i = 0;
  while (i < buf.length) {
    const ch = buf[i];
    let boundary = -1;
    if (ch === '\n') {
      boundary = i + 1;
    } else if (ch === '.' || ch === '!' || ch === '?') {
                                                                              
      let j = i + 1;
      while (j < buf.length && /["'\)\]”’]/.test(buf[j])) j++;
                                                                                 
                                                                                 
      if (j < buf.length && /\s/.test(buf[j])) {
        const candidate = buf.slice(start, j);
                                                            
        if (!ABBREVIATIONS.test(candidate.trimEnd())) {
          boundary = j;
        }
      }
    }
    if (boundary >= 0) {
      const seg = buf.slice(start, boundary).trim();
      if (seg.length >= MIN_SENTENCE_CHARS) sentences.push(seg);
      else if (seg && sentences.length) sentences[sentences.length - 1] += ' ' + seg;
      start = boundary;
      i = boundary;
      continue;
    }
                                                                          
    if (i - start >= MAX_SENTENCE_CHARS) {
      const seg = buf.slice(start, i + 1).trim();
      if (seg) sentences.push(seg);
      start = i + 1;
    }
    i++;
  }
  return { sentences, rest: buf.slice(start) };
}

export class VoiceCall {
  private cb: VoiceCallCallbacks;
  private opts: VoiceCallOptions;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private buf: Float32Array<ArrayBuffer> | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private raf = 0;
  private muted = false;
  private stopped = false;
  private state: VoiceCallState = 'idle';
  private hadSpeech = false;
  private speechStartedAt = 0;
  private lastVoiceAt = 0;
  private recording = false;
  private paused = false;                                                             
  private audioEl: HTMLAudioElement | null = null;
                                                                             
                                                                                   
                                                                                
                                                                                   
                                                                                 
  private speakBuffer = '';                                                     
  private speakQueue: string[] = [];
  private speaking = false;                                 
  private speakInputEnded = true;                                                 
  private speakSeq = 0;                                                          
  private startGeneration = 0;                                                                

  constructor(cb: VoiceCallCallbacks, opts: VoiceCallOptions = {}) { this.cb = cb; this.opts = opts; }

  getState() { return this.state; }
  private set(s: VoiceCallState) { if (this.state === s || this.stopped) return; this.state = s; this.cb.onState?.(s); }
  setMuted(m: boolean) { this.muted = m; }
  setOutputDevice(id?: string) { this.opts.outputDeviceId = id || undefined; }
  setInputDevice(id?: string) { this.opts.inputDeviceId = id || undefined; }                      
  setVoice(id?: string) { this.opts.voiceId = id || undefined; }                                       

  async start() {
    if (this.stream) return;
    const generation = ++this.startGeneration;
    this.stopped = false;
    let acquired: MediaStream;
    try {
      acquired = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true, noiseSuppression: true, autoGainControl: true,
          ...(this.opts.inputDeviceId ? { deviceId: { exact: this.opts.inputDeviceId } } : {}),
        },
        video: false,
      });
    } catch (e) {
      if (generation === this.startGeneration && !this.stopped) this.fail(micErr(e));
      return;
    }
                                                                                  
                                                                               
    if (this.stopped || generation !== this.startGeneration) {
      for (const track of acquired.getTracks()) { try { track.stop(); } catch {              } }
      return;
    }
    this.stream = acquired;
    const Ctor: typeof AudioContext =
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext || window.AudioContext;
    const context = new Ctor();
    this.ctx = context;
    if (context.state === 'suspended') await context.resume().catch(() => {});
    if (this.stopped || generation !== this.startGeneration) {
      for (const track of acquired.getTracks()) { try { track.stop(); } catch {              } }
      if (context.state !== 'closed') await context.close().catch(() => {});
      if (this.stream === acquired) this.stream = null;
      if (this.ctx === context) this.ctx = null;
      return;
    }
    this.source = context.createMediaStreamSource(acquired);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.buf = new Float32Array(this.analyser.fftSize);
    this.source.connect(this.analyser);
    try {
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : (MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '');
      this.recorder = mime ? new MediaRecorder(this.stream, { mimeType: mime }) : new MediaRecorder(this.stream);
    } catch { this.recorder = new MediaRecorder(this.stream); }
    this.recorder.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.recorder.onstop = () => { void this.onSegmentEnd(); };
    this.set('listening');
    this.loop();
  }

  private loop = () => {
    if (this.stopped || !this.analyser || !this.buf) return;
    this.raf = requestAnimationFrame(this.loop);
    if (this.paused) return;
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
    const rms = Math.sqrt(sum / this.buf.length);
    this.cb.onLevel?.(Math.min(1, rms * 6));
    const now = performance.now();
    if (!this.muted && rms > SPEECH_RMS) {
      this.lastVoiceAt = now;
      if (!this.recording) this.startSegment(now);
      this.hadSpeech = true;
    } else if (this.recording && this.hadSpeech && now - this.lastVoiceAt > SILENCE_HANGOVER_MS) {
      if (now - this.speechStartedAt >= MIN_UTTERANCE_MS) this.endSegment();
      else this.discardSegment();
    }
  };

  private startSegment(now: number) {
    if (!this.recorder || this.recording) return;
    this.chunks = [];
    this.speechStartedAt = now;
    try { this.recorder.start(); this.recording = true; } catch {              }
  }
  private endSegment() {
    if (!this.recorder || !this.recording) return;
    this.recording = false; this.hadSpeech = false;
    this.paused = true;                                                      
    this.set('transcribing');
    try { this.recorder.stop(); } catch { this.resume(); }
  }
  private discardSegment() {
    if (!this.recorder || !this.recording) return;
    this.recording = false; this.hadSpeech = false; this.chunks = [];
    try { this.recorder.stop(); } catch {              }
  }

  private async onSegmentEnd() {
    if (this.stopped) return;
    if (this.state !== 'transcribing') { this.resume(); return; }                    
    const blob = new Blob(this.chunks, { type: this.recorder?.mimeType || 'audio/webm' });
    this.chunks = [];
    if (!blob.size) { this.resume(); return; }
    try {
      const b64 = await blobToB64(blob);
      const r = await window.api.voice.transcribe(b64, 'webm');
      if (this.stopped) return;
      const text = (r.ok && r.text) ? r.text.trim() : '';
      if (text) { this.set('thinking'); this.cb.onUserText?.(text); }
      else this.resume();
    } catch (e) {
      this.cb.onError?.(e instanceof Error ? e.message : String(e));
      this.resume();
    }
  }

                                                                                
                                                                                
                                                                                   
                                                                 
  async speak(text: string) {
    if (this.stopped) return;
    const clean = (text || '').trim();
    if (!clean) {
                                                                                  
                                                                          
      if (!this.speaking && this.speakQueue.length === 0 && !this.speakBuffer) this.resume();
      return;
    }
    this.enqueueSpeak(clean);
    this.finishSpeak();
  }

                                                                                   
                                                                                
                                                                            
                                                                      
  enqueueSpeak(text: string) {
    if (this.stopped || !text) return;
                                                                                    
    if (this.speakInputEnded && !this.speaking && this.speakQueue.length === 0 && !this.speakBuffer) {
      this.speakSeq++;
    }
    this.speakInputEnded = false;
    this.speakBuffer += text;
    const { sentences, rest } = splitSentences(this.speakBuffer);
    this.speakBuffer = rest;
    if (sentences.length) {
      for (const s of sentences) { if (s.trim()) this.speakQueue.push(s.trim()); }
      this.startPlayerLoop();
    }
  }

                                                                                   
                                                                           
  finishSpeak() {
    if (this.stopped) return;
    const tail = this.speakBuffer.trim();
    this.speakBuffer = '';
    if (tail) this.speakQueue.push(tail);
    this.speakInputEnded = true;
    if (this.speakQueue.length) this.startPlayerLoop();
    else if (!this.speaking) this.resume();                                       
  }

                                                              
  flushSpeak() { this.finishSpeak(); }

                                                                              
                                                                              
                                                                              
                                                                        
  cancelSpeak() {
    if (this.stopped) return;
    this.speakSeq++;                                                          
    this.speaking = false;
    this.speakQueue = [];
    this.speakBuffer = '';
    this.speakInputEnded = false;                                             
    try { if (this.audioEl) { this.audioEl.pause(); this.audioEl.src = ''; } } catch {              }
    this.audioEl = null;
    this.set('thinking');                                                               
  }

  private startPlayerLoop() {
    if (this.speaking || this.stopped) return;
    this.speaking = true;
    this.set('speaking');
    void this.drainSpeakQueue();
  }

                                                                                    
                                                                                     
                                                                                 
                                                                         
  private async drainSpeakQueue() {
    const seq = this.speakSeq;
    try {
      while (!this.stopped && seq === this.speakSeq) {
        const next = this.speakQueue.shift();
        if (next === undefined) {
          if (this.speakInputEnded) break;                                 
                                                                                  
          await delay(40);
          continue;
        }
        await this.speakSentence(next);
      }
    } finally {
      if (seq === this.speakSeq) {
        this.speaking = false;
                                                                                    
        if (this.speakQueue.length && !this.stopped) this.startPlayerLoop();
        else this.resume();
      }
    }
  }

  private async speakSentence(sentence: string) {
    const clean = ttsCleanSentence(sentence);
    if (!clean) return;
    try {
      const res = await window.api.mcp.call('grok-mcp', 'synthesize_speech', {
        text: clean.slice(0, MAX_SENTENCE_CHARS),
        voice_id: this.opts.voiceId || 'eve',
        speed: 1.05,                                             
        save_artifacts: true,
      });
      if (this.stopped) return;
      const src = await resolveTtsAudio(res);
      if (this.stopped) return;
      if (src) await this.play(src);
    } catch (e) {
      this.cb.onError?.(e instanceof Error ? e.message : String(e));
    }
  }

  private play(src: string): Promise<void> {
    return new Promise((resolve) => {
      try {
        const el = new Audio();
        this.audioEl = el;
        el.src = src;
        const withSink = el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
        if (this.opts.outputDeviceId && typeof withSink.setSinkId === 'function') {
          withSink.setSinkId(this.opts.outputDeviceId).catch(() => {});
        }
        el.onended = () => resolve();
        el.onerror = () => resolve();
        el.play().catch(() => resolve());
      } catch { resolve(); }
    });
  }

  private resume() {
    this.audioEl = null;
                                                                                   
    this.speaking = false;
    this.speakQueue = [];
    this.speakBuffer = '';
    this.speakInputEnded = true;
    if (this.stopped) return;
    this.paused = false; this.hadSpeech = false; this.recording = false;
    this.set('listening');
  }

  private fail(msg: string) { this.set('error'); this.cb.onError?.(msg); }

  async stop() {
    this.stopped = true;
    this.startGeneration++;                                                            
    this.speakSeq++;                                                    
    this.speaking = false;
    this.speakQueue = [];
    this.speakBuffer = '';
    this.speakInputEnded = true;
    cancelAnimationFrame(this.raf);
    try { if (this.audioEl) { this.audioEl.pause(); this.audioEl.src = ''; } } catch {              }
    this.audioEl = null;
    try { if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop(); } catch {              }
    this.recorder = null;
    try { if (this.source) this.source.disconnect(); } catch {              }
    this.source = null; this.analyser = null; this.buf = null;
    if (this.stream) { for (const t of this.stream.getTracks()) { try { t.stop(); } catch {              } } this.stream = null; }
    if (this.ctx && this.ctx.state !== 'closed') { try { await this.ctx.close(); } catch {              } }
    this.ctx = null;
    this.state = 'idle';
    this.cb.onState?.('idle');
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

                                                                                
                                                                            
                                                                                
                                             
function ttsCleanSentence(sentence: string): string {
  return (sentence || '')
    .replace(/```/g, ' ')                                               
    .replace(/`([^`]+)`/g, '$1')                                
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')                            
    .replace(/https?:\/\/\S+/gi, ' link ')                     
    .replace(/[>#*_~|]/g, ' ')                                      
    .replace(/\s+/g, ' ')
    .trim();
}

function micErr(e: unknown): string {
  const name = (e as { name?: string })?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Microphone access was denied. Allow the mic to start a call.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone found (or the chosen device is unavailable).';
  return 'Could not start the microphone.';
}

function blobToB64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onloadend = () => { const s = String(r.result || ''); const i = s.indexOf(','); resolve(i >= 0 ? s.slice(i + 1) : s); };
    r.onerror = () => reject(new Error('audio read failed'));
    r.readAsDataURL(blob);
  });
}

async function resolveTtsAudio(res: unknown): Promise<string | null> {
  try {
    const { parseGrokMedia } = await import('./grokMedia');
    const items = parseGrokMedia(res as never).filter((m) => m.kind === 'audio');
    const it = items[0];
    if (!it) return null;
    if (it.path) { try { const d = await window.api.attachment.dataUrl(it.path); if (d) return d; } catch {                    } }
    return it.url || null;
  } catch { return null; }
}

// ---------------------------------------------------------------------------
                                                                            
                                                                                
                                                                               
                                                                               
                                                                                 
                                                                                 
//                                                                
// ---------------------------------------------------------------------------

let passiveAudioEl: HTMLAudioElement | null = null;
let passiveSeq = 0;

                                                                                 
async function grokTtsReady(): Promise<boolean> {
  try {
    const list = await window.api.mcp.status();
    return !!(list || []).some((s) => s.name === 'grok-mcp' && s.ready);
  } catch { return false; }
}

                                                                                  
export function stopPassiveSpeech() {
  passiveSeq++;
  try { window.speechSynthesis?.cancel(); } catch {              }
  try { if (passiveAudioEl) { passiveAudioEl.pause(); passiveAudioEl.src = ''; } } catch {              }
  passiveAudioEl = null;
}

                                                                               
                                                                
function speakSystemText(text: string, voiceId?: string, lang?: string) {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    if (lang) u.lang = lang;
    if (voiceId) {
      try {
        const match = (synth.getVoices() || []).find((v) => v.name === voiceId);
        if (match) u.voice = match;
      } catch {              }
    }
    synth.speak(u);
  } catch {                    }
}

                                                                                
                                                                                     
async function speakGrokText(text: string, voiceId?: string, outputDeviceId?: string): Promise<boolean> {
  const seq = ++passiveSeq;
  try {
    const res = await window.api.mcp.call('grok-mcp', 'synthesize_speech', {
      text: text.slice(0, 15000),
      voice_id: voiceId || 'eve',
      speed: 1.05,
      save_artifacts: true,
    });
    if (seq !== passiveSeq) return true;                                          
    const src = await resolveTtsAudio(res);
    if (seq !== passiveSeq) return true;
    if (!src) return false;
    await new Promise<void>((resolve) => {
      try {
        const el = new Audio();
        passiveAudioEl = el;
        el.src = src;
        const withSink = el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
        if (outputDeviceId && typeof withSink.setSinkId === 'function') withSink.setSinkId(outputDeviceId).catch(() => {});
        el.onended = () => resolve();
        el.onerror = () => resolve();
        el.play().catch(() => resolve());
      } catch { resolve(); }
    });
    return true;
  } catch { return false; }
}

                                                                               
                                                                     
                                                                                 
                                                                                   
                                                                                      
                                               
                                                                                
export async function speakForSession(opts: {
  text: string;
  model?: string;
  voiceId?: string;
  lang?: string;
  outputDeviceId?: string;
  engine?: TtsEngine;
}): Promise<TtsEngine> {
  const text = ttsCleanSentence(opts.text || '');
  if (!text) return 'system';
                                                                              
                                                                             
                                                                              
                                                                                   
                                                                    
  stopPassiveSpeech();
  const grokReady = await grokTtsReady();
  let engine: TtsEngine = opts.engine || 'system';
  if (!opts.engine) {
    const groups = voicesForSession(opts.model, grokReady);
    engine = resolveVoice(opts.voiceId, groups).engine;
  }
  if (engine === 'grok' && grokReady) {
    const ok = await speakGrokText(text, opts.voiceId, opts.outputDeviceId);
    if (ok) return 'grok';
    speakSystemText(text, undefined, opts.lang);                                          
    return 'system';
  }
                                                                                 
  speakSystemText(text, engine === 'system' ? opts.voiceId : undefined, opts.lang);
  return 'system';
}
