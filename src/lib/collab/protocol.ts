import type { Message, Session } from '../../types';

export interface CollabProjectionOptions {
  includeToolDetails?: boolean;
}

export interface CollabMessage {
  id: string;
  role: Message['role'];
  content: string;
  ts: number;
  streaming?: boolean;
  attachments?: Array<{ type: 'text' | 'image' | 'video' | 'audio' | 'pdf' | 'note'; name: string; size?: number }>;
  toolCalls?: Array<{ id: string; name: string; inProgress?: boolean; result?: string }>;
}

export interface CollabSessionSnapshot {
  id: string;
  title: string;
  model: string;
  messages: CollabMessage[];
  updatedAt: number;
}

export function projectMessageForCollab(m: Message, opts: CollabProjectionOptions = {}): CollabMessage {
  return {
    id: m.id,
    role: m.role,
    content: m.content || '',
    ts: m.ts,
    streaming: m.streaming,
    attachments: m.attachments?.map((a) => ({ type: a.type, name: a.name, size: a.size })),
    ...(opts.includeToolDetails && m.toolCalls?.length
      ? {
          toolCalls: m.toolCalls.map((tc) => ({
          id: tc.id,
          name: tc.name,
          inProgress: tc.inProgress,
          result: tc.result ? tc.result.slice(0, 2000) : undefined,
          })),
        }
      : {}),
  };
}

export function projectSessionForCollab(s: Session, opts: CollabProjectionOptions = {}): CollabSessionSnapshot {
  void s.cwd;
  void s.originCwd;
  void s.workspaceDir;
  void s.notes;
  void s.providerState;
  void s.enabledMcpTools;
  void s.disabledMcpServers;
  return {
    id: s.id,
    title: s.title,
    model: s.model,
    updatedAt: s.updatedAt,
    messages: (s.messages || []).map((m) => projectMessageForCollab(m, opts)),
  };
}

export function makeSnapshot(s: Session, opts: CollabProjectionOptions = {}) {
  return { type: 'snapshot' as const, session: projectSessionForCollab(s, opts), ts: Date.now() };
}

export function validateCollabEnvelope(value: unknown): value is { type: string } {
  return !!value && typeof value === 'object' && typeof (value as any).type === 'string';
}
