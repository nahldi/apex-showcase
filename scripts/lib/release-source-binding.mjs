                                                   
  
                                                                         
                                                                             
                                                                              
                                                                            
                                                                           
                                                                 
  
                                                                                 
                                                                              
  
                                                                             
                                                                         
                       
  
                                                                               
                                                                                
                                                                          
                                                                               
                                                                        

import { execFileSync } from 'node:child_process';

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

   
                                                            
  
                                                                                 
                                                                               
                                    
   
export function verifyWorkingTreeMatchesCommit(cwd, expectedCommit) {
  const notes = [];
  let head = '';
  try { head = git(['rev-parse', 'HEAD'], cwd); }
  catch (error) { return { ok: false, reason: `cannot resolve HEAD: ${error?.message || error}` }; }

  const target = expectedCommit ? git(['rev-parse', expectedCommit], cwd) : head;
  if (head !== target) {
    return { ok: false, reason: `HEAD is ${head.slice(0, 12)} but the release names ${target.slice(0, 12)}` };
  }

                                                                            
                                                                                
                                                                                 
  let dirty = '';
  try { dirty = git(['status', '--porcelain=v1', '--untracked-files=all'], cwd); }
  catch (error) { return { ok: false, reason: `cannot read status: ${error?.message || error}` }; }

  const lines = dirty ? dirty.split('\n').map((l) => l.trim()).filter(Boolean) : [];
  const tracked = lines.filter((l) => !l.startsWith('??'));
  const untracked = lines.filter((l) => l.startsWith('??'));
  if (tracked.length) {
    return {
      ok: false,
      reason: `working tree differs from ${target.slice(0, 12)} in ${tracked.length} tracked path(s): ${tracked.slice(0, 5).join(', ')}`,
    };
  }
  if (untracked.length) notes.push(`${untracked.length} untracked path(s) present at package time`);

  let treeId = '';
  try { treeId = git(['rev-parse', `${target}^{tree}`], cwd); }
  catch (error) { return { ok: false, reason: `cannot resolve tree object: ${error?.message || error}` }; }

  return { ok: true, commit: target, treeId, notes };
}

   
                                                                            
                                                                                
   
export function buildSourceBindingRecord(binding, extra = {}) {
  return {
    schema: 'release_source_binding_v1',
    derivation: 'exact-input-derivation',
    reproducibility: 'not-claimed',
    sourceCommit: binding.commit,
    sourceTree: binding.treeId,
    notes: binding.notes || [],
    ...extra,
  };
}
