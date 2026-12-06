function boundedUtf8Tail(value, maxBytes) {
  const bytes = Buffer.from(String(value || ''), 'utf8');
  if (bytes.length <= maxBytes) return bytes.toString('utf8');
  return bytes.subarray(bytes.length - maxBytes).toString('utf8').replace(/^\uFFFD+/, '');
}

function boundedUtf8Head(value, maxBytes) {
  const bytes = Buffer.from(String(value || ''), 'utf8');
  if (bytes.length <= maxBytes) return bytes.toString('utf8');
  return bytes.subarray(0, maxBytes).toString('utf8').replace(/\uFFFD+$/, '');
}

export function guardFailureEvidence(value, options = {}) {
  const maxBytes = Math.max(256, Math.min(16 * 1024, Number(options.maxBytes) || 4096));
  const maxLines = Math.max(2, Math.min(80, Number(options.maxLines) || 24));
  const includeIdentity = options.includeIdentity !== false;
  const lines = String(value || '').replace(/\r\n/g, '\n').split('\n');
  const suppliedIdentity = String(options.identity || '').trim();
  const failIndex = suppliedIdentity ? -1 : lines.findIndex((line) => /^FAIL\s+check:/.test(line.trim()));
  if (!suppliedIdentity && failIndex < 0) {
    const tail = lines.filter(Boolean).slice(-maxLines).join('\n').trim();
    return boundedUtf8Tail(tail || 'guard suite failed without diagnostic output', maxBytes);
  }
  let endIndex = lines.length;
  if (!suppliedIdentity) {
    for (let index = failIndex + 1; index < lines.length; index += 1) {
      if (/^(?:PASS|FAIL)\s+check:/.test(lines[index].trim())) {
        endIndex = index;
        break;
      }
    }
  }
  const identity = suppliedIdentity || lines[failIndex].trim();
  const diagnostics = lines.slice(suppliedIdentity ? 0 : failIndex + 1, endIndex).filter(Boolean);
  const boundedIdentity = Buffer.from(identity, 'utf8')
    .subarray(0, Math.min(maxBytes, 240))
    .toString('utf8')
    .replace(/\uFFFD+$/, '');
  const diagnosticBudget = Math.max(0, maxBytes - Buffer.byteLength(boundedIdentity, 'utf8') - 1);
  const lineSlots = Math.max(1, maxLines - 1);
  const joined = diagnostics.join('\n').trim();
  if (diagnostics.length <= lineSlots && Buffer.byteLength(joined, 'utf8') <= diagnosticBudget) {
    if (!includeIdentity) return joined;
    return joined ? `${boundedIdentity}\n${joined}` : boundedIdentity;
  }
  const dataSlots = Math.max(2, lineSlots - 1);
  const lineTruncated = diagnostics.length > lineSlots;
  const selectedSlots = Math.min(dataSlots, diagnostics.length);
  const headSlots = Math.max(1, Math.ceil(selectedSlots / 2));
  const tailSlots = Math.max(0, selectedSlots - headSlots);
  const marker = lineTruncated
    ? `[${diagnostics.length - selectedSlots} diagnostic lines omitted]`
    : '[diagnostic bytes omitted]';
  const head = diagnostics.slice(0, headSlots).join('\n').trim();
  const tail = tailSlots > 0 ? diagnostics.slice(-tailSlots).join('\n').trim() : '';
  const markerBytes = Buffer.byteLength(marker, 'utf8') + 2;
  const contentBudget = Math.max(0, diagnosticBudget - markerBytes);
  const headBudget = Math.ceil(contentBudget * 0.6);
  const tailBudget = Math.max(0, contentBudget - headBudget);
  const boundedDiagnostics = [
    boundedUtf8Head(head, headBudget),
    marker,
    boundedUtf8Tail(tail, tailBudget),
  ].filter(Boolean).join('\n');
  if (!includeIdentity) return boundedDiagnostics;
  return boundedDiagnostics ? `${boundedIdentity}\n${boundedDiagnostics}` : boundedIdentity;
}
