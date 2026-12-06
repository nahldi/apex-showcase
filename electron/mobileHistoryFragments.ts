   
                                                                        
                                                                                
   
export type MobileHistoryRecord = Record<string, unknown>;

const HISTORY_CHUNK_BUDGET = 600 * 1024;
const HISTORY_FRAGMENT_CHARS = 400 * 1024;

function jsonBytes(value: unknown): number {
  const json = JSON.stringify(value);
  return Buffer.byteLength(json, 'utf8');
}

export function chunkMobileHistoryMessages(
  messages: MobileHistoryRecord[],
): MobileHistoryRecord[][] {
  const expanded: MobileHistoryRecord[] = [];
  for (let ordinal = 0; ordinal < messages.length; ordinal++) {
    const message = messages[ordinal];
    if (jsonBytes(message) <= HISTORY_CHUNK_BUDGET - 8_192) {
      expanded.push(message);
      continue;
    }
    const encoded = Buffer.from(JSON.stringify(message), 'utf8').toString('base64');
    const total = Math.max(1, Math.ceil(encoded.length / HISTORY_FRAGMENT_CHARS));
    const key = `${ordinal}:${String((message as { id?: unknown })?.id || 'message')}`;
    for (let index = 0; index < total; index++) {
      expanded.push({
        __apexHistoryFragment: {
          key,
          index,
          total,
          data: encoded.slice(
            index * HISTORY_FRAGMENT_CHARS,
            (index + 1) * HISTORY_FRAGMENT_CHARS,
          ),
        },
      });
    }
  }

  const chunks: MobileHistoryRecord[][] = [];
  let current: MobileHistoryRecord[] = [];
  let currentBytes = 2;
  for (const record of expanded) {
    const recordBytes = jsonBytes(record);
    if (current.length && currentBytes + recordBytes + 1 > HISTORY_CHUNK_BUDGET) {
      chunks.push(current);
      current = [];
      currentBytes = 2;
    }
    current.push(record);
    currentBytes += recordBytes + 1;
  }
  if (current.length) chunks.push(current);
  return chunks.length ? chunks : [[]];
}

export function mobileHistoryFallbackHead(
  messages: MobileHistoryRecord[],
): MobileHistoryRecord[] {
  const budget = 400 * 1024;
  const output: MobileHistoryRecord[] = [];
  let bytes = 2;
  for (let index = messages.length - 1; index >= 0 && output.length < 30; index--) {
    const recordBytes = jsonBytes(messages[index]);
    if (recordBytes > budget) continue;
    if (output.length && bytes + recordBytes > budget) break;
    output.unshift(messages[index]);
    bytes += recordBytes + 1;
  }
  return output;
}
