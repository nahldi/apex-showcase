import { useState } from 'react';
import { Plus, Search, Trash2, Settings, Check } from 'lucide-react';
import {
  Button,
  Input,
  Textarea,
  Select,
  Switch,
  Checkbox,
  Badge,
  Spinner,
  Skeleton,
  EmptyState,
  ErrorState,
  Modal,
  ToastProvider,
  useToast,
} from './index';

type Theme = 'dark' | 'light' | 'high-contrast';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="text-[13px] uppercase tracking-wider font-semibold text-text-tertiary mb-4">{title}</h2>
      <div className="flex flex-wrap items-start gap-4">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 min-w-[180px]">
      <span className="text-2xs text-text-muted">{label}</span>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function ToastDemo() {
  const { toast } = useToast();
  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => toast({ title: 'Saved', description: 'Your changes are live.', variant: 'success' })}>Success toast</Button>
      <Button variant="ghost" onClick={() => toast({ title: 'Heads up', description: 'Token usage is high.', variant: 'warn' })}>Warn toast</Button>
      <Button variant="danger" onClick={() => toast({ title: 'Failed', description: 'Could not reach the server.', variant: 'danger' })}>Danger toast</Button>
    </div>
  );
}

export default function Showcase() {
  const [theme, setTheme] = useState<Theme>('dark');
  const [modalOpen, setModalOpen] = useState(false);
  const [checked, setChecked] = useState(true);
  const [on, setOn] = useState(true);

  function applyTheme(t: Theme) {
    setTheme(t);
    document.documentElement.classList.toggle('light', t === 'light');
    document.documentElement.classList.toggle('high-contrast', t === 'high-contrast');
  }

  return (
    <ToastProvider>
      <div className="h-screen overflow-y-auto bg-bg-base text-text-primary p-8 font-sans">
        <div className="max-w-5xl mx-auto">
          <header className="flex items-center justify-between mb-8">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Apex UI: Component Library</h1>
              <p className="text-sm text-text-secondary mt-1">Living styleguide. Every primitive, every state. (DESIGN.md)</p>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-bg-elevated border border-border-subtle">
              {(['dark', 'light', 'high-contrast'] as Theme[]).map((t) => (
                <Button key={t} size="sm" variant={theme === t ? 'primary' : 'ghost'} onClick={() => applyTheme(t)}>
                  {t}
                </Button>
              ))}
            </div>
          </header>

          <Section title="Button variants">
            <Row label="primary"><Button variant="primary">Save changes</Button></Row>
            <Row label="secondary"><Button variant="secondary">Cancel</Button></Row>
            <Row label="ghost"><Button variant="ghost">Dismiss</Button></Row>
            <Row label="danger"><Button variant="danger">Delete</Button></Row>
          </Section>

          <Section title="Button sizes / icons / states">
            <Row label="sizes">
              <Button size="sm" variant="primary">Small</Button>
              <Button size="md" variant="primary">Medium</Button>
              <Button size="lg" variant="primary">Large</Button>
            </Row>
            <Row label="with icons">
              <Button variant="secondary" leftIcon={<Plus size={15} />}>Add</Button>
              <Button variant="ghost" leftIcon={<Search size={15} />}>Search</Button>
              <Button variant="danger" leftIcon={<Trash2 size={15} />}>Remove</Button>
            </Row>
            <Row label="loading / disabled">
              <Button variant="primary" loading>Saving</Button>
              <Button variant="secondary" disabled>Disabled</Button>
            </Row>
            <Row label="icon-only (aria-label)">
              <Button variant="ghost" size="sm" aria-label="Settings"><Settings size={15} /></Button>
            </Row>
          </Section>

          <Section title="Inputs">
            <Row label="text"><Input label="Name" placeholder="Ada Lovelace" /></Row>
            <Row label="with icon"><Input label="Search" leftIcon={<Search size={14} />} placeholder="Filter…" /></Row>
            <Row label="error"><Input label="Email" defaultValue="not-an-email" error="Enter a valid email" /></Row>
            <Row label="disabled"><Input label="Locked" placeholder="Read only" disabled /></Row>
          </Section>

          <Section title="Textarea / Select">
            <Row label="textarea"><Textarea label="Notes" placeholder="Write something…" /></Row>
            <Row label="select">
              <Select label="Model" defaultValue="opus">
                <option value="opus">Claude Opus</option>
                <option value="sonnet">Claude Sonnet</option>
                <option value="codex">GPT-5 Codex</option>
              </Select>
            </Row>
            <Row label="select error"><Select label="Region" error="Required"><option value="">Choose…</option></Select></Row>
          </Section>

          <Section title="Switch / Checkbox">
            <Row label="switch"><Switch checked={on} onCheckedChange={setOn} label="Enable autosync" /></Row>
            <Row label="switch off"><Switch checked={false} onCheckedChange={() => {}} label="Off" disabled /></Row>
            <Row label="checkbox"><Checkbox checked={checked} onChange={(e) => setChecked(e.target.checked)} label="I agree" /></Row>
          </Section>

          <Section title="Badge">
            <Row label="variants">
              <Badge variant="neutral">neutral</Badge>
              <Badge variant="accent">accent</Badge>
              <Badge variant="success">success</Badge>
              <Badge variant="warn">warn</Badge>
              <Badge variant="danger">danger</Badge>
            </Row>
          </Section>

          <Section title="Spinner / Skeleton">
            <Row label="spinner"><Spinner /><Spinner size={24} /></Row>
            <Row label="skeleton">
              <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-9 w-24" />
              </div>
            </Row>
          </Section>

          <Section title="Empty / Error states">
            <div className="w-[280px] rounded-lg border border-border-subtle bg-bg-panel p-6">
              <EmptyState icon={<Check size={20} />} title="All caught up" description="No pending tasks right now." action={<Button size="sm" variant="primary">New task</Button>} />
            </div>
            <div className="w-[280px] rounded-lg border border-border-subtle bg-bg-panel p-6">
              <ErrorState title="Couldn't load sessions" description="The request timed out." onRetry={() => {}} />
            </div>
          </Section>

          <Section title="Overlays">
            <Row label="modal"><Button variant="secondary" onClick={() => setModalOpen(true)}>Open modal</Button></Row>
            <Row label="toast"><ToastDemo /></Row>
          </Section>

          <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Example modal" size="sm" footer={<><Button variant="ghost" onClick={() => setModalOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => setModalOpen(false)}>Confirm</Button></>}>
            <p className="text-sm text-text-secondary">This is the shared <code className="text-accent">Modal</code> primitive: focus-trapped, Esc-closable, animated, token-styled.</p>
            <div className="mt-4"><Input label="Confirm name" placeholder="Type to confirm" /></div>
          </Modal>
        </div>
      </div>
    </ToastProvider>
  );
}
