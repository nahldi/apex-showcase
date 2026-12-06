import fs from 'node:fs';
import path from 'node:path';

const TODO_MAX_BYTES = 1024 * 1024;
const TODO_MAX_TASKS = 1000;
const TODO_MAX_TEXT = 500;

export interface ApexTodoItem {
  index: number;
  text: string;
}

export interface ApexTodoList {
  file: string;
  open: ApexTodoItem[];
  completed: number;
}

class ApexTodoError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ApexTodoError';
    this.code = code;
  }
}

interface ParsedTodo extends ApexTodoItem {
  markerOffset: number;
  completed: boolean;
}

   
                                                                                
                                                                                 
                                                                     
   
export class ApexTodoInbox {
  readonly file: string;

  constructor(file: string) {
    this.file = path.resolve(file);
  }

  private readRaw(): string {
    if (!fs.existsSync(this.file)) return '';
    const stat = fs.statSync(this.file);
    if (!stat.isFile()) throw new ApexTodoError('invalid_file', 'ApexToDo path is not a file');
    if (stat.size > TODO_MAX_BYTES) throw new ApexTodoError('too_large', `ApexToDo.md exceeds ${TODO_MAX_BYTES} bytes`);
    return fs.readFileSync(this.file, 'utf8');
  }

  private parse(raw: string): ParsedTodo[] {
    const tasks: ParsedTodo[] = [];
    const pattern = /^(\s*[-*]\s+\[)([ xX])(\]\s+)(.*?)\s*\r?$/gm;
    let match: RegExpExecArray | null;
    let openIndex = 0;
    while ((match = pattern.exec(raw))) {
      const completed = match[2].toLowerCase() === 'x';
      if (!completed) openIndex += 1;
      tasks.push({
        index: completed ? 0 : openIndex,
        text: match[4].trim(),
        markerOffset: match.index + match[1].length,
        completed,
      });
      if (tasks.length > TODO_MAX_TASKS) throw new ApexTodoError('too_many_tasks', `ApexToDo.md exceeds ${TODO_MAX_TASKS} tasks`);
    }
    return tasks;
  }

  list(): ApexTodoList {
    const tasks = this.parse(this.readRaw());
    return {
      file: this.file,
      open: tasks.filter((task) => !task.completed).map(({ index, text }) => ({ index, text })),
      completed: tasks.filter((task) => task.completed).length,
    };
  }

  status(): { file: string; exists: boolean; open: number; completed: number } {
    const listed = this.list();
    return { file: this.file, exists: fs.existsSync(this.file), open: listed.open.length, completed: listed.completed };
  }

  add(value: unknown): ApexTodoItem {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text || text.length > TODO_MAX_TEXT || /[\r\n\u0000-\u001F\u007F]/.test(text)) {
      throw new ApexTodoError('invalid_task', `task must be one line of at most ${TODO_MAX_TEXT} control-free characters`);
    }
    this.readRaw();                                                          
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    if (!fs.existsSync(this.file)) {
      try { fs.writeFileSync(this.file, '# Apex To Do\n\n', { encoding: 'utf8', flag: 'wx' }); } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
    const latest = this.readRaw();
    const index = this.parse(latest).filter((task) => !task.completed).length + 1;
    const separator = latest && !latest.endsWith('\n') ? '\n' : '';
    fs.appendFileSync(this.file, `${separator}- [ ] ${text}\n`, 'utf8');
    return { index, text };
  }

  complete(value: unknown): { completed: true; index: number; text: string } {
    const index = Number(value);
    if (!Number.isInteger(index) || index < 1) throw new ApexTodoError('invalid_index', 'index must be a positive integer from apex_todo action:list');
    const raw = this.readRaw();
    const target = this.parse(raw).find((task) => !task.completed && task.index === index);
    if (!target) throw new ApexTodoError('not_found', `no open task at index ${index}`);
    const byteOffset = Buffer.byteLength(raw.slice(0, target.markerOffset), 'utf8');
    const fd = fs.openSync(this.file, 'r+');
    try {
      if (fs.readFileSync(fd, 'utf8') !== raw) throw new ApexTodoError('conflict', 'ApexToDo.md changed while completing the task; list it again');
      fs.writeSync(fd, Buffer.from('x'), 0, 1, byteOffset);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    return { completed: true, index, text: target.text };
  }
}

   
                                                                           
                                                                            
                                                                               
                                                                              
                                                  
  
                                                                             
                                                                             
                                                                                
                                                                      
   
const WINDOW_MS = 3 * 60 * 1000;

type Importer = (jar: Array<Record<string, unknown>>) => Promise<{ imported: number; failed: number }>;

export interface SiteGroup {
  site: string;
  count: number;
}

                                                                                  
                                                                                
                                                                                 
                                                                                 
export function siteOf(domain: string): string {
  const d = String(domain || '').replace(/^\./, '').toLowerCase();
  const parts = d.split('.').filter(Boolean);
  return parts.length <= 2 ? d : parts.slice(-2).join('.');
}

export class ConnectorServer {
  private code = '';
  private expires = 0;
  private onImported?: (n: number, sites: number) => void;
  private onReceived?: (groups: SiteGroup[]) => void;
  private pending: Array<Record<string, unknown>> = [];                                      
  private pendingGeneration = 0;
  private importer: Importer;

  constructor(importer: Importer) {
    this.importer = importer;
  }

  setOnImported(cb: (n: number, sites: number) => void) {
    this.onImported = cb;
  }
                                                                                            
  setOnReceived(cb: (groups: SiteGroup[]) => void) {
    this.onReceived = cb;
  }

                                                                            
  windowOpen(): boolean {
    return !!this.code && Date.now() <= this.expires;
  }

                                                                             
  pendingSites(): SiteGroup[] {
    const m = new Map<string, number>();
    for (const c of this.pending) {
      const s = siteOf(String(c.domain || ''));
      if (s) m.set(s, (m.get(s) || 0) + 1);
    }
    return [...m.entries()].map(([site, count]) => ({ site, count })).sort((a, b) => a.site.localeCompare(b.site));
  }

                                                                                    
  private replacePending(jar: Array<Record<string, unknown>>) {
    this.pending = jar;
    this.pendingGeneration += 1;
  }

     
                                                                        
    
                                                                                 
                                                                                   
                                                                                
                                                                                     
                                                                                 
     
  async importSites(sites: string[]): Promise<{ imported: number; failed: number; sites: number }> {
    const want = new Set(sites.map((s) => s.toLowerCase()));
    const acceptedJar = this.pending;
    const jar = acceptedJar.filter((c) => want.has(siteOf(String(c.domain || ''))));
    if (!jar.length) return { imported: 0, failed: 0, sites: 0 };

                                                                                
                                              
    this.replacePending([]);
    const consumedGeneration = this.pendingGeneration;
    let r: { imported: number; failed: number };
    try {
      r = await this.importer(jar);
    } catch (error) {
      if (this.pendingGeneration === consumedGeneration) this.replacePending(acceptedJar);
      throw error;
    }
    const importedSites = new Set(jar.map((c) => siteOf(String(c.domain || '')))).size;
                                                                                  
                                                                                 
                                                                                    
    if (this.pendingGeneration === consumedGeneration) this.onImported?.(r.imported, importedSites);
    return { imported: r.imported, failed: r.failed, sites: importedSites };
  }

  clearPending() {
    this.replacePending([]);
  }

                                                  
  async openWindow(codeGen: () => string): Promise<string> {
    this.code = codeGen();
    this.expires = Date.now() + WINDOW_MS;
    this.replacePending([]);
    return this.code;
  }

  stageJar(jar: Array<Record<string, unknown>>): SiteGroup[] {
                                                                            
                                                                                
                                                                              
                                                       
    if (!Array.isArray(jar) || jar.length < 1) throw new Error('No cookies received');
    this.replacePending(jar);
    this.code = '';
    const groups = this.pendingSites();
    this.onReceived?.(groups);
    return groups;
  }

  stop() {
    this.code = '';
    this.expires = 0;
    this.replacePending([]);
  }
}
