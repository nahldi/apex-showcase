                                                                                
                                                                             
                                                                            
                                                                             
  
                                                                               
                                                                               
                                                                              
                                                                        
                                                                              
                                                                           
                                                                             
                                                          
import { useEffect, useState } from 'react';
import { Palette, Check, AlertTriangle } from 'lucide-react';
import { Modal, Button, Switch } from './ui';
import { useSessions, applyAccentClass, type AccentId } from '../stores/sessions';
import { AETHER_POOL_CARD } from '../themes/aetherPool';

interface Props {
  open: boolean;
  onClose: () => void;
}

                                                                                                                                                                                                    

                                                                           
                                                                                
                                                                        
                                                                              
export type ExtendedAccentId = 'ember' | 'amber' | 'rose' | 'teal';
export type AccentChoice = AccentId | ExtendedAccentId;

const EXTENDED_ACCENTS: Record<ExtendedAccentId, { base: string; bright: string; mid: string }> = {
  ember: { base: '#cf6b45', bright: '#e58a63', mid: '#f0a888' },
  amber: { base: '#c7912f', bright: '#e0ad55', mid: '#eec888' },
  rose: { base: '#c46a86', bright: '#d98aa3', mid: '#e6b0c1' },
  teal: { base: '#4c9d99', bright: '#6cbcb8', mid: '#9ad6d3' },
};

                                                                              
                                                                        
const ACCENT_VAR_KEYS = [
  '--cd-ac', '--cd-ac-rgb', '--cd-acb', '--cd-acb-rgb',
  '--cd-acgrad', '--cd-acburst', '--cd-acsoft', '--cd-acring', '--cd-acfocus',
  '--cd-acsh', '--cd-acshh', '--cd-acbub', '--cd-glow', '--cd-paneglow',
];

                                                                            
function hexToTriplet(hex: string): string | null {
  let h = (hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  const n = parseInt(h, 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

                                                                              
                                                           
function buildAccentVars(base: string, bright: string, mid: string): Record<string, string> {
  const t = hexToTriplet(base) || '204 120 92';
  const c = t.split(' ').join(', ');                        
  return {
    '--cd-ac': base,
    '--cd-ac-rgb': t,
    '--cd-acb': bright,
    '--cd-acb-rgb': hexToTriplet(bright) || t,
    '--cd-acgrad': `linear-gradient(150deg, ${bright}, ${base})`,
    '--cd-acburst': `conic-gradient(from 30deg, ${bright}, ${base} 30%, ${mid} 55%, ${base} 80%, ${bright})`,
    '--cd-acsoft': `rgba(${c}, 0.14)`,
    '--cd-acring': `rgba(${c}, 0.28)`,
    '--cd-acfocus': `rgba(${c}, 0.4)`,
    '--cd-acsh': `0 4px 14px rgba(${c}, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.22)`,
    '--cd-acshh': `0 8px 20px rgba(${c}, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.22)`,
    '--cd-acbub': `0 4px 16px rgba(${c}, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.18)`,
    '--cd-glow': `radial-gradient(120% 80% at 50% -14%, rgba(${c}, 0.08) 0%, transparent 52%), radial-gradient(90% 60% at 90% 110%, rgba(${c}, 0.04) 0%, transparent 50%)`,
    '--cd-paneglow': `radial-gradient(110% 60% at 14% -10%, rgba(${c}, 0.05) 0%, transparent 46%)`,
  };
}

export function isExtendedAccent(id: string): id is ExtendedAccentId {
  return Object.prototype.hasOwnProperty.call(EXTENDED_ACCENTS, id);
}

                                                                      
                                                
export function applyExtendedAccent(id: ExtendedAccentId) {
  if (typeof document === 'undefined') return;
  const spec = EXTENDED_ACCENTS[id];
  const root = document.documentElement;
  const vars = buildAccentVars(spec.base, spec.bright, spec.mid);
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
}

                                                                                
export function clearExtendedAccent() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  for (const k of ACCENT_VAR_KEYS) root.style.removeProperty(k);
}

                                                                                                                                                                              

                                                                   
                                                                            
                                                                            
                                    
export type ProviderColorKey = 'claude' | 'openai' | 'xai' | 'moonshot' | 'bedrock' | 'vertex';
export const PROVIDER_COLOR_DEFS: { key: ProviderColorKey; label: string; def: string }[] = [
  { key: 'claude', label: 'Claude', def: '#cc785c' },
  { key: 'openai', label: 'OpenAI / Codex', def: '#00a9bd' },
  { key: 'xai', label: 'Grok / xAI', def: '#aaacb2' },
  { key: 'moonshot', label: 'Kimi / Moonshot', def: '#cc785c' },
  { key: 'bedrock', label: 'Bedrock', def: '#ff9900' },
  { key: 'vertex', label: 'Vertex', def: '#4285f4' },
];

                                                                                 
export function hexToRgbTriple(hex: string): string {
  let h = (hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return '';
  const n = parseInt(h, 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

                                                                              
                                                                            
                                                                             
export function applyProviderColors(map: Record<string, string | undefined>) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  for (const { key } of PROVIDER_COLOR_DEFS) {
    const triple = hexToRgbTriple(map[key] || '');
    if (triple) root.style.setProperty(`--provider-${key}-rgb`, triple);
    else root.style.removeProperty(`--provider-${key}-rgb`);
  }
}

                                                                              
                                                                              
                                                                                
                                                                             
              
export async function selectAccent(
  id: AccentChoice,
  setAccentId: (a: AccentId) => Promise<void> | void,
) {
  if (isExtendedAccent(id)) {
    applyExtendedAccent(id);
    await window.api.settings.set({ accentCustom: id });
  } else {
    clearExtendedAccent();
    await window.api.settings.set({ accentCustom: '' });
    await setAccentId(id);
  }
}

                                                              
export interface AccentChoiceDef {
  id: AccentChoice;
  label: string;
  color: string;
}
export const ACCENT_CHOICES: AccentChoiceDef[] = [
  { id: 'clay', label: 'Clay', color: '#cc785c' },
  { id: 'ocean', label: 'Ocean', color: '#5a8fc2' },
  { id: 'sage', label: 'Sage', color: '#6f9e73' },
  { id: 'iris', label: 'Iris', color: '#8f7bbf' },
  { id: 'ember', label: 'Ember', color: EXTENDED_ACCENTS.ember.base },
  { id: 'amber', label: 'Amber', color: EXTENDED_ACCENTS.amber.base },
  { id: 'rose', label: 'Rose', color: EXTENDED_ACCENTS.rose.base },
  { id: 'teal', label: 'Teal', color: EXTENDED_ACCENTS.teal.base },
];

                                                                                                                                                                                                          

type ThemeCardId = 'graphite' | 'warm' | 'carbon' | 'liquid' | 'paper';
interface ThemeCardDef {
  id: ThemeCardId;
  label: string;
  hint: string;
  swatch: [string, string, string];
}
const THEME_CARDS: ThemeCardDef[] = [
  { id: 'graphite', label: 'Graphite', hint: 'Neutral dark', swatch: ['#0f0f0f', '#1c1c1c', '#333333'] },
  { id: 'warm', label: 'Warm', hint: 'Clay-tinted dark', swatch: ['#151109', '#231a10', '#3a2c1a'] },
  { id: 'carbon', label: 'Carbon', hint: 'Deep neutral', swatch: ['#070707', '#121212', '#262626'] },
  { id: 'paper', label: 'Paper', hint: 'Light', swatch: ['#fafaf7', '#ebe8e0', '#bcb19a'] },
                                                                                 
                                                                              
                                               
  AETHER_POOL_CARD,
];

                                                                                                                                                                                                                      

export function ThemeModal({ open, onClose }: Props) {
  const { theme, setTheme, themeVariant, setThemeVariant, accentId, setAccentId, highContrast, setHighContrast } =
    useSessions();
                                                                                 
                                                        
  const [customAccent, setCustomAccent] = useState<ExtendedAccentId | ''>('');
                                                                              
                                                                           
  const [providerColors, setProviderColors] = useState<Record<string, string>>({});
  const [colorErr, setColorErr] = useState<string | null>(null);                        

  useEffect(() => {
    if (!open) return;
    window.api.settings.get().then((s) => {
      const c = s.accentCustom;
      setCustomAccent(typeof c === 'string' && isExtendedAccent(c) ? c : '');
      const pc = (s.providerColors && typeof s.providerColors === 'object' ? s.providerColors : {}) as Record<string, string>;
      setProviderColors(pc);
      applyProviderColors(pc);
    }).catch(() => {});
  }, [open]);

  async function pickProviderColor(key: ProviderColorKey, hex: string) {
                                                                                
                                                                              
                                                                             
    const prev = providerColors;
    const next = { ...providerColors, [key]: hex };
    setProviderColors(next);
    applyProviderColors(next);
    try {
      await window.api.settings.set({ providerColors: next });
      setColorErr(null);
    } catch (e) {
      setProviderColors(prev);
      applyProviderColors(prev);
      setColorErr(`Couldn't save session color: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function resetProviderColor(key: ProviderColorKey) {
                                                                  
    const prev = providerColors;
    const next = { ...providerColors };
    delete next[key];
    setProviderColors(next);
    applyProviderColors(next);
    try {
      await window.api.settings.set({ providerColors: next });
      setColorErr(null);
    } catch (e) {
      setProviderColors(prev);
      applyProviderColors(prev);
      setColorErr(`Couldn't reset session color: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const selectedThemeCard: ThemeCardId = theme === 'light' ? 'paper' : themeVariant;
  const selectedAccent: AccentChoice = customAccent || accentId;

  function pickThemeCard(id: ThemeCardId) {
    if (id === 'paper') {
      void setTheme('light');
      return;
    }
    if (theme === 'light') void setTheme('dark');
    void setThemeVariant(id);
  }

  async function pickAccent(id: AccentChoice) {
                                                                           
                                                            
    try {
      await selectAccent(id, setAccentId);
      setCustomAccent(isExtendedAccent(id) ? id : '');
      setColorErr(null);
    } catch (e) {
      setColorErr(`Accent applied but not saved: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function resetDefault() {
                                                                                
                                                                               
                                                                               
                                                                               
    try {
      if (highContrast) await setHighContrast(false);
      if (theme === 'light') await setTheme('dark');
      await setThemeVariant('warm');
      await pickAccent('clay');
      setProviderColors({});
      applyProviderColors({});
      await window.api.settings.set({ providerColors: {} });
    } catch (e) {
      setColorErr(`Reset applied but not fully saved: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Appearance"
      icon={<Palette size={15} className="text-accent" />}
      size="lg"
      footer={
        <div className="flex items-center justify-between w-full gap-3">
          <Button variant="ghost" size="sm" onClick={() => void resetDefault()} title="Graphite + clay · high contrast off">
            Reset to default
          </Button>
          <Button variant="primary" size="sm" onClick={onClose} leftIcon={<Check size={12} />}>
            Done
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-sm text-text-secondary leading-relaxed">
          Pick a base theme and accent. Changes apply and save instantly.
        </p>

        {                     }
        <section className="flex flex-col gap-2">
          <MicroLabel>Theme</MicroLabel>
          <div className="grid grid-cols-4 gap-2">
            {THEME_CARDS.map((c) => {
              const on = selectedThemeCard === c.id;
              return (
                <button
                  key={c.id}
                  onClick={() => pickThemeCard(c.id)}
                  aria-pressed={on}
                  className={`rounded-xl border p-2.5 flex flex-col gap-2 text-left transition-all ${
                    on ? 'border-accent/60 bg-accent/10' : 'border-border-subtle bg-bg-panel hover:border-border'
                  }`}
                >
                  <span className="flex items-center gap-1" aria-hidden="true">
                    {c.swatch.map((s, i) => (
                      <span
                        key={i}
                        className="h-4 w-4 rounded-full border border-border-subtle shrink-0"
                        style={{ backgroundColor: s }}
                      />
                    ))}
                  </span>
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-text-primary">
                    {c.label}
                    {on && <Check size={11} className="text-accent" />}
                  </span>
                  <span className="text-[10px] text-text-muted -mt-1">{c.hint}</span>
                </button>
              );
            })}
          </div>
        </section>

        {                      }
        <section className="flex flex-col gap-2">
          <MicroLabel>Accent</MicroLabel>
          <div className={`flex flex-wrap items-center gap-2 transition-opacity ${highContrast ? 'opacity-50' : ''}`}>
            {ACCENT_CHOICES.map((a) => {
              const on = selectedAccent === a.id;
              return (
                <button
                  key={a.id}
                  onClick={() => void pickAccent(a.id)}
                  aria-pressed={on}
                  title={a.label}
                  className={`relative h-9 w-9 rounded-full border transition-all ${
                    on ? 'border-text-primary scale-110' : 'border-border-subtle hover:border-border'
                  }`}
                  style={{ backgroundColor: a.color }}
                >
                  {on && (
                    <Check
                      size={14}
                      className="absolute inset-0 m-auto text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]"
                    />
                  )}
                </button>
              );
            })}
          </div>
          {highContrast ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2">
              <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber-400" />
              <p className="text-[11px] leading-relaxed text-text-secondary">
                High contrast is ON, so the app is using its own accessible accent — your pick is saved but
                won't show until you switch it off below.
              </p>
            </div>
          ) : (
            <p className="text-[11px] text-text-muted leading-relaxed">
              High-contrast mode keeps its own accessible accent regardless of this pick.
            </p>
          )}
        </section>

        {                                                                             }
        <section className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-panel px-3 py-2.5">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-medium text-text-primary">High contrast</span>
            <span className="text-[10px] leading-relaxed text-text-muted">
              Maximum readability — forces an accessible accent over your accent pick.
            </span>
          </div>
          <Switch checked={highContrast} onCheckedChange={(v) => void setHighContrast(v)} />
        </section>

        {                                             }
        <section className="flex flex-col gap-2">
          <MicroLabel>Session colors</MicroLabel>
          <p className="text-[11px] text-text-muted leading-relaxed -mt-0.5">
            Session tabs are tinted by their AI provider. Customize each color here.
          </p>
          {                                                                  }
          {colorErr && (
            <p className="text-[11px] text-danger leading-relaxed">{colorErr}</p>
          )}
          <div className="flex flex-col gap-1.5 pt-0.5">
            {PROVIDER_COLOR_DEFS.map(({ key, label, def }) => {
              const current = providerColors[key] || def;
              const overridden = !!providerColors[key] && providerColors[key].toLowerCase() !== def.toLowerCase();
              const inputId = `provider-color-${key}`;
              return (
                <div key={key} className="flex items-center gap-2.5">
                  <label
                    htmlFor={inputId}
                    className="relative h-7 w-7 rounded-full border border-border-subtle shrink-0 cursor-pointer overflow-hidden"
                    style={{ backgroundColor: current }}
                    title={`Change ${label} color`}
                  >
                    <input
                      id={inputId}
                      type="color"
                      value={current}
                      onChange={(e) => void pickProviderColor(key, e.target.value)}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      aria-label={`${label} session color`}
                    />
                  </label>
                  <label htmlFor={inputId} className="text-xs text-text-primary cursor-pointer select-none">
                    {label}
                  </label>
                  <span className="text-[10px] text-text-muted font-mono">{current.toUpperCase()}</span>
                  {overridden && (
                    <button
                      onClick={() => void resetProviderColor(key)}
                      className="ml-auto text-[10px] text-text-tertiary hover:text-text-primary transition-colors"
                      title={`Reset ${label} to default`}
                    >
                      Reset
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {                            }
        <section className="flex flex-col gap-2">
          <MicroLabel>Preview</MicroLabel>
          <div className="rounded-xl border border-border-subtle bg-bg-base p-3 flex flex-col gap-2.5">
            <div className="flex justify-end">
              <span className="max-w-[70%] rounded-2xl rounded-br-sm bg-accent text-accent-foreground text-xs px-3 py-1.5">
                How does this accent look?
              </span>
            </div>
            <div className="flex justify-start">
              <span className="max-w-[75%] rounded-2xl rounded-bl-sm bg-bg-elevated border border-border-subtle text-text-primary text-xs px-3 py-1.5">
                Warm and cohesive — the whole app follows this hue.
              </span>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <span className="rounded-lg bg-accent text-accent-foreground text-[11px] font-medium px-2.5 py-1">
                Primary
              </span>
              <span className="rounded-lg border border-accent/60 text-accent text-[11px] font-medium px-2.5 py-1">
                Ghost
              </span>
              <span className="rounded-md bg-bg-input border border-accent text-text-secondary text-[11px] px-2.5 py-1">
                Focused field
              </span>
              <span className="ml-auto h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
            </div>
          </div>
        </section>
      </div>
    </Modal>
  );
}

                                                                     
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

                                                                                                                                                                                                                        

                                                                            
                                                                                
                                                                                 
  
                                                                               
                                                                              
                                                                            
                                            
export function applyStoredTheme() {
  window.api.settings.get().then((s) => {
    const accentId = (s.accentId as AccentId | undefined) || 'clay';
    applyAccentClass(
      accentId === 'ocean' || accentId === 'sage' || accentId === 'iris' ? accentId : 'clay',
    );
    const custom = s.accentCustom;
    if (typeof custom === 'string' && isExtendedAccent(custom)) applyExtendedAccent(custom);
    else clearExtendedAccent();
                                                                                
                                                                             
    const pc = (s.providerColors && typeof s.providerColors === 'object' ? s.providerColors : {}) as Record<string, string>;
    applyProviderColors(pc);
  }).catch(() => {});
}
