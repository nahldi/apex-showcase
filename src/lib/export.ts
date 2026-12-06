import type { Message, Session } from '../types';

export type ExportFormat = 'md' | 'json' | 'workbench';

export const ANTHROPIC_WORKBENCH_URL = 'https://console.anthropic.com/workbench';

                                                                           
                                                                             
                                                                             
                                                                                
                                                                              
                                          
export function collectUserAsks(s: Session): Array<{ ts: number; content: string }> {
  const out: Array<{ ts: number; content: string }> = [];
  const seen = new Set<string>();
  const add = (ts: number, content: string) => {
    const c = (content || '').trim();
    if (!c) return;
    const key = `${ts}|${c.slice(0, 100)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ts, content: c });
  };
  for (const e of s.userMessageLog || []) add(e.ts, e.content);
  for (const m of s.messages) if (m.role === 'user') add(m.ts, m.content || '');
  out.sort((a, b) => a.ts - b.ts);
  return out;
}

export function sessionToMarkdown(s: Session): string {
  const lines: string[] = [];
  lines.push(`# ${s.title}`);
  lines.push('');
  lines.push(`- **Model:** ${s.model}`);
  lines.push(`- **Effort:** ${s.effort}`);
  lines.push(`- **Permission:** ${s.permissionMode}`);
  lines.push(`- **Created:** ${new Date(s.createdAt).toISOString()}`);
  lines.push(`- **Last activity:** ${new Date(s.lastActivityAt).toISOString()}`);
  lines.push(`- **Messages:** ${s.messages.length}`);
  if (s.system) lines.push(`- **System:** ${s.system}`);
  lines.push('');
                                                                               
                                                                                 
                                                     
  const asks = collectUserAsks(s);
  if (asks.length) {
    lines.push('---');
    lines.push('');
    lines.push(`## 📋 Every message the user sent (${asks.length})`);
    lines.push('');
    lines.push('> Complete, verbatim, in order. Includes any messages auto-compaction later removed from the transcript. Read these to catch every single ask without parsing the full conversation below.');
    asks.forEach((a, i) => {
      lines.push('');
      lines.push(`**${i + 1}.** _${new Date(a.ts).toLocaleString()}_`);
      lines.push('');
      lines.push(a.content.split('\n').map((ln) => `> ${ln}`).join('\n'));
    });
    lines.push('');
  }
  lines.push('---');
  for (const m of s.messages) {
    lines.push('');
    lines.push(`## ${m.role === 'user' ? '👤 User' : '🤖 Assistant'} · ${new Date(m.ts).toLocaleString()}`);
    if (m.attachments?.length) {
      lines.push('');
      lines.push('**Attachments:**');
      for (const a of m.attachments) {
        lines.push(`- \`${a.name}\` (${a.type}, ${a.size} bytes)`);
      }
    }
    lines.push('');
    lines.push(m.content || '_(empty)_');
    if (m.toolCalls?.length) {
      lines.push('');
      for (const tc of m.toolCalls) {
        lines.push(`<details><summary>🔧 Tool: ${tc.name}</summary>`);
        lines.push('');
        lines.push('```json');
        lines.push(JSON.stringify(tc.input, null, 2));
        lines.push('```');
        if (tc.result) {
          lines.push('');
          lines.push('Result:');
          lines.push('```');
          lines.push(tc.result.slice(0, 4000));
          lines.push('```');
        }
        lines.push('</details>');
      }
    }
    if (m.usage) {
      lines.push('');
      lines.push(`<sub>Tokens, in: ${m.usage.input_tokens ?? 0}, out: ${m.usage.output_tokens ?? 0}</sub>`);
    }
    if (m.error) {
      lines.push('');
      lines.push(`> ⚠️ Error: ${m.error}`);
    }
  }
  return lines.join('\n');
}

export function sessionToJSON(s: Session): string {
  return JSON.stringify(s, null, 2);
}

type WorkbenchTextBlock = { type: 'text'; text: string };
type WorkbenchImageBlock = {
  type: 'image';
  source: {
    type: 'base64';
    media_type: string;
    data: string;
  };
};
type WorkbenchContent = string | Array<WorkbenchTextBlock | WorkbenchImageBlock>;

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function messageToWorkbenchContent(m: Message): WorkbenchContent {
  const blocks: Array<WorkbenchTextBlock | WorkbenchImageBlock> = [];
  for (const a of m.attachments || []) {
    if (a.type === 'image' && a.mediaType && a.data) {
      blocks.push({
        type: 'image',
        source: { type: 'base64', media_type: a.mediaType, data: a.data },
      });
      continue;
    }
    if (a.type === 'text' && typeof a.text === 'string') {
      blocks.push({
        type: 'text',
        text: `<file name="${escapeXmlAttr(a.name)}">\n${a.text}\n</file>`,
      });
      continue;
    }
    blocks.push({
      type: 'text',
      text: `<file name="${escapeXmlAttr(a.name)}">\nAttachment metadata only: ${a.type}, ${a.size} bytes.\n</file>`,
    });
  }
  if (m.content.trim()) blocks.push({ type: 'text', text: m.content });
  if (!blocks.length) return '';
  if (!m.attachments?.length && blocks.length === 1 && blocks[0].type === 'text') return blocks[0].text;
  return blocks;
}

export function sessionToWorkbenchRequest(s: Session): string {
  const messages = s.messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.error && !m.streaming)
    .map((m) => ({
      role: m.role,
      content: messageToWorkbenchContent(m),
    }))
    .filter((m) => (typeof m.content === 'string' ? m.content.trim().length > 0 : m.content.length > 0));
  return JSON.stringify(
    {
      model: s.model,
      max_tokens: 4096,
      ...(s.system ? { system: s.system } : {}),
      messages,
    },
    null,
    2,
  );
}

export function sessionToExportContent(s: Session, format: ExportFormat): string {
  if (format === 'md') return sessionToMarkdown(s);
  if (format === 'json') return sessionToJSON(s);
  return sessionToWorkbenchRequest(s);
}

export function safeFilename(name: string, ext: string): string {
  const clean = name.replace(/[^a-z0-9-_ ]/gi, '_').slice(0, 60).trim() || 'session';
  return `${clean}-${Date.now()}.${ext}`;
}
