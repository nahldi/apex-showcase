import { useEffect, useMemo, useState } from 'react';
import { Package, ShieldAlert, Server, Wrench, Info } from 'lucide-react';
import { Button, Input, Modal, Switch } from './ui';

type DxtUserConfigValue = string | number | boolean | string[];

interface DxtUserConfigField {
  key: string;
  type: 'string' | 'number' | 'boolean' | 'directory' | 'file';
  title: string;
  description?: string;
  required: boolean;
  sensitive: boolean;
  multiple: boolean;
  min?: number;
  max?: number;
  defaultValue?: DxtUserConfigValue;
}

interface PreviewData {
  mode?: 'install' | 'update';
  sourcePath?: string;
  sourceUrl?: string;
  safeName?: string;
  ext?: string;
  alreadyInstalled?: boolean;
  manifest?: Record<string, any> | null;
  currentManifest?: Record<string, any> | null;
  currentVersion?: unknown;
  nextVersion?: unknown;
  expectedCurrentManifestHash?: string;
  stagedDir?: string;
  userConfigFields?: DxtUserConfigField[];
}

interface Props {
  open: boolean;
  data: PreviewData | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (userConfig: Record<string, DxtUserConfigValue>) => void;
}

   
                                                                            
                                                                         
                                                               
   
export function DXTPreviewModal({ open, data, busy, onCancel, onConfirm }: Props) {
  const m = data?.manifest || null;
  const isUpdate = data?.mode === 'update';
  const mcpServers = m?.server ? [m.server] : Array.isArray(m?.mcpServers) ? m!.mcpServers : [];
  const tools = Array.isArray(m?.tools) ? m!.tools : [];
  const prompts = Array.isArray(m?.prompts) ? m!.prompts : [];
  const permissions = Array.isArray(m?.permissions) ? m!.permissions : [];
  const configFields = data?.mode === 'update' ? [] : data?.userConfigFields || [];
  const [config, setConfig] = useState<Record<string, string | boolean | string[]>>({});
  const [showErrors, setShowErrors] = useState(false);

  useEffect(() => {
    if (!open) {
      setConfig({});
      setShowErrors(false);
      return;
    }
    const initial: Record<string, string | boolean | string[]> = {};
    for (const field of configFields) {
      if (field.sensitive) initial[field.key] = '';
      else if (field.type === 'boolean') initial[field.key] = field.defaultValue === true;
      else if (field.multiple) initial[field.key] = Array.isArray(field.defaultValue) ? [...field.defaultValue] : [''];
      else initial[field.key] = field.defaultValue == null ? '' : String(field.defaultValue);
    }
    setConfig(initial);
    setShowErrors(false);
  }, [open, data?.stagedDir]);

  const fieldErrors = useMemo(() => {
    const errors: Record<string, string> = {};
    for (const field of configFields) {
      const value = config[field.key];
      if (field.required) {
        const missing = Array.isArray(value)
          ? !value.length || value.some((item) => !item.trim())
          : typeof value === 'boolean' ? false : !String(value ?? '').trim();
        if (missing) errors[field.key] = `${field.title} is required.`;
      }
      if (field.type === 'number' && String(value ?? '').trim()) {
        const number = Number(value);
        if (!Number.isFinite(number)) errors[field.key] = `${field.title} must be a number.`;
        else if (field.min !== undefined && number < field.min) errors[field.key] = `${field.title} must be at least ${field.min}.`;
        else if (field.max !== undefined && number > field.max) errors[field.key] = `${field.title} must be at most ${field.max}.`;
      }
    }
    return errors;
  }, [config, configFields]);

  const cancel = () => {
    setConfig({});
    setShowErrors(false);
    onCancel();
  };

  const confirm = () => {
    setShowErrors(true);
    if (Object.keys(fieldErrors).length) return;
    const normalized: Record<string, DxtUserConfigValue> = {};
    for (const field of configFields) {
      const value = config[field.key];
      if (!field.required && field.type !== 'boolean') {
        if (Array.isArray(value) ? value.every((item) => !item.trim()) : !String(value ?? '').trim()) continue;
      }
      normalized[field.key] = field.type === 'number' ? Number(value) : value ?? '';
    }
    onConfirm(normalized);
  };

  return (
    <Modal
      open={open}
      onClose={cancel}
      title={isUpdate ? 'Update plugin?' : 'Install plugin?'}
      icon={<Package size={14} className="text-accent" />}
      size="lg"
      footer={
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={cancel}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={confirm}
            loading={busy}
            disabled={busy || (!isUpdate && data?.alreadyInstalled) || !data}
          >
            {!isUpdate && data?.alreadyInstalled ? 'Already installed'
              : isUpdate ? 'Update'
              : 'Install'}
          </Button>
        </div>
      }
    >
      {!data ? (
        <div className="text-text-muted text-sm py-8 text-center">No archive selected.</div>
      ) : (
        <div className="space-y-3">
          <Row label="Name" value={String(m?.name || data.safeName || '-')} />
          {isUpdate ? (
            <>
              <Row label="Current version" value={String(data.currentVersion || data.currentManifest?.version || '-')} />
              <Row label="Next version" value={String(data.nextVersion || m?.version || m?.dxt_version || m?.manifest_version || '-')} />
            </>
          ) : (
            <Row label="Version" value={String(m?.version || m?.dxt_version || m?.manifest_version || '-')} />
          )}
          {m?.author && (
            <Row label="Author" value={typeof m.author === 'object' ? m.author.name || JSON.stringify(m.author) : String(m.author)} />
          )}
          {m?.description && <Row label="Description" value={String(m.description)} multiline />}
          <Row label="Source" value={String(data.sourceUrl || data.sourcePath || '-')} mono />
          <Row label="Format" value={String(data.ext || (isUpdate ? 'json' : 'zip')).toUpperCase()} />

          {mcpServers.length > 0 && (
            <Block icon={<Server size={11} className="text-accent" />} label={`MCP servers (${mcpServers.length})`}>
              {mcpServers.map((s: any, i: number) => (
                <div key={i} className="font-mono text-[11px] text-text-secondary">
                  <span className="text-accent">
                    {s.mcp_config?.command || s.command || s.name || `server #${i + 1}`}
                  </span>
                  {Array.isArray(s.mcp_config?.args || s.args)
                    && (s.mcp_config?.args || s.args).length > 0
                    && ' ' + (s.mcp_config?.args || s.args).join(' ')}
                </div>
              ))}
            </Block>
          )}
          {tools.length > 0 && (
            <Block icon={<Wrench size={11} className="text-accent" />} label={`Tools added (${tools.length})`}>
              {tools.slice(0, 12).map((t: any, i: number) => (
                <span key={i} className="inline-block mr-1 mb-1 px-1.5 py-0.5 rounded bg-bg-input text-[10px] font-mono text-text-secondary">
                  {typeof t === 'string' ? t : t.name || JSON.stringify(t).slice(0, 30)}
                </span>
              ))}
              {tools.length > 12 && <span className="text-[10px] text-text-muted">…+{tools.length - 12}</span>}
            </Block>
          )}
          {prompts.length > 0 && (
            <Block icon={<Wrench size={11} className="text-accent" />} label={`Prompts added (${prompts.length})`}>
              {prompts.slice(0, 8).map((p: any, i: number) => (
                <span key={i} className="inline-block mr-1 mb-1 px-1.5 py-0.5 rounded bg-bg-input text-[10px] font-mono text-text-secondary">
                  {typeof p === 'string' ? p : p.name || `prompt #${i + 1}`}
                </span>
              ))}
            </Block>
          )}
          {permissions.length > 0 && (
            <Block icon={<ShieldAlert size={11} className="text-warn" />} label="Permissions requested">
              {permissions.map((p: any, i: number) => (
                <div key={i} className="text-[11px] text-warn/80">
                  {typeof p === 'string' ? p : p.scope || JSON.stringify(p).slice(0, 80)}
                </div>
              ))}
            </Block>
          )}

          {configFields.length > 0 && (
            <Block icon={<ShieldAlert size={11} className="text-warn" />} label="Connector configuration">
              <div className="space-y-3">
                {configFields.map((field) => (
                  <ConfigField
                    key={field.key}
                    field={field}
                    value={config[field.key]}
                    error={showErrors ? fieldErrors[field.key] : undefined}
                    disabled={busy}
                    onChange={(value) => setConfig((current) => ({ ...current, [field.key]: value }))}
                  />
                ))}
                <p className="text-[10px] leading-relaxed text-text-muted">
                  Sensitive values are masked here and stored with Windows encryption. They are only decrypted in the main process when this connector starts.
                </p>
              </div>
            </Block>
          )}

          {!isUpdate && data.alreadyInstalled && (
            <div className="flex items-start gap-2 px-2 py-1.5 rounded bg-warn/10 border border-warn/30 text-[11px] text-warn">
              <ShieldAlert size={12} className="mt-0.5 shrink-0" />
              A plugin named <span className="font-mono px-1">{data.safeName}</span> is already
              installed. Remove it first.
            </div>
          )}

          <div className="flex items-start gap-2 px-2 py-1.5 rounded bg-bg-panel border border-border-subtle text-[11px] text-text-muted">
            <Info size={12} className="mt-0.5 shrink-0" />
            Plugins run with the same permissions as the app. Only install or update from sources you trust.
          </div>
        </div>
      )}
    </Modal>
  );
}

function Row({ label, value, multiline, mono }: { label: string; value: string; multiline?: boolean; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[100px_1fr] gap-2 text-[11px]">
      <span className="text-text-muted uppercase tracking-wider">{label}</span>
      <span
        className={`${mono ? 'font-mono' : ''} text-text-secondary ${
          multiline ? 'whitespace-pre-wrap break-words' : 'truncate'
        }`}
      >
        {value}
      </span>
    </div>
  );
}

function Block({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md bg-bg-panel border border-border-subtle p-2">
      <div className="text-[10px] uppercase tracking-wider text-text-muted font-semibold mb-1 flex items-center gap-1.5">
        {icon}
        {label}
      </div>
      <div>{children}</div>
    </div>
  );
}

function ConfigField({
  field,
  value,
  error,
  disabled,
  onChange,
}: {
  field: DxtUserConfigField;
  value: string | boolean | string[] | undefined;
  error?: string;
  disabled?: boolean;
  onChange: (value: string | boolean | string[]) => void;
}) {
  if (field.type === 'boolean') {
    return (
      <div className="space-y-1">
        <Switch
          checked={value === true}
          onCheckedChange={onChange}
          label={field.title}
          disabled={disabled}
        />
        {field.description && <p className="pl-11 text-[10px] leading-relaxed text-text-muted">{field.description}</p>}
      </div>
    );
  }

  if (field.multiple) {
    const values = Array.isArray(value) && value.length ? value : [''];
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-text-secondary">{field.title}</span>
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled || values.length >= 64}
            onClick={() => onChange([...values, ''])}
          >
            Add path
          </Button>
        </div>
        {values.map((item, index) => (
          <div key={index} className="flex items-start gap-2">
            <Input
              size="sm"
              value={item}
              disabled={disabled}
              aria-label={`${field.title} ${index + 1}`}
              error={index === 0 ? error : undefined}
              onChange={(event) => onChange(values.map((entry, row) => row === index ? event.target.value : entry))}
            />
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled || values.length === 1}
              aria-label={`Remove ${field.title} ${index + 1}`}
              onClick={() => onChange(values.filter((_entry, row) => row !== index))}
            >
              Remove
            </Button>
          </div>
        ))}
        {field.description && <p className="text-[10px] leading-relaxed text-text-muted">{field.description}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <Input
        size="sm"
        label={field.title}
        type={field.sensitive ? 'password' : field.type === 'number' ? 'number' : 'text'}
        autoComplete={field.sensitive ? 'new-password' : 'off'}
        value={typeof value === 'string' ? value : ''}
        disabled={disabled}
        min={field.type === 'number' ? field.min : undefined}
        max={field.type === 'number' ? field.max : undefined}
        error={error}
        onChange={(event) => onChange(event.target.value)}
      />
      {field.description && <p className="text-[10px] leading-relaxed text-text-muted">{field.description}</p>}
    </div>
  );
}
