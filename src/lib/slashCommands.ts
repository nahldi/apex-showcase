import type { ExportFormat } from './export';
import * as loopDriver from './loopDriver';
import { useSessions } from '../stores/sessions';
import { providerForModel } from './models';
import { APEX_DEV_WORKSPACE_DIR } from './apexWorkspaceAuthority';

                                                                                    
                                                                                     
                                                                                 
                                                                                       
function blockWorkbenchIfNotClaude(ctx: SlashContext): boolean {
  const model = useSessions.getState().sessions.find((s) => s.id === ctx.sessionId)?.model;
  if (providerForModel(model) !== 'claude') {
    ctx.addInfo('Workbench export is Claude-only. It produces Anthropic Messages API JSON for the Anthropic Console, so switch this session to a Claude model to use it.');
    return true;
  }
  return false;
}

                                                                                
                                                                                  
                                                                     
function sessionProvider(ctx: SlashContext) {
  const s = useSessions.getState().sessions.find((sess) => sess.id === ctx.sessionId);
  return providerForModel(s?.provider || s?.model);
}

                                                                                
                                                    
function providerUrl(ctx: SlashContext, urls: { claude: string; openai: string; xai: string; moonshot: string }): string {
  const p = sessionProvider(ctx);
  if (p === 'openai') return urls.openai;
  if (p === 'xai') return urls.xai;
  if (p === 'moonshot') return urls.moonshot;
  return urls.claude;
}

export interface SlashCommand {
  name: string;
  desc: string;
  run: (ctx: SlashContext, args: string) => Promise<string | void> | string | void;
}

export interface SlashContext {
  sessionId: string;
  exportSession: (format: ExportFormat) => Promise<string>;
  setModel: (model: string) => void;
  setEffort: (effort: string) => void;
  setPermissionMode: (mode: string) => void;
  toggleTools: () => void;
  clearMessages: () => void;
  addInfo: (text: string) => void;
                                                                          
                                                                                
  addUser: (text: string) => void;
  renameSession: (title: string) => void;
  openModal: (
    name:
      | 'apps' | 'layout' | 'profile' | 'routines' | 'workflow' | 'persona' | 'skills' | 'plugins' | 'git' | 'terminal'
      | 'memory' | 'theme' | 'mcp' | 'grok' | 'create' | 'grok-create' | 'grok-voice' | 'hooks' | 'spaces' | 'history' | 'usage' | 'settings'
      | 'about' | 'help' | 'checkpoints' | 'account' | 'diff' | 'trust' | 'library' | 'customize'
      | 'orientation'
      | 'tool-reliability'
      | 'task-graph'
      | 'eval-harness'
      | 'provider-router'
      | 'remote'
      | 'mission-control'
      | 'browser-history'
      | 'bookmarks'
      | 'keybindings'
      | 'mobile'
      | 'templates'
      | 'elxr'
      | 'cookie-sync'
      | 'email-config'
      | 'bounty-platforms'
      | 'pair-phone'
      | 'background-tasks'
      | 'artifacts'
      | 'github'
      | 'collab',
  ) => void;
  toggleScratchpad: () => void;
  newSession: () => void;
  developApex: () => void;
  saveCheckpoint: (label?: string) => void;
}

                                                                                
                                                                            
                                                                                
                                                                        
                                                                                
                                                                         
async function toggleRemoteControl(ctx: SlashContext): Promise<void> {
                                                                             
                                                                             
  ctx.addUser('/remote-control');
  let running = false;
  try {
    const s = await window.api.mobile.status();
    running = !!s.running;
  } catch (e) {
    ctx.addInfo(`Remote control: could not read state (${e instanceof Error ? e.message : String(e)}).`);
    return;
  }
  if (running) {
    await window.api.mobile.stop();
    ctx.addInfo('Remote control **OFF**. The phone mirror is stopped. Send `/remote-control` again to turn it back on.');
    return;
  }
  ctx.addInfo('Turning remote control **ON** (starting the phone mirror on your WiFi)…');
                                                                  
  const r = await window.api.mobile.start({ bindHost: '0.0.0.0' });
  if (!r.ok) {
    ctx.addInfo(`Remote control failed: ${r.error || 'unknown error'}. Open \`/pair-phone\` for the QR + log.`);
    return;
  }
  const url = r.lanUrl || r.url || r.localUrl;
  if (r.lanUrl) {
    ctx.addInfo(
      `Remote control **ON**. On your phone (same WiFi) open: ${url}\n\n` +
        'It opens to this session by default. Anything you type there arrives here as your message and I answer in this same thread. Send `/remote-control` again to turn it off, or `/pair-phone` for the QR.',
    );
  } else {
    ctx.addInfo(
      'Remote control **ON**, but only a loopback address was found (no LAN IP). Connect this PC to WiFi, then `/pair-phone` to get the phone-reachable link. Send `/remote-control` again to turn it off.',
    );
  }
}

                                                                                 
                                                                                   
                                                                         
export const DEVELOP_APEX_CWD = APEX_DEV_WORKSPACE_DIR;

export const DEVELOP_APEX_CHARTER = `You are working on the source code of Apex itself, the desktop app you are running inside. Your workspace is the Apex repository.

THE SELF-DEVELOPMENT LOOP (follow it exactly):
1. Edit the source in this repo to add features or fix bugs.
2. Verify statically: \`npx tsc -b\` must be clean (zero errors), and run the relevant \`npm run check:*\` scripts.
3. Build and test on the DEV channel ONLY: \`npm run package:dev\` produces "Apex Dev" (release/dev/Apex Dev-win32-x64/Apex Dev.exe) with its OWN userData (%APPDATA%\\Apex Dev), fully separate from the prod app the user is living in. Launch and exercise the dev build to confirm your change works (you can launch it with --remote-debugging-port=<port> and drive it over CDP for automated checks).
4. Only when the dev build is verified good and safe, publish a prod update: \`npm run publish:prod\`. This builds a prod artifact into release/staged and writes the update manifest the prod app reads. It does NOT touch the running prod install.
5. Commit your work and the version bump (local commits only).

The user then clicks Check now, Stage update, Restart to update in the prod app's About/Settings to apply it (automatic backup; one-click rollback if anything is wrong).

HARD SAFETY RULES:
- NEVER build into or overwrite the live prod install while the user is using it. Test on DEV; only \`npm run publish:prod\` touches the prod update channel, and even that only stages an artifact the user chooses to apply.
- The user must be able to keep using the prod app the whole time you work. Never kill the prod app process.
- Never run destructive git (no force-push, no reset --hard, no history rewrite). Local commits only; do not push to any remote.
- Never delete or expose the user's data, tokens, or accounts.
- If tsc or a check fails, fix it before building. Do not publish a build you have not verified.

Keep prod safe and usable at all times.`;

export const SLASH_COMMANDS: SlashCommand[] = [
  {
    name: '/develop',
    desc: 'Work on Apex itself: opens a session in this repo (dev build + 1-click publish to prod)',
    run: (ctx) => {
      ctx.developApex();
      ctx.addInfo('Opened a **Develop Apex** session rooted in this repo. It builds and tests the DEV app, then `npm run publish:prod` pushes a verified update you apply in prod with one click. Your prod session stays untouched until you choose to restart.');
    },
  },
  {
    name: '/help',
    desc: 'Show available slash commands',
    run: (ctx) => {
      const list = SLASH_COMMANDS.map((c) => `- **${c.name}**: ${c.desc}`).join('\n');
      ctx.addInfo(`### Slash commands\n${list}`);
    },
  },
  {
    name: '/clear',
    desc: 'Clear messages in current session (requires confirm)',
    run: (ctx) => {
      if (!confirm('Clear all messages in this session? Cannot be undone.')) return;
                                                                          
      window.dispatchEvent(new CustomEvent('cab:stop-stream'));
      ctx.clearMessages();
    },
  },
  {
    name: '/new',
    desc: 'New session',
    run: (ctx) => ctx.newSession(),
  },
  {
    name: '/verify',
    desc: 'Agent-drives-browser loop: run the app, screenshot, check the console, fix until it works',
    run: () => {
                                                                                  
                                                                                
      window.dispatchEvent(
        new CustomEvent('cab:prefill-input', {
          detail:
            'Verify the current change works end-to-end in the browser, iterating until it does:\n' +
            '1. If no dev server is running for this workspace, start it (apps tools or bash) and wait until it is ready.\n' +
            '2. Open the local URL in the browser pane with browser_navigate.\n' +
            '3. Use browser_screenshot to SEE the rendered result and browser_get_console_logs to check for errors.\n' +
            '4. If anything is broken, visually wrong, or logs an error: fix it with edit_file, reload, and repeat steps 2-3.\n' +
            '5. When the page renders correctly with a clean console, report what you verified with a final screenshot.',
        }),
      );
    },
  },
  {
    name: '/model',
    desc: 'Switch model: fable | opus | opus48 | sonnet | haiku | sol | terra | luna | gpt55 | codex | <full-id>',
    run: (ctx, args) => {
      const a = args.trim().toLowerCase();
      const map: Record<string, string> = {
        fable: 'claude-fable-5',
        opus: 'claude-opus-5',
        opus5: 'claude-opus-5',
        'opus-5': 'claude-opus-5',
        opus48: 'claude-opus-4-8',
        'opus-4.8': 'claude-opus-4-8',
        'opus4.8': 'claude-opus-4-8',
        sonnet: 'claude-sonnet-5',
        haiku: 'claude-haiku-4-5',
        sol: 'gpt-5.6-sol',
        gpt56: 'gpt-5.6-sol',
        'gpt-5.6-sol': 'gpt-5.6-sol',
        terra: 'gpt-5.6-terra',
        luna: 'gpt-5.6-luna',
        gpt55: 'gpt-5.5',
        'gpt-5.5': 'gpt-5.5',
        codex: 'gpt-5.3-codex-spark',
        spark: 'gpt-5.3-codex-spark',
      };
      const id = map[a] || (/^(claude-|gpt-|o\d|chatgpt|codex|openai)/i.test(a) ? a : '');
      if (!id) {
        ctx.addInfo('Usage: `/model fable|opus|opus48|sonnet|haiku|sol|terra|luna|gpt55|codex|<model-id>`');
        return;
      }
      ctx.setModel(id);
      ctx.addInfo(`Model → \`${id}\``);
    },
  },
  {
    name: '/rename',
    desc: 'Rename the current session',
    run: (ctx, args) => {
      const title = args.trim();
      if (!title) {
        ctx.addInfo('Usage: `/rename <new title>`');
        return;
      }
      ctx.renameSession(title.slice(0, 80));
      ctx.addInfo(`Renamed session to "${title.slice(0, 80)}"`);
    },
  },
  {
    name: '/effort',
    desc: 'Set effort: minimal | low | medium | high | xhigh | ascend | max | ultracode',
    run: (ctx, args) => {
      const raw = args.trim().toLowerCase();
      const a = raw === 'ascended' ? 'ascend' : raw;
      if (!['minimal', 'low', 'medium', 'high', 'xhigh', 'ascend', 'max', 'ultracode'].includes(a)) {
        ctx.addInfo('Usage: `/effort minimal|low|medium|high|xhigh|ascend|max|ultracode` (Claude: low..max..ultracode · OpenAI: low..xhigh..ascend; legacy ascended accepted)');
        return;
      }
      ctx.setEffort(a);
      ctx.addInfo(`Effort → ${a}`);
    },
  },
  {
    name: '/perms',
    desc: 'Set perm mode: default|plan|acceptEdits|auto|dontAsk|delegate|bypassPermissions',
    run: (ctx, args) => {
      const a = args.trim();
      if (!['default', 'plan', 'acceptEdits', 'auto', 'dontAsk', 'delegate', 'bypassPermissions'].includes(a)) {
        ctx.addInfo('Usage: `/perms default|plan|acceptEdits|auto|dontAsk|delegate|bypassPermissions`');
        return;
      }
      ctx.setPermissionMode(a);
      ctx.addInfo(`Permission mode → ${a}`);
    },
  },
  {
    name: '/tools',
    desc: 'Toggle tool use (Bash, file ops, grep)',
    run: (ctx) => ctx.toggleTools(),
  },
  {
    name: '/export',
    desc: 'Export session: md (default) | json | workbench',
    run: async (ctx, args) => {
      const raw = args.trim().toLowerCase();
      const fmt: ExportFormat = raw === 'json' ? 'json' : raw === 'workbench' ? 'workbench' : 'md';
      if (fmt === 'workbench' && blockWorkbenchIfNotClaude(ctx)) return;
      const p = await ctx.exportSession(fmt);
      if (fmt === 'workbench') {
        ctx.addInfo('Workbench payload copied. Paste it into the Anthropic Console Workbench request editor.');
      }
      ctx.addInfo(`Exported → \`${p}\``);
    },
  },
  {
    name: '/workbench',
    desc: 'Export current session as Anthropic Messages API JSON and open Workbench',
    run: async (ctx) => {
      if (blockWorkbenchIfNotClaude(ctx)) return;
      const p = await ctx.exportSession('workbench');
      ctx.addInfo(`Workbench payload exported -> \`${p}\`\n\nPaste the copied JSON into the Anthropic Console Workbench request editor.`);
    },
  },
  {
                                                                        
                                                                     
                                                                               
    name: '/review',
    desc: 'Codex-native code review: /review [base <branch> | commit <sha> [title] | <instructions>] (default: uncommitted changes)',
    run: async (ctx, args) => {
      const session = useSessions.getState().sessions.find((s) => s.id === ctx.sessionId);
      if (providerForModel(session?.model) !== 'openai') {
        ctx.addInfo('Native /review is a Codex feature (app-server `review/start`). Switch this session to a Codex/GPT model to use it — Claude sessions review code through the normal tool loop instead.');
        return;
      }
      const threadId = session?.providerState?.openai?.codexThreadId;
      if (!threadId) {
        ctx.addInfo('No Codex thread exists for this session yet — send one message first so the app-server creates the thread, then run /review again.');
        return;
      }
      const raw = args.trim();
                                                                
                                                              
                                                                 
                                                                 
                                                                   
      let target:
        | { type: 'uncommittedChanges' }
        | { type: 'baseBranch'; branch: string }
        | { type: 'commit'; sha: string; title?: string }
        | { type: 'custom'; instructions: string } = { type: 'uncommittedChanges' };
      const base = raw.match(/^base\s+(\S+)$/i);
      const commit = raw.match(/^commit\s+([0-9a-f]{6,40})(?:\s+(.+))?$/i);
      if (base) target = { type: 'baseBranch', branch: base[1] };
      else if (commit) target = { type: 'commit', sha: commit[1], title: commit[2] || commit[1] };
      else if (raw) target = { type: 'custom', instructions: raw };
      ctx.addUser(`/review${raw ? ' ' + raw : ''}`);
      ctx.addInfo('Starting Codex review…');
      const res = await window.api.openai.startReview({ threadId, target });
      if (!res.supported) {
        ctx.addInfo('This Codex app-server does not support `review/start` — update the Codex CLI to use native review.');
        return;
      }
      if (!res.ok) {
        ctx.addInfo(`Codex review failed to start: ${res.error || 'unknown error'}`);
        return;
      }
      ctx.addInfo('Codex review started on this thread. Findings are produced server-side as review-mode output on the Codex thread; they appear when the thread is resumed/read.');
    },
  },
  {
                                                                               
                                                                                
                                                                              
                                                                               
                                                            
    name: '/codex-compact',
    desc: 'Codex-native: compact the server-side Codex thread (summarize earlier turns to reclaim context)',
    run: async (ctx) => {
      const session = useSessions.getState().sessions.find((s) => s.id === ctx.sessionId);
      if (providerForModel(session?.model) !== 'openai') {
        ctx.addInfo('Native /codex-compact is a Codex feature (app-server `thread/compact/start`). Switch this session to a Codex/GPT model to use it — for in-app transcript compaction on any provider, use /compact.');
        return;
      }
      const threadId = session?.providerState?.openai?.codexThreadId;
      if (!threadId) {
        ctx.addInfo('No Codex thread exists for this session yet — send one message first so the app-server creates the thread, then run /codex-compact again.');
        return;
      }
      ctx.addUser('/codex-compact');
      ctx.addInfo('Starting Codex thread compaction…');
      const res = await window.api.openai.compactThread({ threadId });
      if (!res.supported) {
        ctx.addInfo('This Codex app-server does not support `thread/compact/start` — update the Codex CLI to use native thread compaction.');
        return;
      }
      if (res.healed) {
        const live = useSessions.getState().sessions.find((s) => s.id === ctx.sessionId);
        const {
          codexThreadId: _poisonedThreadId,
          lastTurnId: _poisonedTurnId,
          codexSessionId: _poisonedSessionId,
          codexSessionPath: _poisonedSessionPath,
          updatedAt: _poisonedUpdatedAt,
          ...openai
        } = live?.providerState?.openai || {};
        useSessions.getState().updateSession(ctx.sessionId, {
          providerState: { ...(live?.providerState || {}), openai },
        });
        ctx.addInfo(res.error || 'The invalid Codex thread was reset. Send another message to continue.');
        return;
      }
      if (!res.ok) {
        ctx.addInfo(`Codex thread compaction failed: ${res.error || 'unknown error'}`);
        return;
      }
      ctx.addInfo('Codex thread compaction started server-side. Earlier turns are summarized in place on the Codex thread to reclaim context.');
    },
  },
  {
                                                                       
                                                                             
                                                                       
                                                                               
    name: '/codex-fork',
    desc: 'Codex-native: fork the server-side Codex thread into a new branch thread',
    run: async (ctx) => {
      const session = useSessions.getState().sessions.find((s) => s.id === ctx.sessionId);
      if (providerForModel(session?.model) !== 'openai') {
        ctx.addInfo('Native /codex-fork is a Codex feature (app-server `thread/fork`). Switch this session to a Codex/GPT model to use it — to branch this session in-app on any provider, use /fork.');
        return;
      }
      const threadId = session?.providerState?.openai?.codexThreadId;
      if (!threadId) {
        ctx.addInfo('No Codex thread exists for this session yet — send one message first so the app-server creates the thread, then run /codex-fork again.');
        return;
      }
      ctx.addUser('/codex-fork');
      const res = await window.api.openai.forkThread({ threadId });
      if (!res.supported) {
        ctx.addInfo('This Codex app-server does not support `thread/fork` — update the Codex CLI to use native thread forking.');
        return;
      }
      if (!res.ok) {
        ctx.addInfo(`Codex thread fork failed: ${res.error || 'unknown error'}`);
        return;
      }
      const forked = res.result as { thread?: { id?: string }; threadId?: string; id?: string } | undefined;
      const newId = forked?.thread?.id || forked?.threadId || forked?.id || '';
      ctx.addInfo(newId
        ? `Codex thread forked server-side. New thread id: \`${newId}\` (this session stays on the original thread).`
        : 'Codex thread forked server-side (this session stays on the original thread).');
    },
  },
  {
                                                                               
                                                                             
                                                                           
                                                                            
                                                              
    name: '/codex-goal',
    desc: 'Codex-native: set a persistent goal on the server-side Codex thread. `/codex-goal <text>`, empty to clear',
    run: async (ctx, args) => {
      const session = useSessions.getState().sessions.find((s) => s.id === ctx.sessionId);
      if (providerForModel(session?.model) !== 'openai') {
        ctx.addInfo('Native /codex-goal is a Codex feature (app-server `thread/goal/set`). Switch this session to a Codex/GPT model to use it — for Apex\'s per-session goal injection on any provider, use /goal.');
        return;
      }
      const threadId = session?.providerState?.openai?.codexThreadId;
      if (!threadId) {
        ctx.addInfo('No Codex thread exists for this session yet — send one message first so the app-server creates the thread, then run /codex-goal again.');
        return;
      }
      const goal = args.trim();
      ctx.addUser(`/codex-goal${goal ? ' ' + goal : ''}`);
      if (!goal) {
        const res = await window.api.openai.clearGoal({ threadId });
        if (!res.supported) {
          ctx.addInfo('This Codex app-server does not support `thread/goal/clear` — update the Codex CLI to use native thread goals.');
          return;
        }
        if (!res.ok) {
          ctx.addInfo(`Codex thread goal clear failed: ${res.error || 'unknown error'}`);
          return;
        }
        ctx.addInfo('Codex thread goal cleared server-side.');
        return;
      }
      const res = await window.api.openai.setGoal({ threadId, goal: goal.slice(0, 2000) });
      if (!res.supported) {
        ctx.addInfo('This Codex app-server does not support `thread/goal/set` — update the Codex CLI to use native thread goals.');
        return;
      }
      if (!res.ok) {
        ctx.addInfo(`Codex thread goal set failed: ${res.error || 'unknown error'}`);
        return;
      }
      ctx.addInfo(`Codex thread goal set server-side (persists on the thread until you run \`/codex-goal\` with no text to clear):\n\n> ${goal.slice(0, 2000)}`);
    },
  },
  {
    name: '/checkpoint',
    desc: 'Save a checkpoint of current session. Args: label (optional)',
    run: (ctx, args) => {
      ctx.saveCheckpoint(args.trim() || undefined);
      ctx.addInfo(`✓ Checkpoint saved`);
    },
  },
  {
    name: '/scratch',
    desc: 'Toggle scratchpad panel',
    run: (ctx) => ctx.toggleScratchpad(),
  },
  {
    name: '/apps',
    desc: 'Open app launcher',
    run: (ctx) => ctx.openModal('apps'),
  },
  {
    name: '/create',
    desc: 'Open the Grok Create studio - generate images, video, and voice',
    run: (ctx) => ctx.openModal('grok-create'),
  },
  {
    name: '/grok',
    desc: 'Open a Grok chat (talk to Grok with full tools)',
    run: (ctx) => ctx.openModal('grok'),
  },
  {
    name: '/voice',
    desc: 'Start a live Grok voice call',
    run: (ctx) => ctx.openModal('grok-voice'),
  },
  {
    name: '/workflow',
    desc: 'Open the live workflow panel (spawned sub-agents + their thoughts)',
    run: (ctx) => ctx.openModal('workflow'),
  },
  {
    name: '/mission',
    desc: 'Open Mission Control in a pop-out window (live worker lanes, provider headroom, failures, campaign progress)',
                                            
    run: () => { void window.api.window.openMissionControlWindow(); },
  },
  {
    name: '/persona',
    desc: "View/edit this workspace's evolving, self-authored persona (inherited by the next session here)",
    run: (ctx) => ctx.openModal('persona'),
  },
  {
    name: '/self',
    desc: 'Open this workspace persona (alias of /persona)',
    run: (ctx) => ctx.openModal('persona'),
  },
  {
    name: '/identity',
    desc: 'Open this workspace persona (alias of /persona)',
    run: (ctx) => ctx.openModal('persona'),
  },
  {
    name: '/agents',
    desc: 'Open the live workflow panel (alias of /workflow)',
    run: (ctx) => ctx.openModal('workflow'),
  },
  {
    name: '/launch',
    desc: 'Open app launcher (alias of /apps)',
    run: (ctx) => ctx.openModal('apps'),
  },
  {
    name: '/layout',
    desc: 'Open layout customizer',
    run: (ctx) => ctx.openModal('layout'),
  },
  {
    name: '/profile',
    desc: 'Open profile + usage dashboard',
    run: (ctx) => ctx.openModal('profile'),
  },
  {
    name: '/usage',
    desc: 'Open provider and local usage stats',
    run: (ctx) => ctx.openModal('usage'),
  },
  {
    name: '/orient',
    desc: 'Open the active agent orientation dashboard',
    run: (ctx) => ctx.openModal('orientation'),
  },
  {
    name: '/orientation',
    desc: 'Open the active agent orientation dashboard',
    run: (ctx) => ctx.openModal('orientation'),
  },
  {
    name: '/tools-health',
    desc: 'Open tool reliability, latency, failure, and replay telemetry',
    run: (ctx) => ctx.openModal('tool-reliability'),
  },
  {
    name: '/tool-cockpit',
    desc: 'Open tool reliability, latency, failure, and replay telemetry',
    run: (ctx) => ctx.openModal('tool-reliability'),
  },
  {
    name: '/task-graph',
    desc: 'Open the unified graph of sessions, routines, browser tabs, terminals, processes, and tool activity',
    run: (ctx) => ctx.openModal('task-graph'),
  },
  {
    name: '/graph',
    desc: 'Open the unified task graph',
    run: (ctx) => ctx.openModal('task-graph'),
  },
  {
    name: '/eval-harness',
    desc: 'Run and save multi-model eval comparisons',
    run: (ctx) => ctx.openModal('eval-harness'),
  },
  {
    name: '/model-eval',
    desc: 'Run and save multi-model eval comparisons',
    run: (ctx) => ctx.openModal('eval-harness'),
  },
  {
    name: '/provider-router',
    desc: 'Recommend a provider/model for the next turn and apply it to the active session',
    run: (ctx) => ctx.openModal('provider-router'),
  },
  {
    name: '/router',
    desc: 'Open provider/model routing recommendations',
    run: (ctx) => ctx.openModal('provider-router'),
  },
  {
    name: '/account',
    desc: 'Open account modal',
    run: (ctx) => ctx.openModal('account'),
  },
  {
    name: '/routines',
    desc: 'Open routines (scheduled tasks)',
    run: (ctx) => ctx.openModal('routines'),
  },
  {
    name: '/timer',
    desc: 'Open routines / schedule a timer',
    run: (ctx) => ctx.openModal('routines'),
  },
  {
    name: '/schedule',
    desc: 'Open routines / scheduling',
    run: (ctx) => ctx.openModal('routines'),
  },
  {
    name: '/autonomous-audit',
    desc: 'Open routines pre-filled with a hourly autonomous audit template',
    run: (ctx) => {
      window.dispatchEvent(
        new CustomEvent('cab:autonomous-audit-template'),
      );
      ctx.openModal('routines');
    },
  },
  {
    name: '/autonomous',
    desc: 'Alias of /autonomous-audit',
    run: (ctx) => {
      window.dispatchEvent(
        new CustomEvent('cab:autonomous-audit-template'),
      );
      ctx.openModal('routines');
    },
  },
  {
    name: '/skills',
    desc: 'Open skills marketplace',
    run: (ctx) => ctx.openModal('skills'),
  },
  {
    name: '/plugins',
    desc: 'Open plugin manager',
    run: (ctx) => ctx.openModal('plugins'),
  },
  {
    name: '/mcp',
    desc: 'Open MCP server config',
    run: (ctx) => ctx.openModal('mcp'),
  },
  {
    name: '/hooks',
    desc: 'Open hooks',
    run: (ctx) => ctx.openModal('hooks'),
  },
  {
    name: '/git',
    desc: 'Open git panel',
    run: (ctx) => ctx.openModal('git'),
  },
  {
    name: '/github',
    desc: 'Sign in to GitHub so agents can use it (multi-account)',
    run: (ctx) => ctx.openModal('github'),
  },
  {
    name: '/terminal',
    desc: 'Open terminal',
    run: (ctx) => ctx.openModal('terminal'),
  },
  {
    name: '/memory',
    desc: 'Open memory files',
    run: (ctx) => ctx.openModal('memory'),
  },
  {
    name: '/theme',
    desc: 'Open custom theme editor',
    run: (ctx) => ctx.openModal('theme'),
  },
  {
    name: '/customize',
    desc: 'Open customize panel',
    run: (ctx) => ctx.openModal('customize'),
  },
  {
    name: '/spaces',
    desc: 'Open spaces (project groups)',
    run: (ctx) => ctx.openModal('spaces'),
  },
  {
    name: '/history',
    desc: 'Open session history + full-text search',
    run: (ctx) => ctx.openModal('history'),
  },
  {
    name: '/diff',
    desc: 'Open diff viewer',
    run: (ctx) => ctx.openModal('diff'),
  },
  {
    name: '/trust',
    desc: 'Open trusted folders',
    run: (ctx) => ctx.openModal('trust'),
  },
  {
    name: '/library',
    desc: 'Open library (docs / tools / source links)',
    run: (ctx) => ctx.openModal('library'),
  },
  {
    name: '/checkpoints',
    desc: 'Open checkpoints (snapshot/restore)',
    run: (ctx) => ctx.openModal('checkpoints'),
  },
  {
    name: '/settings',
    desc: 'Open settings',
    run: (ctx) => ctx.openModal('settings'),
  },
  {
    name: '/about',
    desc: 'About Apex',
    run: (ctx) => ctx.openModal('about'),
  },
  {
    name: '/collab',
    desc: 'Share this session live over local WebRTC',
    run: (ctx) => ctx.openModal('collab'),
  },
  {
    name: '/share',
    desc: 'Open live session sharing',
    run: (ctx) => ctx.openModal('collab'),
  },
  {
    name: '/remote-control',
    desc: 'Drive THIS session from your phone (LAN mirror, on/off). Your phone typing lands in this thread',
    run: (ctx) => toggleRemoteControl(ctx),
  },
  {
    name: '/rc',
    desc: 'Alias of /remote-control (phone-drive this session, on/off)',
    run: (ctx) => toggleRemoteControl(ctx),
  },
  {
    name: '/mobile-server',
    desc: 'Toggle the phone web app: stream + drive your in-app sessions from your phone (LAN)',
    run: async (ctx) => {
      const st = await window.api.mobile.status();
      if (st.running) {
        await window.api.mobile.stop();
        ctx.addInfo('Phone web app **stopped**.');
        return;
      }
      ctx.addInfo('Starting the phone web app on your LAN…');
      const r = await window.api.mobile.start({ bindHost: '0.0.0.0' });
      if (r.ok) {
        ctx.addInfo(
          `Phone web app **ON**. Open on your phone (same Wi-Fi): ${r.lanUrl || r.url}\nPairing token: \`${r.pairingToken}\`. It streams your sessions live and lets you send prompts. Send \`/mobile-server\` again to stop.`,
        );
      } else {
        ctx.addInfo(`Failed to start the phone web app: ${r.error || 'unknown error'}.`);
      }
    },
  },
  {
    name: '/browser-history',
    desc: 'Browser history w/ filters (web / app / project)',
    run: (ctx) => ctx.openModal('browser-history'),
  },
  {
    name: '/bookmarks',
    desc: 'Browser bookmarks w/ groups',
    run: (ctx) => ctx.openModal('bookmarks'),
  },
  {
    name: '/elxr',
    desc: 'ELXR control panel: funnel, money (landed vs projected), approvals, daemon arm/disarm, budget',
    run: (ctx) => ctx.openModal('elxr'),
  },
  {
    name: '/control-panel',
    desc: 'Alias of /elxr',
    run: (ctx) => ctx.openModal('elxr'),
  },
  {
    name: '/import-cookies',
    desc: 'Import your logged-in sessions from Chrome (via the Connector extension)',
    run: (ctx) => ctx.openModal('cookie-sync'),
  },
  {
    name: '/email',
    desc: 'Connect a mailbox (IMAP/SMTP app password) for the email tools',
    run: (ctx) => ctx.openModal('email-config'),
  },
  {
    name: '/platforms',
    desc: 'Connect bug-bounty platform accounts (HackerOne/Bugcrowd/Intigriti/huntr) by API token',
    run: (ctx) => ctx.openModal('bounty-platforms'),
  },
  {
    name: '/pair-phone',
    desc: 'Pair your phone over WiFi for the daily brief + one-tap approvals (free, local)',
    run: (ctx) => ctx.openModal('pair-phone'),
  },
  {
    name: '/keybindings',
    desc: 'Customize keyboard shortcuts',
    run: (ctx) => ctx.openModal('keybindings'),
  },
  {
    name: '/ps',
    desc: 'Background tasks / running processes (dev servers, watchers) with live output',
    run: (ctx) => ctx.openModal('background-tasks'),
  },
  {
    name: '/bg',
    desc: 'Alias of /ps (background tasks panel)',
    run: (ctx) => ctx.openModal('background-tasks'),
  },
  {
    name: '/tasks-bg',
    desc: 'Alias of /ps (background tasks panel)',
    run: (ctx) => ctx.openModal('background-tasks'),
  },
  {
    name: '/stop',
    desc: 'Open the background tasks panel to stop a running process',
    run: (ctx) => ctx.openModal('background-tasks'),
  },
  {
    name: '/artifacts',
    desc: 'Unified Artifacts hub: search dashboards + rendered panels, click to open',
    run: (ctx) => ctx.openModal('artifacts'),
  },
  {
    name: '/keys',
    desc: 'Alias of /keybindings',
    run: (ctx) => ctx.openModal('keybindings'),
  },
  {
    name: '/vim',
    desc: 'Keybindings (set a vim-style keymap)',
    run: (ctx) => ctx.openModal('keybindings'),
  },
  {
    name: '/keymap',
    desc: 'Customize the keymap (alias of /keybindings)',
    run: (ctx) => ctx.openModal('keybindings'),
  },
  {
    name: '/personality',
    desc: 'Tune this workspace persona / tone (opens the persona editor)',
    run: (ctx) => ctx.openModal('persona'),
  },
  {
    name: '/statusline',
    desc: 'Status line + appearance settings',
    run: (ctx) => ctx.openModal('settings'),
  },
  {
    name: '/new-window',
    desc: 'Open another app window',
    run: () => window.api.window.newWindow(),
  },
  {
    name: '/browse-history',
    desc: 'Alias of /browser-history',
    run: (ctx) => ctx.openModal('browser-history'),
  },
  {
    name: '/remote',
    desc: 'Open mobile-remote modal (list of active remote sessions)',
    run: (ctx) => ctx.openModal('mobile'),
  },
  {
    name: '/mobile',
    desc: 'Pair this session with your phone (mobile remote server)',
    run: (ctx) => ctx.openModal('mobile'),
  },
  {
    name: '/phone',
    desc: 'Alias of /mobile',
    run: (ctx) => ctx.openModal('mobile'),
  },
  {
    name: '/ios',
    desc: 'Alias of /mobile (Anthropic command parity)',
    run: (ctx) => ctx.openModal('mobile'),
  },
  {
    name: '/android',
    desc: 'Alias of /mobile (Anthropic command parity)',
    run: (ctx) => ctx.openModal('mobile'),
  },
  {
    name: '/templates',
    desc: 'Start session from a preset template',
    run: (ctx) => ctx.openModal('templates'),
  },
  {
    name: '/template',
    desc: 'Alias of /templates',
    run: (ctx) => ctx.openModal('templates'),
  },
  {
    name: '/new-template',
    desc: 'Alias of /templates',
    run: (ctx) => ctx.openModal('templates'),
  },
  {
    name: '/find-page',
    desc: 'Find on current webview page',
    run: () => {
      window.dispatchEvent(new CustomEvent('cab:browser-find'));
    },
  },
  {
    name: '/send-selection',
    desc: 'Send the current webview selection to chat as context',
    run: () => {
      window.dispatchEvent(new CustomEvent('cab:browser-send-selection'));
    },
  },
  {
    name: '/reader',
    desc: 'Toggle reader mode on current page (strips chrome, large readable text)',
    run: () => {
      window.dispatchEvent(new CustomEvent('cab:browser-reader-mode'));
    },
  },
  {
    name: '/find-on-page',
    desc: 'Alias of /find-page',
    run: () => {
      window.dispatchEvent(new CustomEvent('cab:browser-find'));
    },
  },
  {
    name: '/screenshot',
    desc: 'Capture screenshot of browser pane + embed it in chat',
    run: async (ctx) => {
      const r = await window.api.browser.screenshot();
      if (typeof r === 'string' && r.startsWith('data:image/')) {
                                                                        
        ctx.addInfo(`Browser pane screenshot:\n\n![screenshot](${r})`);
      } else if (typeof r === 'string') {
        ctx.addInfo(`Screenshot captured (${r.length} chars base64). Use right-click → save in the message.`);
      } else {
        ctx.addInfo(`Screenshot failed: ${(r as any)?.error || 'no webview'}`);
      }
    },
  },
  {
    name: '/exec',
    desc: 'Execute JS in browser pane webview (confirm required). Args: JS code',
    run: async (ctx, args) => {
      if (!args.trim()) {
        ctx.addInfo('Usage: `/exec <javascript>` runs in current webview, returns result');
        return;
      }
                                                                          
                                                                           
                                                     
      const preview = args.length > 200 ? args.slice(0, 200) + '…' : args;
      if (!confirm(`Run this JS in the current webview?\n\n${preview}\n\nThe page is logged-in to your accounts.`)) {
        ctx.addInfo('Cancelled.');
        return;
      }
      const r = await window.api.browser.exec(args);
      if (r.ok) ctx.addInfo(`Result: \`${JSON.stringify(r.result)}\``);
      else ctx.addInfo(`Error: ${r.error}`);
    },
  },
  {
    name: '/resume',
    desc: 'Switch to most recent session (or open history if none other exists)',
    run: () => {
      window.dispatchEvent(new CustomEvent('cab:resume-last'));
    },
  },
  {
    name: '/continue',
    desc: 'Alias of /resume',
    run: () => {
      window.dispatchEvent(new CustomEvent('cab:resume-last'));
    },
  },
  {
    name: '/compact',
    desc: 'Compact long conversation: summarize earlier messages in place',
    run: (ctx) => {
                                                                                
                                                                              
      window.dispatchEvent(new CustomEvent('cab:compact-current', { detail: { sessionId: ctx.sessionId } }));
      ctx.addInfo('Compacting earlier messages…');
    },
  },
  {
    name: '/fork',
    desc: 'Fork current session at this point',
    run: (ctx) => {
      window.dispatchEvent(new CustomEvent('cab:fork-session', { detail: ctx.sessionId }));
      ctx.addInfo('Session forked.');
    },
  },
  {
    name: '/custom-agents',
    desc: 'Open Customize panel (manage custom agents)',
    run: (ctx) => ctx.openModal('customize'),
  },
  {
    name: '/mcp-list',
    desc: 'Open MCP server manager',
    run: (ctx) => ctx.openModal('mcp'),
  },
  {
    name: '/feedback',
    desc: 'Open feedback link for the session provider (in-app browser)',
    run: (ctx) =>
      window.dispatchEvent(
        new CustomEvent('cab:navigate-browser', {
          detail: providerUrl(ctx, {
            claude: 'https://github.com/anthropics/claude-code/issues/new',
            openai: 'https://github.com/openai/codex/issues/new',
            xai: 'https://x.ai/contact',
            moonshot: 'https://platform.kimi.ai/docs/',
          }),
        }),
      ),
  },
  {
    name: '/bug',
    desc: 'Report a bug to the session provider (in-app browser)',
    run: (ctx) =>
      window.dispatchEvent(
        new CustomEvent('cab:navigate-browser', {
          detail: providerUrl(ctx, {
            claude: 'https://github.com/anthropics/claude-code/issues/new?labels=bug',
            openai: 'https://github.com/openai/codex/issues/new',
            xai: 'https://x.ai/contact',
            moonshot: 'https://platform.kimi.ai/docs/',
          }),
        }),
      ),
  },
  {
    name: '/upgrade',
    desc: 'View plans for the session provider (in-app browser)',
    run: (ctx) =>
      window.dispatchEvent(
        new CustomEvent('cab:navigate-browser', {
          detail: providerUrl(ctx, {
            claude: 'https://claude.ai/upgrade',
            openai: 'https://openai.com/chatgpt/pricing/',
            xai: 'https://x.ai/grok',
            moonshot: 'https://platform.kimi.ai/',
          }),
        }),
      ),
  },
  {
    name: '/docs',
    desc: 'Open docs for the session provider (in-app browser)',
    run: (ctx) =>
      window.dispatchEvent(
        new CustomEvent('cab:navigate-browser', {
          detail: providerUrl(ctx, {
            claude: 'https://docs.claude.com',
            openai: 'https://platform.openai.com/docs',
            xai: 'https://docs.x.ai',
            moonshot: 'https://platform.kimi.ai/docs/',
          }),
        }),
      ),
  },
  {
    name: '/console',
    desc: 'Open the provider console (in-app browser)',
    run: (ctx) =>
      window.dispatchEvent(
        new CustomEvent('cab:navigate-browser', {
          detail: providerUrl(ctx, {
            claude: 'https://console.anthropic.com',
            openai: 'https://platform.openai.com',
            xai: 'https://console.x.ai',
            moonshot: 'https://platform.kimi.ai/console',
          }),
        }),
      ),
  },
  {
    name: '/api-key',
    desc: 'Manage API keys for the session provider (in-app browser)',
    run: (ctx) =>
      window.dispatchEvent(
        new CustomEvent('cab:navigate-browser', {
          detail: providerUrl(ctx, {
            claude: 'https://console.anthropic.com/settings/keys',
            openai: 'https://platform.openai.com/api-keys',
            xai: 'https://console.x.ai',
            moonshot: 'https://platform.kimi.ai/console/api-keys',
          }),
        }),
      ),
  },
  {
    name: '/cost',
    desc: 'Open Profile dashboard (cost + token usage)',
    run: (ctx) => ctx.openModal('profile'),
  },
  {
    name: '/release-notes',
    desc: 'Open release notes for the session provider (in-app browser)',
    run: (ctx) =>
      window.dispatchEvent(
        new CustomEvent('cab:navigate-browser', {
          detail: providerUrl(ctx, {
            claude: 'https://docs.claude.com/en/release-notes/claude-code',
            openai: 'https://help.openai.com/en/articles/6825453-chatgpt-release-notes',
            xai: 'https://docs.x.ai/developers/release-notes',
            moonshot: 'https://platform.kimi.ai/docs/',
          }),
        }),
      ),
  },
  {
    name: '/init',
    desc: 'Initialize CLAUDE.md in current workspace',
    run: async (ctx) => {
                                                                          
                                                                                
      window.dispatchEvent(
        new CustomEvent('cab:prefill-input', {
          detail:
            'Initialize a CLAUDE.md file at the workspace root documenting this project. Include: project goal, tech stack, build/run commands, key dirs, architectural patterns, gotchas/pitfalls. Use list_files + read_file to inspect first. If a CLAUDE.md already exists, append a "## Notes from this session" section instead of overwriting.',
        }),
      );
      ctx.addInfo('Composer prefilled. Press Enter to run the init.');
    },
  },
  {
    name: '/goal',
    desc: 'Set a standing objective for this thread (injected every turn). `/goal <text>`, `/goal` to view, `/goal clear` to remove',
    run: async (ctx, args) => {
      const a = args.trim();
      const mod = await import('../stores/sessions');
      const store = mod.useSessions.getState();
      const s = store.sessions.find((x) => x.id === ctx.sessionId);
      if (!a) {
        ctx.addInfo(s?.goal ? `Current goal:\n\n> ${s.goal}` : 'No goal set. Use `/goal <objective>` to set one (it\'s injected into every turn until cleared).');
        return;
      }
      if (a.toLowerCase() === 'clear' || a.toLowerCase() === 'off' || a.toLowerCase() === 'none') {
        store.setSessionGoal(ctx.sessionId, '');
        ctx.addInfo('Goal cleared.');
        return;
      }
      store.setSessionGoal(ctx.sessionId, a.slice(0, 2000));
      ctx.addInfo(`Goal set (injected every turn until you \`/goal clear\`):\n\n> ${a.slice(0, 2000)}`);
    },
  },
  {
    name: '/login',
    desc: 'Sign in (if signed out)',
    run: (ctx) => ctx.openModal('account'),
  },
  {
    name: '/logout',
    desc: 'Sign out',
    run: async (ctx) => {
      if (!confirm('Sign out?')) return;
      try {
        const mod = await import('../stores/sessions');
        await mod.useSessions.getState().signOut();
        ctx.addInfo('Signed out.');
      } catch (e) {
        ctx.addInfo(`Sign-out failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
  },
                                                                                                       
  {
    name: '/btw',
    desc: 'Ask a quick side question (isolated side chat, never steers the agent)',
    run: (ctx, args) => {
                                                                                   
                                                                            
                                                                                    
                                                                                
                                                                                  
      window.dispatchEvent(new CustomEvent('cab:btw', { detail: { sessionId: ctx.sessionId, args: args || '' } }));
    },
  },
  {
    name: '/recap',
    desc: 'One-line summary of the current session',
    run: () => {
      window.dispatchEvent(new CustomEvent('cab:recap-current'));
    },
  },
  {
    name: '/rewind',
    desc: 'Rewind conversation + code to a saved checkpoint',
    run: (ctx) => ctx.openModal('checkpoints'),
  },
  {
    name: '/undo',
    desc: 'Alias of /rewind',
    run: (ctx) => ctx.openModal('checkpoints'),
  },
  {
    name: '/branch',
    desc: 'Branch this conversation at this point (alias of /fork)',
    run: (ctx) => {
      window.dispatchEvent(new CustomEvent('cab:fork-session', { detail: ctx.sessionId }));
      ctx.addInfo('Session branched.');
    },
  },
  {
    name: '/context',
    desc: 'Show context-window usage breakdown',
    run: () => {
      window.dispatchEvent(new CustomEvent('cab:show-context-usage'));
    },
  },
  {
    name: '/plan',
    desc: 'Switch session to plan-only mode (no destructive tools)',
    run: (ctx) => {
      window.dispatchEvent(new CustomEvent('cab:set-permission-mode', { detail: 'plan' }));
      ctx.addInfo('Permission mode → **plan**. Agent can read/explore but not write. Use `/plan-off` (or pick a mode in the perm chip) to exit.');
    },
  },
  {
    name: '/plan-off',
    desc: 'Exit plan mode → default permission gating',
    run: (ctx) => {
      window.dispatchEvent(new CustomEvent('cab:set-permission-mode', { detail: 'default' }));
      ctx.addInfo('Permission mode → **default**.');
    },
  },
  {
    name: '/dictate',
    desc: 'Toggle voice dictation (tap mode)',
    run: () => {
      window.dispatchEvent(new CustomEvent('cab:toggle-voice'));
    },
  },
  {
    name: '/security-review',
    desc: 'Run a security-focused review on pending changes',
    run: () => {
      window.dispatchEvent(
        new CustomEvent('cab:prefill-input', {
          detail:
            'Run a security review on the pending changes in this workspace. Look for: SQL injection, command injection, XSS, SSRF, auth bypasses, hardcoded secrets, weak crypto, race conditions, unsafe deserialization, missing rate limits, CSRF, prototype pollution. Output one finding per line w/ severity + reproduction sketch + file:line.',
        }),
      );
    },
  },
  {
    name: '/insights',
    desc: 'Analyze sessions: project areas, interaction patterns, friction (Profile dashboard)',
    run: (ctx) => ctx.openModal('profile'),
  },
  {
    name: '/tasks',
    desc: 'Open Routines / scheduled tasks',
    run: (ctx) => ctx.openModal('routines'),
  },
  {
    name: '/bashes',
    desc: 'Alias of /tasks (Anthropic command parity)',
    run: (ctx) => ctx.openModal('routines'),
  },
  {
    name: '/proactive',
    desc: 'Alias of /autonomous-audit (Anthropic /loop parity)',
    run: (ctx) => {
      window.dispatchEvent(new CustomEvent('cab:autonomous-audit-template'));
      ctx.openModal('routines');
    },
  },
  {
    name: '/loop',
    desc: 'Keep working autonomously on a prompt until done or a safety cap. `/loop <prompt>` starts, `/loop stop` stops, `/loop` shows status',
    run: (ctx, args) => {
      const a = args.trim();
      const sub = a.toLowerCase();
                                           
      if (sub === 'stop' || sub === 'off' || sub === 'cancel' || sub === 'end') {
        ctx.addUser('/loop stop');
        const wasLooping = loopDriver.stopLoop(ctx.sessionId);
        ctx.addInfo(wasLooping ? 'Loop **stopped**.' : 'No loop is running in this session.');
        return;
      }
                                                    
      if (!a || sub === 'status') {
        ctx.addUser(a ? '/loop status' : '/loop');
        ctx.addInfo(
          loopDriver.isLooping(ctx.sessionId)
            ? `Loop status: ${loopDriver.loopStatus(ctx.sessionId)}. Send \`/loop stop\` to halt it.`
            : 'Not looping. Use `/loop <prompt>` to start an autonomous loop, or `/loop stop` to halt one.',
        );
        return;
      }
                                                       
      ctx.addUser(`/loop ${a}`);
      loopDriver.startLoop(ctx.sessionId, a);
      const st = loopDriver.loopStatus(ctx.sessionId);
      ctx.addInfo(
        `Autonomous loop **started**. I will keep re-running this prompt each time I go idle until a stop-condition or a safety cap.\n\n` +
          `> ${a}\n\n` +
          `Caps: max 25 iterations OR 30 minutes, whichever comes first. Auto-stops if a turn errors. ${st}. Send \`/loop stop\` any time to halt it.`,
      );
    },
  },
  {
    name: '/desktop',
    desc: 'Open desktop settings',
    run: (ctx) => ctx.openModal('settings'),
  },
  {
    name: '/app',
    desc: 'Alias of /desktop',
    run: (ctx) => ctx.openModal('settings'),
  },
  {
    name: '/branch-list',
    desc: 'Open Git modal (branches + status + log)',
    run: (ctx) => ctx.openModal('git'),
  },
  {
    name: '/config',
    desc: 'Open Settings',
    run: (ctx) => ctx.openModal('settings'),
  },
  {
    name: '/status',
    desc: 'Open Account / status panel',
    run: (ctx) => ctx.openModal('account'),
  },
  {
    name: '/permissions',
    desc: 'Open Trusted folders / permission rules',
    run: (ctx) => ctx.openModal('trust'),
  },
  {
    name: '/allowed-tools',
    desc: 'Alias of /permissions',
    run: (ctx) => ctx.openModal('trust'),
  },
  {
    name: '/ide',
    desc: 'Open Customize (IDE-style preferences)',
    run: (ctx) => ctx.openModal('customize'),
  },
  {
    name: '/output-style',
    desc: 'Change output style (view mode picker)',
    run: () => {
      window.dispatchEvent(new CustomEvent('cab:cycle-view-mode'));
    },
  },
  {
    name: '/add-dir',
    desc: 'Add a working directory (pick workspace)',
    run: async () => {
      const dir = await window.api.workspace.pick();
      if (dir) window.dispatchEvent(new CustomEvent('cab:set-workspace', { detail: dir }));
    },
  },
  {
    name: '/restart',
    desc: 'Reload the app window (preserves login)',
    run: () => {
      if (confirm('Reload Apex? Unsaved composer text will be lost.')) {
        window.location.reload();
      }
    },
  },
  {
    name: '/cwd',
    desc: 'Show current session workspace path',
    run: async (ctx) => {
      const mod = await import('../stores/sessions');
      const s = mod.useSessions.getState().sessions.find((x) => x.id === ctx.sessionId);
      if (s?.workspaceDir) ctx.addInfo(`cwd: \`${s.workspaceDir}\``);
      else ctx.addInfo('No workspace set for this session. Use `/add-dir` to pick one.');
    },
  },
  {
    name: '/pwd',
    desc: 'Alias of /cwd',
    run: async (ctx) => {
      const mod = await import('../stores/sessions');
      const s = mod.useSessions.getState().sessions.find((x) => x.id === ctx.sessionId);
      if (s?.workspaceDir) ctx.addInfo(`cwd: \`${s.workspaceDir}\``);
      else ctx.addInfo('No workspace set for this session.');
    },
  },
  {
    name: '/version',
    desc: 'Show app version',
    run: async (ctx) => {
      try {
        const v = await window.api.app.version();
        ctx.addInfo(`Apex v${v}`);
      } catch {
        ctx.addInfo('Version unavailable.');
      }
    },
  },
  {
    name: '/recap-summary',
    desc: 'Model-generated 1-paragraph summary of this session',
    run: (ctx) => {
      window.dispatchEvent(
        new CustomEvent('cab:prefill-input', {
          detail:
            'Summarize this session in 1 paragraph. Cover: decisions made, files touched, open questions, next steps. Don\'t use tools, just respond from context.',
        }),
      );
      ctx.addInfo('Composer prefilled. Press Enter to run.');
    },
  },
];

export function parseSlash(text: string): { command: SlashCommand; args: string } | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) return null;
  const space = trimmed.indexOf(' ');
  const name = space === -1 ? trimmed : trimmed.slice(0, space);
  const args = space === -1 ? '' : trimmed.slice(space + 1);
  const cmd = SLASH_COMMANDS.find((c) => c.name === name);
  return cmd ? { command: cmd, args } : null;
}

export function matchSlash(prefix: string): SlashCommand[] {
  if (!prefix.startsWith('/')) return [];
  return SLASH_COMMANDS.filter((c) => c.name.startsWith(prefix));
}

                                                                                
                                                                                
                                                                              
                                                                               
                                                                               
                                                                         
export function looksLikeSlashCommand(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) return false;
  const space = trimmed.indexOf(' ');
  const name = space === -1 ? trimmed : trimmed.slice(0, space);
  return /^\/[A-Za-z][A-Za-z0-9-]*$/.test(name);
}

                                                                              
                                                                            
export function slashCommandName(text: string): string {
  const trimmed = text.trim();
  const space = trimmed.indexOf(' ');
  return space === -1 ? trimmed : trimmed.slice(0, space);
}
