import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Agent as HttpAgent, createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import net, { type Socket } from 'node:net';

export const PROFILE_PROXY_MAX_CONNECTIONS = 64;
export const PROFILE_PROXY_MAX_BYTES_PER_CONNECTION = 64 * 1024 * 1024;
export const PROFILE_PROXY_MAX_HEADER_BYTES = 32 * 1024;

export interface ProfileProxyUpstream {
  host: string;
  port: number;
  username: string;
  password: string;
  protocol?: 'http' | 'socks5h';
  remoteDns?: boolean;
}

export interface ProfileProxyGatewayEndpoint {
  host: '127.0.0.1';
  port: number;
  clientAuthorization: string;
}

function validHost(value: string): string {
  const host = String(value || '').trim();
  if (!host || host.length > 253 || /[\s\u0000-\u001f]/.test(host)) throw new Error('invalid_upstream_host');
  return host;
}

function validPort(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > 65535) throw new Error('invalid_upstream_port');
  return value;
}

function constantEquals(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function createSocketReader(socket: Socket) {
  let buffered: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  let waiting: { size: number; resolve(value: Buffer): void; reject(error: Error): void } | null = null;
  const settle = () => {
    if (!waiting || buffered.length < waiting.size) return;
    const current = waiting;
    waiting = null;
    const value = buffered.subarray(0, current.size);
    buffered = buffered.subarray(current.size);
    current.resolve(value);
  };
  const onData = (chunk: Buffer) => {
    buffered = buffered.length ? Buffer.concat([buffered, chunk]) : chunk;
    settle();
  };
  const fail = (error: Error) => {
    const current = waiting;
    waiting = null;
    current?.reject(error);
  };
  socket.on('data', onData);
  socket.once('error', fail);
  socket.once('close', () => fail(new Error('profile_gateway_socks_closed')));
  return {
    read(size: number): Promise<Buffer> {
      if (!Number.isSafeInteger(size) || size < 1) return Promise.reject(new Error('profile_gateway_socks_frame_invalid'));
      if (waiting) return Promise.reject(new Error('profile_gateway_socks_read_overlap'));
      if (buffered.length >= size) {
        const value = buffered.subarray(0, size);
        buffered = buffered.subarray(size);
        return Promise.resolve(value);
      }
      return new Promise<Buffer>((resolve, reject) => {
        waiting = { size, resolve, reject };
        settle();
      });
    },
    release(): Buffer {
      socket.off('data', onData);
      socket.off('error', fail);
      const remainder = buffered;
      buffered = Buffer.alloc(0);
      return remainder;
    },
  };
}

async function connectSocks5(input: {
  upstream: Required<Pick<ProfileProxyUpstream, 'host' | 'port' | 'username' | 'password'>>;
  targetHost: string;
  targetPort: number;
  timeoutMs: number;
}): Promise<Socket> {
  const username = Buffer.from(input.upstream.username, 'utf8');
  const password = Buffer.from(input.upstream.password, 'utf8');
  const target = Buffer.from(validHost(input.targetHost), 'utf8');
  if (!username.length || username.length > 255 || !password.length || password.length > 255) {
    throw new Error('profile_gateway_socks_credentials_invalid');
  }
  if (!target.length || target.length > 255) throw new Error('profile_gateway_socks_target_invalid');
  const port = validPort(input.targetPort);
  const socket = net.connect({ host: input.upstream.host, port: input.upstream.port });
  socket.setTimeout(input.timeoutMs, () => socket.destroy(new Error('profile_gateway_timeout')));
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });
  const reader = createSocketReader(socket);
  try {
    socket.write(Buffer.from([5, 1, 2]));
    const method = await reader.read(2);
    if (method[0] !== 5 || method[1] !== 2) throw new Error('profile_gateway_socks_auth_method_rejected');
    socket.write(Buffer.concat([Buffer.from([1, username.length]), username, Buffer.from([password.length]), password]));
    const auth = await reader.read(2);
    if (auth[0] !== 1 || auth[1] !== 0) throw new Error('profile_gateway_socks_auth_rejected');
    const request = Buffer.alloc(7 + target.length);
    request.set([5, 1, 0, 3, target.length], 0);
    target.copy(request, 5);
    request.writeUInt16BE(port, 5 + target.length);
    socket.write(request);
    const response = await reader.read(4);
    if (response[0] !== 5 || response[1] !== 0) throw new Error(`profile_gateway_socks_connect_rejected_${response[1]}`);
    const addressLength = response[3] === 1 ? 4 : response[3] === 4 ? 16 : response[3] === 3 ? (await reader.read(1))[0] : -1;
    if (addressLength < 0) throw new Error('profile_gateway_socks_address_invalid');
    await reader.read(addressLength + 2);
    socket.pause();
    const remainder = reader.release();
    if (remainder.length) socket.unshift(remainder);
    return socket;
  } catch (error) {
    reader.release();
    socket.destroy();
    throw error;
  }
}

export function createProfileProxyGateway(options: {
  profileId: string;
  upstream: ProfileProxyUpstream;
  maxConnections?: number;
  idleTimeoutMs?: number;
}) {
  const profileId = String(options.profileId || '').trim();
  if (!profileId || profileId.length > 128) throw new Error('invalid_profile_id');
  const upstream = {
    host: validHost(options.upstream.host),
    port: validPort(options.upstream.port),
    username: String(options.upstream.username || ''),
    password: String(options.upstream.password || ''),
    protocol: options.upstream.protocol === 'socks5h' ? 'socks5h' as const : 'http' as const,
    remoteDns: options.upstream.remoteDns === true,
  };
  if (!upstream.username || !upstream.password) throw new Error('upstream_credentials_required');
  if (upstream.protocol === 'socks5h' && !upstream.remoteDns) throw new Error('socks5h_remote_dns_required');
  const maxConnections = Math.max(1, Math.min(PROFILE_PROXY_MAX_CONNECTIONS, Math.trunc(options.maxConnections ?? PROFILE_PROXY_MAX_CONNECTIONS)));
  const idleTimeoutMs = Math.max(1_000, Math.min(5 * 60_000, Math.trunc(options.idleTimeoutMs ?? 60_000)));
  const clientPassword = randomBytes(32).toString('base64url');
  const clientAuthorization = `Basic ${Buffer.from(`${profileId}:${clientPassword}`).toString('base64')}`;
  const upstreamAuthorization = `Basic ${Buffer.from(`${upstream.username}:${upstream.password}`).toString('base64')}`;
  const sockets = new Set<Socket>();
  let activeConnections = 0;
  let totalConnections = 0;
  let rejectedConnections = 0;
  let totalBytes = 0;
  let endpoint: ProfileProxyGatewayEndpoint | null = null;
  let stopping = false;

  const authorized = (value: string | string[] | undefined): boolean => {
    const header = Array.isArray(value) ? value[0] : value;
    return typeof header === 'string' && constantEquals(header, clientAuthorization);
  };

  const rejectAuth = (response: ServerResponse): void => {
    rejectedConnections += 1;
    response.writeHead(407, {
      'proxy-authenticate': 'Basic realm="Apex browser profile"',
      connection: 'close',
      'content-type': 'text/plain',
    });
    response.end('proxy_authentication_required');
  };

  const enter = (): boolean => {
    if (stopping || activeConnections >= maxConnections) {
      rejectedConnections += 1;
      return false;
    }
    activeConnections += 1;
    totalConnections += 1;
    return true;
  };

  const leave = (): void => {
    activeConnections = Math.max(0, activeConnections - 1);
  };

  const server = createServer({ maxHeaderSize: PROFILE_PROXY_MAX_HEADER_BYTES }, (request, response) => {
    if (!authorized(request.headers['proxy-authorization'])) {
      rejectAuth(response);
      return;
    }
    if (!enter()) {
      response.writeHead(503, { connection: 'close' });
      response.end('profile_gateway_capacity');
      return;
    }
    let left = false;
    const finish = () => {
      if (left) return;
      left = true;
      leave();
    };
    const count = (chunk: Buffer | string) => {
      totalBytes += Buffer.byteLength(chunk);
    };
    request.on('data', count);
    response.on('close', finish);
    response.on('finish', finish);

    let target: URL;
    try {
      target = new URL(request.url || '');
      if (!['http:', 'https:'].includes(target.protocol)) throw new Error('unsupported_target_protocol');
    } catch {
      response.writeHead(400, { connection: 'close' });
      response.end('invalid_proxy_target');
      return;
    }
    const headers = { ...request.headers };
    delete headers['proxy-authorization'];
    headers.connection = 'close';
    const relay = (forwarded: ReturnType<typeof httpRequest>) => {
      forwarded.once('timeout', () => forwarded.destroy(new Error('profile_gateway_timeout')));
      forwarded.once('error', () => {
        if (!response.headersSent) response.writeHead(502, { connection: 'close' });
        if (!response.writableEnded) response.end('profile_gateway_upstream_error');
      });
      request.pipe(forwarded);
    };
    const onResponse = (upstreamResponse: IncomingMessage) => {
      const responseHeaders = { ...upstreamResponse.headers };
      delete responseHeaders['proxy-authenticate'];
      response.writeHead(upstreamResponse.statusCode || 502, responseHeaders);
      upstreamResponse.on('data', count);
      upstreamResponse.pipe(response);
    };
    if (upstream.protocol === 'socks5h') {
      void connectSocks5({
        upstream,
        targetHost: target.hostname,
        targetPort: Number(target.port || (target.protocol === 'https:' ? 443 : 80)),
        timeoutMs: idleTimeoutMs,
      }).then((socket) => {
        sockets.add(socket);
        socket.once('close', () => sockets.delete(socket));
        const agent = new HttpAgent({ keepAlive: false });
        agent.createConnection = () => socket;
        const forwarded = httpRequest({
          host: target.hostname,
          port: Number(target.port || (target.protocol === 'https:' ? 443 : 80)),
          method: request.method,
          path: `${target.pathname || '/'}${target.search}`,
          headers,
          timeout: idleTimeoutMs,
          agent,
        }, onResponse);
        forwarded.once('close', () => agent.destroy());
        relay(forwarded);
        socket.resume();
      }).catch(() => {
        if (!response.headersSent) response.writeHead(502, { connection: 'close' });
        if (!response.writableEnded) response.end('profile_gateway_upstream_error');
      });
      return;
    }
    headers['proxy-authorization'] = upstreamAuthorization;
    relay(httpRequest({
      host: upstream.host,
      port: upstream.port,
      method: request.method,
      path: target.toString(),
      headers,
      timeout: idleTimeoutMs,
    }, onResponse));
  });

  server.maxConnections = maxConnections;
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.setTimeout(idleTimeoutMs, () => socket.destroy(new Error('profile_gateway_idle_timeout')));
    socket.once('close', () => sockets.delete(socket));
  });

  server.on('connect', (request: IncomingMessage, client: Socket, head: Buffer) => {
    if (!authorized(request.headers['proxy-authorization'])) {
      rejectedConnections += 1;
      client.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="Apex browser profile"\r\nConnection: close\r\n\r\n');
      return;
    }
    if (!enter()) {
      client.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      return;
    }
    const target = String(request.url || '');
    const targetMatch = target.match(/^([^\s/:]+):(\d{1,5})$/);
    if (!targetMatch) {
      leave();
      client.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      return;
    }
    const targetHost = targetMatch[1];
    const targetPort = Number(targetMatch[2]);
    if (!Number.isSafeInteger(targetPort) || targetPort < 1 || targetPort > 65535) {
      leave();
      client.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      return;
    }
    if (upstream.protocol === 'socks5h') {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        leave();
      };
      void connectSocks5({ upstream, targetHost, targetPort, timeoutMs: idleTimeoutMs }).then((upstreamSocket) => {
        sockets.add(upstreamSocket);
        const count = (chunk: Buffer) => { totalBytes += chunk.length; };
        client.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: Apex\r\n\r\n');
        if (head.length) {
          totalBytes += head.length;
          upstreamSocket.write(head);
        }
        client.on('data', count);
        upstreamSocket.on('data', count);
        upstreamSocket.once('error', () => {
          if (!client.destroyed) client.destroy();
          finish();
        });
        upstreamSocket.once('close', () => {
          sockets.delete(upstreamSocket);
          finish();
        });
        client.once('close', () => {
          upstreamSocket.destroy();
          finish();
        });
        upstreamSocket.pipe(client);
        client.pipe(upstreamSocket);
        upstreamSocket.resume();
      }).catch(() => {
        if (!client.destroyed) client.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
        finish();
      });
      return;
    }
    const upstreamSocket = net.connect({ host: upstream.host, port: upstream.port });
    sockets.add(upstreamSocket);
    let settled = false;
    let responseHeader = Buffer.alloc(0);
    const finish = () => {
      if (settled) return;
      settled = true;
      sockets.delete(upstreamSocket);
      leave();
    };
    const count = (chunk: Buffer) => {
      totalBytes += chunk.length;
    };
    client.on('data', count);
    upstreamSocket.setTimeout(idleTimeoutMs, () => upstreamSocket.destroy(new Error('profile_gateway_idle_timeout')));
    upstreamSocket.once('connect', () => {
      upstreamSocket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\nProxy-Authorization: ${upstreamAuthorization}\r\nConnection: keep-alive\r\n\r\n`);
    });
    const onHandshake = (chunk: Buffer) => {
      responseHeader = Buffer.concat([responseHeader, chunk]);
      const boundary = responseHeader.indexOf('\r\n\r\n');
      if (boundary < 0) {
        if (responseHeader.length > PROFILE_PROXY_MAX_HEADER_BYTES) {
          upstreamSocket.destroy(new Error('profile_gateway_header_limit'));
        }
        return;
      }
      if (boundary + 4 > PROFILE_PROXY_MAX_HEADER_BYTES) {
        upstreamSocket.destroy(new Error('profile_gateway_header_limit'));
        return;
      }
      upstreamSocket.off('data', onHandshake);
      const header = responseHeader.subarray(0, boundary + 4).toString('latin1');
      if (!/^HTTP\/1\.[01] 200\b/.test(header)) {
        client.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
        upstreamSocket.destroy();
        return;
      }
      client.write('HTTP/1.1 200 Connection Established\r\nProxy-Agent: Apex\r\n\r\n');
      const remainder = responseHeader.subarray(boundary + 4);
      if (remainder.length) {
        totalBytes += remainder.length;
        client.write(remainder);
      }
      if (head.length) {
        totalBytes += head.length;
        upstreamSocket.write(head);
      }
      upstreamSocket.on('data', count);
      upstreamSocket.pipe(client);
      client.pipe(upstreamSocket);
    };
    upstreamSocket.on('data', onHandshake);
    upstreamSocket.once('error', () => {
      if (!client.destroyed) client.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
      finish();
    });
    upstreamSocket.once('close', finish);
    client.once('close', () => {
      upstreamSocket.destroy();
      finish();
    });
  });

  return {
    async start(): Promise<ProfileProxyGatewayEndpoint> {
      if (endpoint) return { ...endpoint };
      if (stopping) throw new Error('profile_gateway_stopped');
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
          server.off('error', reject);
          resolve();
        });
      });
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('profile_gateway_bind_failed');
      endpoint = { host: '127.0.0.1', port: address.port, clientAuthorization };
      return { ...endpoint };
    },

    async stop(): Promise<void> {
      if (stopping) return;
      stopping = true;
      for (const socket of sockets) socket.destroy();
      sockets.clear();
      if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
      endpoint = null;
      activeConnections = 0;
    },

    getPublicStats() {
      return {
        profileId,
        activeConnections,
        totalConnections,
        rejectedConnections,
        totalBytes,
        maxConnections,
      };
    },
  };
}
