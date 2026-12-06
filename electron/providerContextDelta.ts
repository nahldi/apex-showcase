import { createHash } from 'node:crypto';

export type ProviderContextBlockMode = 'always' | 'changed' | 'refresh';

export interface ProviderContextBlock {
  id: string;
  text: string;
  mode?: ProviderContextBlockMode;
}

export interface ProviderContextDeltaSelection {
  changedIds: string[];
  fingerprints: Record<string, string>;
}

export function fingerprintProviderContextBlocks(
  blocks: readonly ProviderContextBlock[],
): Record<string, string> {
  return Object.fromEntries(blocks.map((block) => [
    block.id,
    createHash('sha256').update(block.text).digest('hex'),
  ]));
}

   
                                               
                                                                                     
                                                          
                                                             
                                                                            
                                               
   
export function selectProviderContextDelta(
  blocks: readonly ProviderContextBlock[],
  previous: Readonly<Record<string, string>> | undefined,
  forceFull: boolean,
): ProviderContextDeltaSelection {
  const fingerprints = fingerprintProviderContextBlocks(blocks);
  const changedIds = blocks
    .filter((block) => {
      if (!block.text) return false;
      if (forceFull) return true;
      if (block.mode === 'always') return true;
      if (block.mode === 'refresh') return false;
      return previous?.[block.id] !== fingerprints[block.id];
    })
    .map((block) => block.id);
  return { fingerprints, changedIds };
}
