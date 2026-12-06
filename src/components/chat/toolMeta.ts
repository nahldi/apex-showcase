import {
  Bot,
  FileText,
  FilePen,
  Film,
  Globe,
  Image as ImageIcon,
  ListChecks,
  Music,
  Search,
  Terminal,
  Wrench,
} from 'lucide-react';
import type { ToolCall } from '../../types';

                                                                                  
                                                                              
const GROK_TOOL_META: Record<string, { Icon: typeof Wrench; label: string }> = {
  generate_grok_image: { Icon: ImageIcon, label: 'Generated an image' },
  edit_grok_image: { Icon: ImageIcon, label: 'Edited an image' },
  generate_grok_video: { Icon: Film, label: 'Generated a video' },
  poll_grok_video: { Icon: Film, label: 'Rendered a video' },
  edit_grok_video: { Icon: Film, label: 'Edited a video' },
  extend_grok_video: { Icon: Film, label: 'Extended a video' },
  synthesize_speech: { Icon: Music, label: 'Synthesized speech' },
  download_grok_file: { Icon: FileText, label: 'Downloaded a file' },
};

                                                                              
                                                                              

export type ToolMeta = { Icon: typeof Wrench; label: string; stat?: string };

                                                                      
                                                                         
export function summarizeTool(tc: ToolCall): ToolMeta {
  const input = (tc.input || {}) as Record<string, unknown>;
  const base = (p: unknown) => {
    const s = String(p || '');
    const parts = s.split(/[\\/]/);
    return parts[parts.length - 1] || s;
  };
  const name = tc.name || '';
  const countLines = (s: unknown) => (s ? String(s).split('\n').length : 0);
  switch (name) {
    case 'bash':
      return { Icon: Terminal, label: 'Ran a command' };
    case 'read_file':
      return { Icon: FileText, label: `Read ${base(input.path)}` };
    case 'write_file': {
      const adds = countLines(input.content);
      return { Icon: FilePen, label: `Wrote ${base(input.path)}`, stat: adds ? `+${adds}` : undefined };
    }
    case 'edit_file': {
      const adds = countLines(input.new_string);
      const dels = countLines(input.old_string);
      return { Icon: FilePen, label: `Edited ${base(input.path)}`, stat: `+${adds} -${dels}` };
    }
    case 'list_files':
      return { Icon: Search, label: 'Listed files' };
    case 'grep':
      return { Icon: Search, label: `Searched ${input.pattern ? `"${String(input.pattern).slice(0, 32)}"` : 'files'}` };
    case 'web_search':
      return { Icon: Globe, label: `Searched the web` };
    case 'file_diff':
      return { Icon: FilePen, label: 'Diffed files' };
    case 'open_file_in_editor':
      return { Icon: FileText, label: `Opened ${base(input.path)} in editor` };
    case 'todo_write':
      return { Icon: ListChecks, label: 'Updated plan' };
    case 'app_screenshot':
    case 'browser_screenshot':
      return { Icon: ImageIcon, label: 'Took a screenshot' };
    case 'computer_use':
    case 'computer':
      return {
        Icon: String(input.action || '') === 'screenshot' || String(input.action || '') === 'zoom' ? ImageIcon : Wrench,
        label: `Used computer${input.action ? `: ${String(input.action).replace(/_/g, ' ')}` : ''}`,
      };
    case 'browser_navigate':
      return { Icon: Globe, label: `Opened ${String(input.url || '').replace(/^https?:\/\//, '').slice(0, 40) || 'a page'}` };
    case 'spawn_subagent':
      return { Icon: Bot, label: 'Ran a sub-agent' };
    default:
      if (name.startsWith('browser_')) return { Icon: Globe, label: name.replace(/_/g, ' ') };
                                                                             
                                                                                  
                                                                        
                                                                                 
                                                                               
      if (/^codex_/i.test(name)) {
        const rawLeaf = name.replace(/^codex_/i, '');
        const leaf = rawLeaf.toLowerCase();
        const known: Record<string, ToolMeta> = {
          shell: { Icon: Terminal, label: 'Ran a command' },
          exec_command: { Icon: Terminal, label: 'Ran a command' },
          command: { Icon: Terminal, label: 'Ran a command' },
          file_change: { Icon: FilePen, label: 'Edited files' },
          apply_patch: { Icon: FilePen, label: 'Applied a patch' },
          patch: { Icon: FilePen, label: 'Applied a patch' },
          web_search: { Icon: Globe, label: 'Searched the web' },
          image_generation: { Icon: ImageIcon, label: 'Generated an image' },
          imageview: { Icon: ImageIcon, label: 'Viewed an image' },
          view_image: { Icon: ImageIcon, label: 'Viewed an image' },
          subagent: { Icon: Bot, label: 'Sub-agent working' },
        };
        if (known[leaf]) return known[leaf];
                                                                               
                                                                                
                                                                                
                                                                                 
        const words = rawLeaf
          .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
          .replace(/[_-]+/g, ' ')
          .trim()
          .toLowerCase();
        const label = words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Ran a tool';
        return { Icon: Wrench, label };
      }
      if (name.startsWith('mcp__')) {
        const parts = name.split('__');
        const leaf = parts[parts.length - 1] || name;
                                                                                
        if (/^mcp__grok[-_]?mcp__/i.test(name) && GROK_TOOL_META[leaf]) return GROK_TOOL_META[leaf];
        return { Icon: Wrench, label: `MCP: ${leaf}` };
      }
      return { Icon: Wrench, label: name.replace(/_/g, ' ') };
  }
}

                                                                            
                                                 
export function isReadKind(tc: ToolCall): boolean {
  return tc.name === 'read_file';
}

                                                                                  
export function readFileName(tc: ToolCall): string {
  const input = (tc.input || {}) as Record<string, unknown>;
  const s = String(input.path || '');
  const parts = s.split(/[\\/]/);
  return parts[parts.length - 1] || s || 'a file';
}

                                                                          
export function isRunning(tc: ToolCall): boolean {
  return !!tc.inProgress;
}

                                                                                
export function isToolError(tc: ToolCall): boolean {
  return !tc.inProgress && !!tc.result && /^error\b|permission denied/i.test((tc.result || '').trim());
}

                                                               
                                                                            
                                                                      
export function summarizeGroup(calls: ToolCall[]): string {
  let reads = 0;
  let edits = 0;
  let writes = 0;
  let cmds = 0;
  let searches = 0;
  let web = 0;
  let other = 0;
  for (const tc of calls) {
    const n = tc.name || '';
    if (n === 'read_file') reads++;
    else if (n === 'edit_file') edits++;
    else if (n === 'write_file') writes++;
    else if (n === 'bash') cmds++;
    else if (n === 'grep' || n === 'list_files') searches++;
    else if (n === 'web_search' || n === 'browser_navigate') web++;
    else other++;
  }
  const parts: string[] = [];
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (reads) parts.push(`read ${plural(reads, 'file', 'files')}`);
  if (edits) parts.push(`edited ${plural(edits, 'file', 'files')}`);
  if (writes) parts.push(`wrote ${plural(writes, 'file', 'files')}`);
  if (cmds) parts.push(`ran ${plural(cmds, 'command', 'commands')}`);
  if (searches) parts.push(`${plural(searches, 'search', 'searches')}`);
  if (web) parts.push(`${plural(web, 'web action', 'web actions')}`);
  if (other) parts.push(`${plural(other, 'tool', 'tools')}`);
  if (parts.length === 0) return `Ran ${plural(calls.length, 'tool', 'tools')}`;
                                                          
  const joined = parts.join(', ');
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

                                                                          
                                                                               
                                                                             
                           
export type ToolSegment =
  | { kind: 'reads'; calls: ToolCall[] }
  | { kind: 'single'; call: ToolCall };

export function segmentCalls(calls: ToolCall[]): ToolSegment[] {
  const segs: ToolSegment[] = [];
  for (const tc of calls) {
    if (isReadKind(tc)) {
      const last = segs[segs.length - 1];
      if (last && last.kind === 'reads') last.calls.push(tc);
      else segs.push({ kind: 'reads', calls: [tc] });
    } else {
      segs.push({ kind: 'single', call: tc });
    }
  }
  return segs;
}
