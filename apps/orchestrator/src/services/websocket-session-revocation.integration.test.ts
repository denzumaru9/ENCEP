import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import { createOwnerAuthHandler } from '../auth/owner-auth-http.js';
import { WebSocketServer } from './websocket-server.js';

const ORIGIN = 'https://encep.example.test';

describe('HTTP logout and live WebSocket session revocation', () => {
  it('disconnects only the socket belonging to the logged-out session', async () => {
    const envKeys = ['ENCEP_AUTH_ORIGIN', 'ENCEP_WEBAUTHN_RP_ID', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'GITHUB_OWNER_ID', 'GITHUB_CALLBACK_URL', 'NODE_ENV'] as const;
    const previousEnv = new Map(envKeys.map((key) => [key, process.env[key]]));
    process.env.ENCEP_AUTH_ORIGIN = ORIGIN;
    process.env.ENCEP_WEBAUTHN_RP_ID = 'example.test';
    process.env.GITHUB_CLIENT_ID = 'test-client-id';
    process.env.GITHUB_CLIENT_SECRET = 'test-client-secret';
    process.env.GITHUB_OWNER_ID = '123456';
    process.env.GITHUB_CALLBACK_URL = ORIGIN + '/auth/github/callback';
    process.env.NODE_ENV = 'test';

    const sessions = new Map([
      ['token-a', { sessionId: 'session-a', ownerIdentityId: 'owner-1', providerUserId: '123456', providerLogin: 'owner' }],
      ['token-b', { sessionId: 'session-b', ownerIdentityId: 'owner-1', providerUserId: '123456', providerLogin: 'owner' }],
    ]);
    const store = {
      resolveSession: async (token: string) => sessions.get(token) ?? null,
      verifyCsrfToken: async (token: string, csrf: string) =>
        (token === 'token-a' || token === 'token-b') && csrf === 'csrf-valid',
      revokeSession: async (token: string) => sessions.delete(token),
      recordAuthAudit: async () => undefined,
    };
    const eventBus = {
      getHistory: async () => [],
      subscribe: async () => undefined,
    };
    let wsServer: WebSocketServer | null = null;
    const authHandler = createOwnerAuthHandler(store as never, (sessionId) => {
      wsServer?.disconnectOwnerSession(sessionId);
    });
    const httpServer = createServer(async (req, res) => {
      if (await authHandler(req, res)) return;
      res.writeHead(404);
      res.end();
    });
    wsServer = new WebSocketServer(httpServer, eventBus as never);
    wsServer.setOwnerIdentityStore(store as never);

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const address = httpServer.address();
    if (!address || typeof address === 'string') throw new Error('Test server failed to bind');
    const baseUrl = `http://127.0.0.1:${address.port}`;
    let clientA: Socket | undefined;
    let clientB: Socket | undefined;

    const connect = (token: string) => new Promise<Socket>((resolve, reject) => {
      const client = io(baseUrl, {
        transports: ['websocket'],
        reconnection: false,
        timeout: 5000,
        extraHeaders: { Cookie: `encep_owner_session=${token}`, Origin: ORIGIN },
      });
      client.once('connect', () => resolve(client));
      client.once('connect_error', reject);
    });

    try {
      clientA = await connect('token-a');
      clientB = await connect('token-b');
      expect(clientA.connected).toBe(true);
      expect(clientB.connected).toBe(true);

      const disconnectedA = new Promise<string>((resolve) => {
        clientA!.once('disconnect', resolve);
      });
      const response = await fetch(baseUrl + '/auth/logout', {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'X-ENCEP-CSRF': 'csrf-valid',
          Cookie: 'encep_owner_session=token-a; encep_csrf=csrf-valid',
        },
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ authenticated: false });
      await expect(disconnectedA).resolves.toBe('io server disconnect');
      expect(clientA.connected).toBe(false);
      expect(clientB.connected).toBe(true);
      expect(sessions.has('token-a')).toBe(false);
      expect(sessions.has('token-b')).toBe(true);
    } finally {
      clientA?.disconnect();
      clientB?.disconnect();
      await wsServer.close();
      for (const key of envKeys) {
        const value = previousEnv.get(key);
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
