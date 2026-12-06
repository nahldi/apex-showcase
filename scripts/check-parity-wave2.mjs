                                                                                        
                                                                                  
                                                                                       
                                                                                         
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const main = rd('electron/main.ts');
const preload = rd('electron/preload.ts');
const git = rd('src/components/GitModal.tsx');
const widgets = rd('src/components/AgentWidgets.tsx');
const app = rd('src/App.tsx');
const slash = rd('src/lib/slashCommands.ts');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                 
need(/ipcMain\.handle\('git:worktreeList'/.test(main), '#3: git:worktreeList IPC');
need(/ipcMain\.handle\('git:worktreeAdd'/.test(main) && /Worktree creation is disabled because Git cannot bind the target to an opened canonical directory generation\./.test(main), '#3: worktreeAdd IPC stays wired (fail-closed: canonical path binding cannot cover worktree targets)');
need(/async function resolveDefaultBranchRef/.test(main) && /refs\/remotes\/origin\/HEAD/.test(main), '#3: default-branch resolution');
need(/ipcMain\.handle\('git:worktreeStop'/.test(main) && /worktreeJobs\.get\(String\(jobId\)\)/.test(main), '#3: cancelable add via a job registry');
need(/ipcMain\.handle\('git:worktreeRemove'/.test(main), '#3: worktreeRemove IPC');
need(/Worktree removal is disabled because Git cannot bind the target to an opened canonical directory generation\./.test(main), '#3: worktree mutations never bypass the canonical write boundary');
need(/worktreeAdd: \(cwd: string, opts/.test(preload) && /worktreeStop: \(jobId/.test(preload), '#3: preload worktree bridge');
need(/async function loadWorktrees\(\)/.test(git) && /async function addWorktree\(\)/.test(git) && /function stopWorktree\(\)/.test(git), '#3: GitModal worktree handlers');
need(/MicroLabel>Worktrees<\/MicroLabel>/.test(git) && /New worktree/.test(git), '#3: GitModal Worktrees section + form');

                   
need(/export const useArtifacts = create/.test(rd('src/stores/artifacts.ts')), '#2: artifacts store');
need(/useArtifacts\.getState\(\)\.addPanel\(p\)/.test(widgets), '#2: AgentWidgets records panels to the store');
need(/cab:reshow-panel/.test(widgets) && /cab:reshow-panel/.test(rd('src/components/ArtifactsModal.tsx')), '#2: reshow-panel event dispatched + handled');
need(/export function ArtifactsModal\(/.test(rd('src/components/ArtifactsModal.tsx')), '#2: ArtifactsModal component');
need(/window\.api\.dashboards\s*\n?\s*\.list\(\)|window\.api\.dashboards\.list\(\)/.test(rd('src/components/ArtifactsModal.tsx')), '#2: hub aggregates dashboards');
need(/'artifacts': \(\) => setArtifactsOpen\(true\)/.test(app), '#2: App modal route');
need(/<ArtifactsModal open=\{artifactsOpen\}[\s\S]{0,80}onOpenDashboard=\{openDashboard\}/.test(app), '#2: ArtifactsModal rendered with the dashboard opener');
need(/name: '\/artifacts'/.test(slash) && /ctx\.openModal\('artifacts'\)/.test(slash), '#2: /artifacts slash command');

if (fails.length) {
  console.error('check-parity-wave2: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-parity-wave2: OK');
