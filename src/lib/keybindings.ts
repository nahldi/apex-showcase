                                                                                
                                                                                   
                                                                                 
                                                                       
                                                                                 
                                                                     
                                                                          
import { useEffect, useState } from 'react';

export const DEFAULT_BINDS: Record<string, string> = {
  newSession: 'Ctrl+N',
  settings: 'Ctrl+,',
  palette: 'Ctrl+K',
  palette2: 'Ctrl+Shift+P',
  palette3: 'Ctrl+P',
  sideChat: 'Ctrl+;',
  terminal: 'Ctrl+Shift+T',
  newWindow: 'Ctrl+Shift+N',
  bookmarks: 'Ctrl+Shift+B',
  bookmarkPage: 'Ctrl+D',
  focusUrlBar: 'Ctrl+L',
                                                                              
  browserNewTab: 'Ctrl+T',
  browserCloseTab: 'Ctrl+W',
  browserNextTab: 'Ctrl+Tab',
  browserPrevTab: 'Ctrl+Shift+Tab',
  browserBack: 'Alt+ArrowLeft',
  browserForward: 'Alt+ArrowRight',
  browserReload: 'F5',
                                                           
  modelPicker: 'Ctrl+Shift+I',
  permissionPicker: 'Ctrl+Shift+M',
  effortPicker: 'Ctrl+Shift+E',
  cycleView: 'Ctrl+O',
  nextSession: 'Ctrl+Shift+]',
  prevSession: 'Ctrl+Shift+[',
  focusNextPane: 'Ctrl+]',
  focusPrevPane: 'Ctrl+[',
  showShortcuts: 'Ctrl+/',
  diffPane: 'Ctrl+Shift+D',
};

                                                                         
let cachedBinds: Record<string, string> | null = null;

async function loadBinds(): Promise<Record<string, string>> {
  if (cachedBinds) return cachedBinds;
  try {
    const r = await (window as unknown as {
      api?: { keybindings?: { get?: () => Promise<{ binds?: Record<string, string> }> } };
    }).api?.keybindings?.get?.();
    cachedBinds = r?.binds || {};
  } catch {
    cachedBinds = {};
  }
  return cachedBinds;
}

                                                                                
export function useBinding(action: string): string {
  const [bind, setBind] = useState(() => cachedBinds?.[action] || DEFAULT_BINDS[action] || '');
  useEffect(() => {
    let alive = true;
    const apply = (b: Record<string, string>) => {
      if (alive) setBind(b[action] || DEFAULT_BINDS[action] || '');
    };
    void loadBinds().then(apply);
    const onChange = () => {
      cachedBinds = null;
      void loadBinds().then(apply);
    };
    window.addEventListener('cab:keybindings-changed', onChange);
    return () => {
      alive = false;
      window.removeEventListener('cab:keybindings-changed', onChange);
    };
  }, [action]);
  return bind;
}
