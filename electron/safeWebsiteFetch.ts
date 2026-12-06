import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

export interface SafeWebsiteResource {
  buf: Buffer;
  contentType: string;
  finalUrl: string;
}

const blocked = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as Array<[string, number]>) blocked.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['::', 128], ['::1', 128], ['::ffff:0.0.0.0', 96], ['fc00::', 7],
  ['fe80::', 10], ['ff00::', 8], ['2001:db8::', 32],
] as Array<[string, number]>) blocked.addSubnet(address, prefix, 'ipv6');

function normalizedHostname(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
}

function addressAllowed(address: string, family: 4 | 6): boolean {
  return !blocked.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

async function resolvePublicAddress(hostname: string): Promise<{ address: string; family: 4 | 6 }> {
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    throw new Error('private hostname refused');
  }
  const literalFamily = net.isIP(hostname);
  const answers = literalFamily
    ? [{ address: hostname, family: literalFamily as 4 | 6 }]
    : await dns.lookup(hostname, { all: true, verbatim: true });
  if (!answers.length || answers.some((answer) => !addressAllowed(answer.address, answer.family as 4 | 6))) {
    throw new Error('private or unresolved destination refused');
  }
  return { address: answers[0].address, family: answers[0].family as 4 | 6 };
}

                                                                                
export function collectChunksCapped(response: http.IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      response.destroy(error);
      reject(error);
    };
    response.on('data', (chunk: Buffer | Uint8Array | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buf.length;
      if (bytes > maxBytes) { fail(new Error(`response exceeded ${maxBytes} byte limit`)); return; }
      chunks.push(buf);
    });
    response.once('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, bytes));
    });
    response.once('error', fail);
  });
}

                                                                                
                                                                                   
export async function safeFetchWebsiteResource(
  input: string,
  maxBytes: number,
  options: { userAgent?: string; timeoutMs?: number; maxRedirects?: number } = {},
): Promise<SafeWebsiteResource> {
  const timeoutMs = options.timeoutMs ?? 20_000;
  const maxRedirects = options.maxRedirects ?? 5;

  const visit = async (href: string, redirectsLeft: number): Promise<SafeWebsiteResource> => {
    const url = new URL(href);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('only http/https URLs are supported');
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error('response byte budget exhausted');
    const selected = await resolvePublicAddress(normalizedHostname(url));
    const request = url.protocol === 'https:' ? https.request : http.request;

    return await new Promise<SafeWebsiteResource>((resolve, reject) => {
      let settled = false;
      const finishReject = (error: Error) => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      const req = request(url, {
        method: 'GET',
        headers: {
          'User-Agent': options.userAgent || 'Apex website downloader',
          Accept: '*/*',
          'Accept-Encoding': 'identity',
        },
        lookup: (_hostname, _lookupOptions, callback) => callback(null, selected.address, selected.family),
      }, (response) => {
        const status = response.statusCode || 0;
        const location = response.headers.location;
        if (status >= 300 && status < 400 && location) {
          response.resume();
          if (redirectsLeft <= 0) { finishReject(new Error('redirect limit exceeded')); return; }
          const next = new URL(location, url).href;
          void visit(next, redirectsLeft - 1).then((value) => {
            if (!settled) { settled = true; resolve(value); }
          }, finishReject);
          return;
        }
        if (status < 200 || status >= 300) {
          response.resume();
          finishReject(new Error(`HTTP ${status}`));
          return;
        }
        const declared = Number(response.headers['content-length']);
        if (Number.isFinite(declared) && declared > maxBytes) {
          response.destroy();
          finishReject(new Error(`response exceeded ${maxBytes} byte limit`));
          return;
        }
        void collectChunksCapped(response, maxBytes).then((buf) => {
          if (settled) return;
          settled = true;
          resolve({ buf, contentType: String(response.headers['content-type'] || ''), finalUrl: url.href });
        }, finishReject);
      });
      req.setTimeout(timeoutMs, () => req.destroy(new Error('request timed out')));
      req.once('error', finishReject);
      req.end();
    });
  };

  return await visit(input, maxRedirects);
}
