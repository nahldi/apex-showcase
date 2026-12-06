   
                                                                            
                                                                               
                                                                               
                                                                             
   

export interface MobileHistoryBudgetItem {
  id?: unknown;
  role?: unknown;
  content?: string;
  thinking?: string;
  attachments?: unknown[];
  toolCalls?: unknown[];
  [key: string]: unknown;
}

function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const low = value.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
                                                                              
                                                                                
        bytes += 3;
      }
    } else bytes += 3;
  }
  return bytes;
}

export function jsonUtf8ByteLength(value: unknown): number {
  const json = JSON.stringify(value);
  return utf8ByteLength(json === undefined ? 'null' : json);
}

function jsonStringCodePointBytes(value: string, index: number): { bytes: number; units: number } {
  const code = value.charCodeAt(index);
  if (code === 0x22 || code === 0x5c || code === 0x08 || code === 0x0c || code === 0x0a || code === 0x0d || code === 0x09) {
    return { bytes: 2, units: 1 };
  }
  if (code <= 0x1f) return { bytes: 6, units: 1 };
  if (code <= 0x7f) return { bytes: 1, units: 1 };
  if (code <= 0x7ff) return { bytes: 2, units: 1 };
  if (code >= 0xd800 && code <= 0xdbff) {
    const low = value.charCodeAt(index + 1);
    return low >= 0xdc00 && low <= 0xdfff
      ? { bytes: 4, units: 2 }
      : { bytes: 6, units: 1 };
  }
  if (code >= 0xdc00 && code <= 0xdfff) return { bytes: 6, units: 1 };
  return { bytes: 3, units: 1 };
}

function jsonStringInnerByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length;) {
    const next = jsonStringCodePointBytes(value, i);
    bytes += next.bytes;
    i += next.units;
  }
  return bytes;
}

                                                                             
                                                                          
function truncateJsonStringMiddle(value: string, maxEncodedBytes: number): string {
  if (maxEncodedBytes <= 2) return '';
  const innerBudget = maxEncodedBytes - 2;                           
  if (jsonStringInnerByteLength(value) <= innerBudget) return value;
  const marker = '\n\n…[middle elided]…\n\n';
  const markerBytes = jsonStringInnerByteLength(marker);
  if (markerBytes >= innerBudget) return '';
  const keepBudget = innerBudget - markerBytes;
  const headBudget = Math.floor(keepBudget * 0.3);
  const tailBudget = keepBudget - headBudget;

  let headEnd = 0;
  let used = 0;
  while (headEnd < value.length) {
    const next = jsonStringCodePointBytes(value, headEnd);
    if (used + next.bytes > headBudget) break;
    used += next.bytes;
    headEnd += next.units;
  }

  let tailStart = value.length;
  used = 0;
  while (tailStart > headEnd) {
    let start = tailStart - 1;
    const low = value.charCodeAt(start);
    if (low >= 0xdc00 && low <= 0xdfff && start > headEnd) {
      const high = value.charCodeAt(start - 1);
      if (high >= 0xd800 && high <= 0xdbff) start--;
    }
    const next = jsonStringCodePointBytes(value, start);
    if (used + next.bytes > tailBudget) break;
    used += next.bytes;
    tailStart = start;
  }
  return value.slice(0, headEnd) + marker + value.slice(tailStart);
}

export function trimMobileHistoryToByteBudget<T extends MobileHistoryBudgetItem>(
  messages: T[],
  byteBudget: number,
): { byteLength: number; dropped: boolean } {
  const budget = Math.max(2, Math.floor(byteBudget));
  const lengths = messages.map(jsonUtf8ByteLength);
  let byteLength = 2 + lengths.reduce((sum, length) => sum + length, 0) + Math.max(0, messages.length - 1);
  let dropped = false;

  const remeasure = (index: number) => {
    const next = jsonUtf8ByteLength(messages[index]);
    byteLength += next - lengths[index];
    lengths[index] = next;
  };

  for (let i = 0; i < messages.length && byteLength > budget; i++) {
    if (!messages[i].thinking) continue;
    messages[i].thinking = '';
    dropped = true;
    remeasure(i);
  }
  for (let i = 0; i < messages.length && byteLength > budget; i++) {
    if (!messages[i].attachments?.length) continue;
    messages[i].attachments = [];
    dropped = true;
    remeasure(i);
  }

                                                                           
  let dropCount = 0;
  while (messages.length - dropCount > 1 && byteLength > budget) {
    byteLength -= lengths[dropCount] + 1;                                
    dropCount++;
    dropped = true;
  }
  if (dropCount) {
    messages.splice(0, dropCount);
    lengths.splice(0, dropCount);
  }

                                                                              
                                                                                 
                                                                                   
  if (messages.length === 1 && byteLength > budget && messages[0].toolCalls?.length) {
    messages[0].toolCalls = [];
    dropped = true;
    remeasure(0);
  }
  if (messages.length === 1 && byteLength > budget && typeof messages[0].content === 'string') {
    const original = messages[0].content;
    messages[0].content = '';
    remeasure(0);
    const fixedWithoutString = byteLength - 2;                                            
    messages[0].content = truncateJsonStringMiddle(original, Math.max(2, budget - fixedWithoutString));
    dropped = true;
    remeasure(0);
  }

                                                                                
                                                                         
  if (messages.length === 1 && byteLength > budget) {
    const current = messages[0];
    messages[0] = {
      id: String(current.id || '').slice(0, 128),
      role: current.role === 'assistant' ? 'assistant' : 'user',
      content: '',
    } as T;
    lengths[0] = jsonUtf8ByteLength(messages[0]);
    byteLength = lengths[0] + 2;
    dropped = true;
  }
  if (byteLength > budget) {
    messages.splice(0, messages.length);
    byteLength = 2;
    dropped = true;
  }
  return { byteLength, dropped };
}
