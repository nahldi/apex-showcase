                                                                             
                                                                            


import { nanoid } from 'nanoid';
import type { AIProvider, Effort, Message, Participant } from '../types';

                                                                        
                                                         
export const PRIMARY_ID = 'primary';

                                                                                  
export const PARTICIPANT_COLORS = [
  '#e0745c',
  '#5c9de0',
  '#6fbf7f',
  '#c78fd6',
  '#d6b45c',
  '#5cc9c9',
];

                                                                     
export function participantColor(index: number): string {
  const i = Number.isFinite(index) && index >= 0 ? Math.floor(index) : 0;
  return PARTICIPANT_COLORS[i % PARTICIPANT_COLORS.length];
}

                                                                           
export function participantHandle(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const BASE_NAMES: Record<string, string> = {
  claude: 'Claude',
  bedrock: 'Claude',
  vertex: 'Claude',
  openai: 'Sol',
  xai: 'Grok',
  moonshot: 'Kimi',
};

                                                                          
                                                          
export function defaultName(provider: AIProvider, taken: string[]): string {
  const base = BASE_NAMES[provider] || 'Agent';
  const lower = new Set((taken || []).map((n) => String(n || '').toLowerCase()));
  if (!lower.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const cand = `${base}-${n}`;
    if (!lower.has(cand.toLowerCase())) return cand;
  }
}

                                                                       
export function defaultParticipantName(provider: AIProvider, existing: Participant[]): string {
  return defaultName(provider, (existing || []).map((p) => p.name));
}

                                                                              
                                                                                 
                                                                                    
                                                                   
export const AGENT_NAMES = [
  'Nova', 'Echo', 'Sable', 'Vega', 'Juno', 'Onyx', 'Kilo', 'Wren',
  'Cade', 'Lyra', 'Zephyr', 'Atlas', 'Iris', 'Orion', 'Sage', 'Cleo',
  'Dax', 'Ember', 'Flux', 'Halo', 'Indigo', 'Jet', 'Koda', 'Lux',
  'Mira', 'Odin', 'Pax', 'Quill', 'Rune', 'Soren', 'Umbra', 'Vox',
  'Wisp', 'Yara', 'Zeta', 'Ash', 'Bex', 'Cyra', 'Dune', 'Elm',
  'Fox', 'Gale', 'Hex', 'Ivo', 'Jax', 'Kai', 'Lark', 'Moss',
  'Neo', 'Pike', 'Reef', 'Slate', 'Tarn', 'Vale', 'Wolf', 'Xara',
  'Yuki', 'Zane', 'Bryn', 'Cove', 'Dell', 'Fern', 'Gwen', 'Hollis',
];

                                                                                
                                                                             
function hashString(s: string): number {
  let h = 2166136261;
  const str = String(s || '');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

                                                                           
                                                                                
                                                                               
                                                                         
export function generateAgentName(taken: string[] = [], seed?: string): string {
  const lower = new Set((taken || []).map((n) => String(n || '').toLowerCase()));
  const free = AGENT_NAMES.filter((n) => !lower.has(n.toLowerCase()));
  const pool = free.length ? free : AGENT_NAMES;
  const idx = seed != null
    ? hashString(seed) % pool.length
    : Math.floor(Math.random() * pool.length);
  const base = pool[idx];
  if (!lower.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const cand = `${base}-${n}`;
    if (!lower.has(cand.toLowerCase())) return cand;
  }
}

                                                                              
                                                                                     
export function primaryDisplayName(session: { primaryName?: string } | null | undefined): string {
  return String(session?.primaryName || '').trim();
}

                                                                                 
                                                                          
const MENTION_RE = /(^|[^A-Za-z0-9._%+-])@([a-z0-9][a-z0-9-]*)/gi;

                                                                               
                                                                                 
                                                                              
                                                                            
export function parseMentions(text: string, roster: Participant[]): Participant[] {
  const src = String(text || '');
  const active = (roster || []).filter((p) => p && p.active);
  if (!active.length || !src.includes('@')) return [];
  const out: Participant[] = [];
  const seen = new Set<string>();
  const push = (p: Participant) => {
    if (!seen.has(p.id)) {
      seen.add(p.id);
      out.push(p);
    }
  };
  MENTION_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = MENTION_RE.exec(src))) {
    const token = m[2].toLowerCase();
    if (token === 'everyone') {
      for (const p of active) push(p);
      continue;
    }
    const compactTok = token.replace(/-/g, '');
    for (const p of active) {
      const handle = p.handle || participantHandle(p.name);
      const compactName = String(p.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (token === handle || compactTok === handle.replace(/-/g, '') || compactTok === compactName) {
        push(p);
        break;
      }
    }
  }
  return out;
}

                                                                         
                                                                             
                                                                               
                                                                                
                                                           
export function resolveTurnTargets(
  text: string,
  participants: Participant[],
  chatMode: 'all' | 'mention' | undefined,
  authorId?: string,
): string[] {
  const active = (participants || []).filter((p) => p && p.active);
  const mode = chatMode ?? 'mention';
  if (mode === 'all') {
    return [PRIMARY_ID, ...active.map((p) => p.id)].filter((id) => id !== authorId);
  }
  const mentioned = parseMentions(text, active)
    .map((p) => p.id)
    .filter((id) => id !== authorId);
  if (mentioned.length) return mentioned;
  return authorId === PRIMARY_ID ? [] : [PRIMARY_ID];
}

                                                                            
                                                                              
                                      
export interface MentionTarget {
  id: string;
  name: string;
  handle: string;
  color?: string;
}

                                                                             
                                                                           
                                                                               
                                                                               
                                                                             
                                                                    
                                                             
export function messageTargets(
  text: string,
  roster: Participant[],
  primaryName?: string,
  authorId?: string,
): MentionTarget[] {
  const src = String(text || '');
  if (!src.includes('@')) return [];
  const active = (roster || []).filter((p) => p && p.active);
  const pName = String(primaryName || '').trim();
  const pHandle = pName ? participantHandle(pName) : '';
  const out: MentionTarget[] = [];
  const push = (t: MentionTarget) => {
    if (t.id !== authorId && !out.some((x) => x.id === t.id)) out.push(t);
  };
  const pushParticipant = (p: Participant) =>
    push({ id: p.id, name: p.name, handle: p.handle || participantHandle(p.name), color: p.color });
  MENTION_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = MENTION_RE.exec(src))) {
    const token = m[2].toLowerCase();
    const compactTok = token.replace(/-/g, '');
    if (token === 'everyone') {
      if (pHandle) push({ id: PRIMARY_ID, name: pName, handle: pHandle });
      for (const p of active) pushParticipant(p);
      continue;
    }
    if (pHandle && (token === pHandle || compactTok === pHandle.replace(/-/g, ''))) {
      push({ id: PRIMARY_ID, name: pName, handle: pHandle });
      continue;
    }
    for (const p of active) {
      const handle = p.handle || participantHandle(p.name);
      const compactName = String(p.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (token === handle || compactTok === handle.replace(/-/g, '') || compactTok === compactName) {
        pushParticipant(p);
        break;
      }
    }
  }
  return out;
}

                                                                             
                                                             
export function makeParticipant(input: {
  provider: AIProvider;
  model: string;
  name?: string;
  effort?: Effort;
  persona?: string;
  color?: string;
  active?: boolean;
  existing?: Participant[];
}): Participant {
  const existing = input.existing ?? [];
                                                                                 
                                                                                 
                                 
  const name = (input.name || '').trim()
    || generateAgentName(existing.map((p) => p.name));
  return {
    id: nanoid(),
    name,
    handle: participantHandle(name),
    provider: input.provider,
    model: input.model,
    effort: input.effort ?? 'high',
    color: input.color || participantColor(existing.length),
    active: input.active ?? true,
    ...(input.persona ? { persona: input.persona } : {}),
  };
}

function handleOf(id: string | undefined, roster: Participant[], primaryHandle?: string): string {
  if (!id || id === PRIMARY_ID) return primaryHandle || PRIMARY_ID;
  const p = (roster || []).find((x) => x && x.id === id);
  return p ? p.handle || participantHandle(p.name) : id;
}

                                                                          
                                                                               
                                                                                   
export function wokenVoicePreamble(fromName: string): string {
  const colleague = String(fromName || '').trim() || 'your colleague';
  return [
    '## Auto-wake reply',
    `${colleague} woke you. Reply directly to ${colleague} by name, as a colleague — not to the operator.`,
    'Lead with one short reasoning line exactly in this form: thinking: …',
    'Keep the full reply to about 6 lines, each short. Answer their point, advance the work, and do not restate or summarize the room.',
  ].join('\n');
}

                                                                              
                                                                   
                                                                           
                                                                                 
                                                                                  
export function projectHistoryFor(
  target: Participant | null,
  msgs: Message[],
  roster: Participant[] = [],
  primary?: { handle?: string },
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const selfId = target ? target.id : PRIMARY_ID;
  const primaryHandle = primary?.handle || PRIMARY_ID;
                                                                                
                                                                               
                                                                                 
  const currentWakeMessage = msgs?.length && msgs[msgs.length - 1]?.agentWake
    ? msgs[msgs.length - 1]
    : undefined;
  const out: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  const push = (role: 'user' | 'assistant', content: string) => {
    if (!content) return;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += '\n\n' + content;
    else out.push({ role, content });
  };
  for (const m of msgs || []) {
    if (!m) continue;
    if (m.agentWake) {
      const markerName = m === currentWakeMessage && m.agentWake.toId === selfId
        ? String(m.content || '').match(/^\[([^\]\r\n]+?) mentioned you\b/)?.[1]?.trim()
        : undefined;
      push(
        'user',
        `[system] @${handleOf(m.agentWake.fromId, roster, primaryHandle)} handed the conversation to @${handleOf(m.agentWake.toId, roster, primaryHandle)}.`
          + (markerName ? `\n\n${wokenVoicePreamble(markerName)}` : ''),
      );
      continue;
    }
    const text = String(m.content || '').trim();
    if (!text) continue;
    if (m.role === 'user') {
      push('user', text);
      continue;
    }
    const author = m.authorId ?? PRIMARY_ID;
    if (author === selfId) push('assistant', text);
    else push('user', `[@${handleOf(author, roster, primaryHandle)}]: ${text}`);
  }
  return out;
}

                                                                     
                                                                           
                                                                            
export function chatroomPreamble(
  self: Participant | null,
  roster: Participant[],
  primaryModel: string,
  chatMode: 'all' | 'mention',
  primary?: { name?: string; handle?: string },
): string {
  const active = (roster || []).filter((p) => p && p.active);
  if (!active.length && !self) return '';
  const primaryName = primary?.name || 'Primary';
  const primaryHandle = primary?.handle || PRIMARY_ID;
  const selfName = self ? self.name : primaryName;
  const selfHandle = self ? (self.handle || participantHandle(self.name)) : primaryHandle;
                                                                                  
                                                                                
                                                                         
  const roomLines: string[] = [];
  roomLines.push(`- ${primaryName} (@${primaryHandle}, ${primaryModel})${!self ? '  (you)' : ''}`);
  for (const p of active) {
    const h = p.handle || participantHandle(p.name);
    roomLines.push(`- ${p.name} (@${h}, ${p.model})${self && p.id === self.id ? '  (you)' : ''}`);
  }
  roomLines.push('- the human operator');
  const mode =
    chatMode === 'all'
      ? "Reply mode: 'all' — every participant replies to each operator message (one round)."
      : "Reply mode: '@mention' — you REPLY only when the operator or a colleague @mentions you (or addresses everyone). You still SEE and can READ every message in this room regardless — if you are asked what was said, answer from the full conversation above.";
  const lines = [
    '\n\n## Chatroom',
    `You are ${selfName} (@${selfHandle}). This is a shared room: everyone listed below sees every message, and you can read the ENTIRE conversation no matter who is @mentioned.`,
    'In this room right now:',
    ...roomLines,
    `To bring a colleague in, write their @handle in your reply. ${mode}`,
    'Refer to others by their name or @handle (never "the primary" or a bare model id). Do not impersonate other participants or fabricate their messages. Keep replies focused — you are one voice in a room.',
  ];
  if (self?.persona) lines.push(`Your persona: ${self.persona}`);
  return lines.join('\n');
}
