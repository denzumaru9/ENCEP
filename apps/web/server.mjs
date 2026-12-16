import { createServer } from 'node:http';
import { request as httpsRequest } from 'node:https';
import next from 'next';

const args = process.argv.slice(2);
const hostnameFlag = args.indexOf('--hostname');
const hostname = hostnameFlag >= 0 ? (args[hostnameFlag + 1] || '0.0.0.0') : '0.0.0.0';
const port = Number(process.env.PORT || 3000);

function socketProxyTarget(req) {
  const configuredOrigin = process.env.ENCEP_ORCHESTRATOR_URL;
  const trustedOrigin = process.env.ENCEP_AUTH_ORIGIN;
  if (!configuredOrigin || !trustedOrigin || req.headers.origin !== trustedOrigin) return null;

  try {
    const trusted = new URL(trustedOrigin);
    const target = new URL(configuredOrigin);
    if (trusted.protocol !== 'https:' || trusted.origin !== trustedOrigin ||
        target.protocol !== 'https:' || target.origin !== configuredOrigin ||
        target.pathname !== '/' || target.search || target.hash ||
        target.username || target.password) return null;
    return target;
  } catch {
    return null;
  }
}

function writeSocketError(socket, status, message) {
  const body = JSON.stringify({ error: message });
  socket.end(
    `HTTP/1.1 ${status} ${status === 403 ? 'Forbidden' : 'Bad Gateway'}\r\n` +
    'Connection: close\r\n' +
    'Content-Type: application/json; charset=utf-8\r\n' +
    `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n` +
    body,
  );
}

function proxySocketUpgrade(req, socket, head) {
  const requestUrl = new URL(req.url || '/', 'http://encep.invalid');
  if (req.method !== 'GET' ||
      (requestUrl.pathname !== '/socket.io' && !requestUrl.pathname.startsWith('/socket.io/'))) {
    socket.destroy();
    return;
  }

  const target = socketProxyTarget(req);
  if (!target) {
    writeSocketError(socket, 403, 'Untrusted WebSocket origin or missing HTTPS upstream configuration');
    return;
  }

  const headers = { ...req.headers, host: target.host };
  headers['x-forwarded-host'] = req.headers.host || '';
  headers['x-forwarded-proto'] = 'https';

  const upstream = httpsRequest({
    protocol: 'https:',
    hostname: target.hostname,
    port: target.port || 443,
    method: 'GET',
    path: requestUrl.pathname + requestUrl.search,
    headers,
  });

  upstream.on('upgrade', (response, upstreamSocket, upstreamHead) => {
    socket.write(`HTTP/${response.httpVersion} ${response.statusCode} ${response.statusMessage || 'Switching Protocols'}\r\n`);
    for (let i = 0; i < response.rawHeaders.length; i += 2) {
      socket.write(`${response.rawHeaders[i]}: ${response.rawHeaders[i + 1]}\r\n`);
    }
    socket.write('\r\n');
    if (upstreamHead.length) socket.write(upstreamHead);
    if (head.length) upstreamSocket.write(head);

    socket.on('error', () => upstreamSocket.destroy());
    upstreamSocket.on('error', () => socket.destroy());
    socket.on('close', () => upstreamSocket.destroy());
    upstreamSocket.on('close', () => socket.destroy());
    upstreamSocket.pipe(socket);
    socket.pipe(upstreamSocket);
  });

  upstream.on('response', (response) => {
    socket.write(`HTTP/${response.httpVersion} ${response.statusCode} ${response.statusMessage || 'Upstream Rejected'}\r\n`);
    for (let i = 0; i < response.rawHeaders.length; i += 2) {
      socket.write(`${response.rawHeaders[i]}: ${response.rawHeaders[i + 1]}\r\n`);
    }
    socket.write('\r\n');
    response.pipe(socket);
  });

  upstream.on('error', () => {
    if (!socket.destroyed) writeSocketError(socket, 502, 'ENCEP realtime service is unavailable');
  });
  socket.on('close', () => upstream.destroy());
  upstream.end();
}

const app = next({ dev: false, hostname, port });
const handle = app.getRequestHandler();
await app.prepare();

const server = createServer((req, res) => {
  void handle(req, res);
});
server.on('upgrade', proxySocketUpgrade);
server.listen(port, hostname, () => {
  console.log(`[ENCEP Web] Ready on ${hostname}:${port}; same-origin Socket.IO proxy enabled`);
});

const shutdown = () => {
  server.close(() => {
    void app.close().finally(() => process.exit(0));
  });
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
