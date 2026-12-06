import { GitCompare, AlertTriangle } from 'lucide-react';
import { DiffEditor } from '@monaco-editor/react';
import { Modal } from './Modal';
import { langForPath } from '../lib/lang';
import type { AgentEditDiffRequest } from '../types';

interface Props {
  edit: AgentEditDiffRequest | null;
  onClose: () => void;
}

function basename(p: string): string {
  return p.split(/[/\\]/).pop() || p;
}

function formatBytes(bytes?: number): string {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AgentEditDiffModal({ edit, onClose }: Props) {
  const language = langForPath(edit?.path);
  const truncated = !!edit?.beforeTruncated || !!edit?.afterTruncated;

  return (
    <Modal
      open={!!edit}
      onClose={onClose}
      title={edit ? `Agent edit: ${basename(edit.path)}` : 'Agent edit'}
      icon={<GitCompare size={16} className="text-accent" />}
      size="xl"
    >
      <div className="px-5 py-3 border-b border-border-subtle bg-bg-surface/70">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono text-[11px] text-text-secondary truncate" title={edit?.path}>
              {edit?.path}
            </div>
            <div className="mt-1 flex items-center gap-2 text-[10px] uppercase tracking-[0.14em] text-text-tertiary">
              <span>{edit?.kind === 'write' ? 'Write' : 'Edit'}</span>
              {edit?.ts && <span>{new Date(edit.ts).toLocaleTimeString()}</span>}
            </div>
          </div>
          {truncated && (
            <div className="shrink-0 flex items-center gap-1.5 rounded-md border border-warn/40 bg-warn/10 px-2 py-1 text-[11px] text-warn">
              <AlertTriangle size={12} />
              Snapshot truncated
            </div>
          )}
        </div>
        {truncated && (
          <div className="mt-2 text-[11px] text-text-tertiary">
            Showing a bounded snapshot for renderer performance.
            {edit?.beforeTruncated && ` Before was ${formatBytes(edit.beforeFullSize)}.`}
            {edit?.afterTruncated && ` After was ${formatBytes(edit.afterFullSize)}.`}
          </div>
        )}
      </div>
      <div className="h-[min(62vh,640px)] min-h-[360px]">
        <DiffEditor
          original={edit?.before ?? ''}
          modified={edit?.after ?? ''}
          language={language}
          theme="vs-dark"
          options={{
            readOnly: true,
            renderSideBySide: true,
            minimap: { enabled: true },
            scrollBeyondLastLine: false,
            wordWrap: 'on',
            automaticLayout: true,
            originalEditable: false,
          }}
        />
      </div>
    </Modal>
  );
}
