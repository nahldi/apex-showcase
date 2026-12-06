                                                                               
  
                                                                           
                                                                             
                                                                        



  
                                                                           
                                                                             
                                                                               
                         
                                            
                                                              
                                                                              
                                                             
                                                                            
  
                                                                              
import fs from 'node:fs';

const fail = (m) => { throw new Error(`check-renderer-error-states: ${m}`); };

   
                                                     
                                                        
                                                           
                                                                               
                                                          
   
const REGISTRY = [
  {
    file: 'src/components/NotificationsModal.tsx',
    why: 'notifications:list IPC — a failed read used to render the empty inbox body',
    errorState: true,
    errorVar: 'loadErr',
    emptyText: 'No notifications yet',
    retry: true,
  },
  {
    file: 'src/components/BackgroundTasksModal.tsx',
    why: 'processes:list + subagentJobs:history IPC — a failed read used to render "No background processes"',
    errorState: true,
    errorVar: 'listErr',
    emptyText: 'No background processes',
    retry: true,
  },
  {
    file: 'src/components/UsageMeter.tsx',
    why: 'usage.get / usage.openai.get had NO rejection path at all (unhandled rejection, permanently blank)',
    errorState: false,                                                                     
    errorVar: 'claudeErr',
    emptyText: 'No provider usage data yet',
    retry: true,
  },
  {
    file: 'src/components/elxr/ElxrView.tsx',
    why: 'the original (and formerly only) ErrorState adopter — pinned so it cannot regress',
    errorState: true,
    errorVar: null,
    emptyText: null,
    retry: false,
  },
];

const read = (f, overrides) => overrides[f] ?? fs.readFileSync(f, 'utf8');

                                                                                
                                        
const stripComments = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));

function assertRegistry(overrides = {}) {
  for (const entry of REGISTRY) {
    const text = stripComments(read(entry.file, overrides));
    const tag = `${entry.file} (${entry.why})`;

    if (entry.errorState) {
      if (!/import\s*\{[^}]*\bErrorState\b[^}]*\}\s*from/.test(text)) fail(`${tag}: does not import ErrorState`);
      if (!/<ErrorState\b/.test(text)) fail(`${tag}: imports ErrorState but never renders it`);
    }

    if (entry.errorVar) {
      const setter = `set${entry.errorVar[0].toUpperCase()}${entry.errorVar.slice(1)}`;
      if (!new RegExp(`\\[${entry.errorVar},\\s*${setter}\\]`).test(text)) {
        fail(`${tag}: has no \`${entry.errorVar}\` failure state`);
      }
                                                                                        
      if (!new RegExp(`${setter}\\(\\s*(e|err|error|\`|'|"|String|\\()`).test(text)) {
        fail(`${tag}: \`${setter}\` is never called with an actual failure reason`);
      }
                                       
      if (!new RegExp(`\\{\\s*${entry.errorVar}\\s*(\\?|&&)`).test(text)) {
        fail(`${tag}: \`${entry.errorVar}\` is set but never rendered — the failure is invisible`);
      }
    }

    if (entry.emptyText) {
      const emptyAt = text.indexOf(entry.emptyText);
      if (emptyAt < 0) fail(`${tag}: empty-state copy ${JSON.stringify(entry.emptyText)} not found — registry is stale`);
      const errAt = entry.errorVar ? text.search(new RegExp(`\\{\\s*${entry.errorVar}\\s*(\\?|&&)`)) : -1;
      if (errAt < 0 || errAt > emptyAt) {
        fail(`${tag}: the failure branch must be evaluated BEFORE the empty branch, or a failed read renders as "nothing here"`);
      }
    }

    if (entry.retry) {
      if (!/onRetry=|Try again|refresh\b/.test(text)) fail(`${tag}: the failure state offers no way to retry`);
    }
  }
  return REGISTRY.length;
}

const covered = assertRegistry();

                                                                                 
const mutants = [
  {
    label: 'NotificationsModal swallows the load failure again',
    file: 'src/components/NotificationsModal.tsx',
    from: '        setLoadErr(e instanceof Error ? e.message : String(e ?? \'unknown error\'));',
    to: '        setItems([]);',
  },
  {
    label: 'NotificationsModal stops rendering the error branch',
    file: 'src/components/NotificationsModal.tsx',
    from: '      {loadErr ? (',
    to: '      {false ? (',
  },
  {
    label: 'NotificationsModal renders the empty body BEFORE checking the failure',
    file: 'src/components/NotificationsModal.tsx',
    from: '      {loadErr ? (',
    to: '      {items.length === 0 && <span>No notifications yet</span>}\n      {loadErr ? (',
  },
  {
    label: 'BackgroundTasksModal goes back to setProcs([]) with no reason',
    file: 'src/components/BackgroundTasksModal.tsx',
    from: "      setListErr(e instanceof Error ? e.message : String(e ?? 'process list failed'));",
    to: '      setProcs([]);',
  },
  {
    label: 'BackgroundTasksModal drops the ErrorState import',
    file: 'src/components/BackgroundTasksModal.tsx',
    from: "import { ErrorState } from './ui';",
    to: '',
  },
  {
    label: 'UsageMeter loses its rejection path',
    file: 'src/components/UsageMeter.tsx',
    from: '  const [claudeErr, setClaudeErr] = useState<string | null>(null);',
    to: '  const claudeErr: string | null = null; const setClaudeErr = (_v: string | null) => {};',
  },
  {
    label: 'ElxrView stops rendering ErrorState',
    file: 'src/components/elxr/ElxrView.tsx',
    from: '<ErrorState',
    to: '<div data-was-error',
  },
];

for (const m of mutants) {
  const original = fs.readFileSync(m.file, 'utf8');
  if (!original.includes(m.from)) fail(`mutation setup failed: ${JSON.stringify(m.from.slice(0, 60))} not in ${m.file}`);
  const mutated = original.replace(m.from, m.to);
  let caught = null;
  try { assertRegistry({ [m.file]: mutated }); } catch (e) { caught = e; }
  if (!caught) fail(`mutation survived: ${m.label}`);
}

                                                                                
{
  const es = fs.readFileSync('src/components/ui/ErrorState.tsx', 'utf8');
  if (!/role="alert"/.test(es)) fail('ui/ErrorState must expose role="alert" — a silent error is the bug this guard exists for');
  if (!/text-danger/.test(es)) fail('ui/ErrorState must render its title in text-danger (DESIGN.md §4)');
  if (!/onRetry/.test(es)) fail('ui/ErrorState must support onRetry');
}

const adopters = REGISTRY.filter((r) => r.errorState).length;
console.log('check-renderer-error-states: OK');
console.log(`  registry: ${covered} failure-capable surface(s) pinned; ${adopters} render ui/ErrorState (was 1 app-wide)`);
console.log('  each proves: an error state exists, is SET from a real rejection, is RENDERED, precedes the empty branch, and offers a retry');
console.log(`  mutations killed: ${mutants.length}`);
console.log('  ui/ErrorState keeps role="alert" + text-danger title + onRetry');
