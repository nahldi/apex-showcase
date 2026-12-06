                                                                         
                                                                           
                                                                      
                                                                       
import { Library, ExternalLink, BookOpen, Github, Wrench, Sparkles } from 'lucide-react';
import { Modal } from './Modal';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface Item {
  category: string;
  icon: typeof BookOpen;
  links: Array<{ name: string; url: string; desc: string }>;
}

const SECTIONS: Item[] = [
  {
    category: 'Docs',
    icon: BookOpen,
    links: [
      { name: 'Claude API', url: 'https://platform.claude.com/docs', desc: 'Messages, streaming, tool use' },
      { name: 'Claude Code', url: 'https://docs.claude.com/en/docs/claude-code/overview', desc: 'CLI + agent docs' },
      { name: 'Anthropic Console', url: 'https://console.anthropic.com', desc: 'Claude account + API keys' },
      { name: 'OpenAI API', url: 'https://platform.openai.com/docs', desc: 'Responses, streaming, tools' },
      { name: 'Codex CLI', url: 'https://github.com/openai/codex', desc: 'OpenAI coding agent CLI' },
      { name: 'OpenAI Platform', url: 'https://platform.openai.com/api-keys', desc: 'OpenAI account + API keys' },
      { name: 'xAI / Grok', url: 'https://docs.x.ai', desc: 'Grok API + models' },
    ],
  },
  {
    category: 'Tools',
    icon: Wrench,
    links: [
      { name: 'MCP servers', url: 'https://github.com/modelcontextprotocol/servers', desc: 'Official MCP server list' },
      { name: 'Anthropic SDK (TS)', url: 'https://github.com/anthropics/anthropic-sdk-typescript', desc: 'Claude Node SDK' },
      { name: 'Anthropic SDK (Py)', url: 'https://github.com/anthropics/anthropic-sdk-python', desc: 'Claude Python SDK' },
      { name: 'OpenAI SDK (TS)', url: 'https://github.com/openai/openai-node', desc: 'OpenAI Node SDK' },
      { name: 'OpenAI SDK (Py)', url: 'https://github.com/openai/openai-python', desc: 'OpenAI Python SDK' },
    ],
  },
  {
    category: 'Skills',
    icon: Sparkles,
    links: [
      { name: 'Skills repo', url: 'https://github.com/anthropics/skills', desc: 'Bundled skills' },
      { name: 'Plugin marketplace', url: 'https://github.com/anthropics/claude-code', desc: 'Community plugins' },
    ],
  },
  {
    category: 'Source',
    icon: Github,
    links: [
      { name: 'claude-code', url: 'https://github.com/anthropics/claude-code', desc: 'Claude CLI source' },
      { name: 'codex', url: 'https://github.com/openai/codex', desc: 'OpenAI Codex CLI source' },
      { name: 'openai-cookbook', url: 'https://github.com/openai/openai-cookbook', desc: 'OpenAI recipes' },
    ],
  },
];

                                                                       
function MicroLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>
  );
}

export function LibraryModal({ open, onClose }: Props) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Library"
      icon={<Library size={15} className="text-accent" />}
      size="lg"
    >
      <div className="flex flex-col gap-5">
        {SECTIONS.map((s) => (
          <section key={s.category} className="flex flex-col gap-2">
            <div className="flex items-center gap-2 px-0.5">
              <s.icon size={12} className="text-text-tertiary" aria-hidden="true" />
              <MicroLabel>{s.category}</MicroLabel>
              <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                {s.links.length}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {s.links.map((l) => (
                <a
                  key={l.url}
                  href={l.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group rounded-xl bg-bg-panel border border-border-subtle p-3.5 hover:border-accent/40 hover:shadow-e2 transition-all animate-fade-in"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-text-primary group-hover:text-accent transition-colors truncate">
                      {l.name}
                    </span>
                    <ExternalLink
                      size={11}
                      className="shrink-0 text-text-muted opacity-60 group-hover:opacity-100 group-hover:text-accent transition-all"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="mt-0.5 text-[11px] text-text-tertiary leading-relaxed">{l.desc}</div>
                  <div className="mt-1.5 text-[10px] text-text-muted font-mono truncate">
                    {l.url.replace(/^https:\/\//, '')}
                  </div>
                </a>
              ))}
            </div>
          </section>
        ))}

        <p className="text-[11px] text-text-muted leading-relaxed border-t border-border-subtle pt-3">
          Links open in the in-app browser pane, so the library stays open while you queue up reading.
        </p>
      </div>
    </Modal>
  );
}
