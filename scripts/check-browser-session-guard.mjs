                                                                 
  
                                                                            
                                                                                  
                                                                                  
                                                                                   
                                                                                               
                                                                               
                                                                                    
  
                                                                                
                                                   
                                                                       
                                                                   
                                                                         
                                                                               
                                                                                   
import fs from 'node:fs';

const FILE = 'src/components/BrowserPane.tsx';
function read(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}
function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const src = read(FILE);

                                             
const helperMatch = src.match(
  /function shouldHandleBrowserEvent\s*\(\s*toSessionId[^)]*\)\s*:\s*boolean\s*\{([\s\S]*?)\n {2}\}/,
);
assert(!!helperMatch, 'shouldHandleBrowserEvent(toSessionId): boolean helper must be defined');
const helperBody = helperMatch ? helperMatch[1] : '';

                                                             
assert(
  /toSessionId\s*===\s*mine/.test(helperBody),
  'helper must strict-match a tagged event against this pane (toSessionId === mine)',
);

                                                                                
                                                                                     
assert(
  /return\s+!!mine\s*&&\s*mine\s*===\s*activeIdRef\.current;/.test(helperBody),
  'helper must refuse untagged events unless this pane IS the active session (return !!mine && mine === activeIdRef.current)',
);
assert(
  /mine\s*===\s*activeIdRef\.current/.test(helperBody),
  'helper must gate untagged events on the active-pane check (mine === activeIdRef.current)',
);

                                                                       
assert(/activeIdRef\.current\s*=\s*activeId/.test(src), 'activeIdRef must track the live activeId');
assert(
  /sessionIdRef\.current\s*=\s*session\?\.id/.test(src),
  "sessionIdRef must track this pane's live session id",
);

                                                                                
                                                                   
for (const handler of ['onNavigateBrowser', 'onSwitchTab', 'onOpenTab']) {
  const m = src.match(new RegExp(`function ${handler}\\s*\\(e: Event\\)\\s*\\{([\\s\\S]*?)\\n {4}\\}`));
  assert(!!m, `${handler} handler must exist`);
  const body = m ? m[1] : '';
  assert(
    /if\s*\(!shouldHandleBrowserEvent\(toSessionId\)\)\s*return/.test(body),
    `${handler} must gate its action on shouldHandleBrowserEvent(toSessionId)`,
  );
}

                                                                                
                                               
assert(
  !/toSessionId && sessionIdRef\.current && toSessionId !== sessionIdRef\.current/.test(src),
  'the leaky present-and-mismatched-only guard must be removed from every handler',
);

if (!process.exitCode) {
  console.log('browser session ownership guard OK');
}
