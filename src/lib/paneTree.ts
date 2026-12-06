import type { PaneTreeNode } from '../types';

export type DropEdge = 'top' | 'bottom' | 'left' | 'right';

export function leafCount(tree: PaneTreeNode | null | undefined): number {
  if (!tree) return 0;
  if (tree.kind === 'leaf') return 1;
  return leafCount(tree.a) + leafCount(tree.b);
}

export function leaves(tree: PaneTreeNode | null | undefined): string[] {
  if (!tree) return [];
  if (tree.kind === 'leaf') return [tree.sessionId];
  return [...leaves(tree.a), ...leaves(tree.b)];
}

export function containsLeaf(tree: PaneTreeNode | null | undefined, sessionId: string): boolean {
  return leaves(tree).includes(sessionId);
}

                                                                    
export function allLeafIds(tree: PaneTreeNode | null | undefined): Set<string> {
  return new Set(leaves(tree));
}

   
                                                                           
                                              
                                                  
                                                                 
   
export function insertAtEdge(
  tree: PaneTreeNode | null,
  targetSessionId: string,
  newSessionId: string,
  edge: DropEdge,
): PaneTreeNode {
  if (!tree) return { kind: 'leaf', sessionId: newSessionId };
  const dir: 'horizontal' | 'vertical' = edge === 'left' || edge === 'right' ? 'horizontal' : 'vertical';
  const newLeaf: PaneTreeNode = { kind: 'leaf', sessionId: newSessionId };
  function replace(n: PaneTreeNode): PaneTreeNode {
    if (n.kind === 'leaf') {
      if (n.sessionId !== targetSessionId) return n;
      const a = edge === 'top' || edge === 'left' ? newLeaf : n;
      const b = edge === 'top' || edge === 'left' ? n : newLeaf;
      return { kind: 'split', dir, ratio: 0.5, a, b };
    }
    return { ...n, a: replace(n.a), b: replace(n.b) };
  }
  return replace(tree);
}

   
                                                                              
                                                    
   
export function removeLeaf(
  tree: PaneTreeNode | null | undefined,
  sessionId: string,
): PaneTreeNode | null {
  if (!tree) return null;
  if (tree.kind === 'leaf') return tree.sessionId === sessionId ? null : tree;
  const a = removeLeaf(tree.a, sessionId);
  const b = removeLeaf(tree.b, sessionId);
  if (a && b) return { ...tree, a, b };
  return a || b || null;
}

                                                                                      
export function setRatioAtPath(
  tree: PaneTreeNode,
  path: Array<'a' | 'b'>,
  ratio: number,
): PaneTreeNode {
  if (path.length === 0) {
    if (tree.kind !== 'split') return tree;
    return { ...tree, ratio: Math.max(0.1, Math.min(0.9, ratio)) };
  }
  if (tree.kind !== 'split') return tree;
  const [head, ...rest] = path;
  return { ...tree, [head]: setRatioAtPath((tree as any)[head], rest, ratio) } as PaneTreeNode;
}
