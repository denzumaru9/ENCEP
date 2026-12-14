import http from 'http';
import { randomBytes } from 'node:crypto';
import { loadConfig } from './config.js';
import { getDb, disconnectDb } from './services/db-service.js';
import { getRedisPublisher, getRedisSubscriber, disconnectRedis } from './services/redis-service.js';
import { EventBus } from './services/event-bus.js';
import { SessionGateway } from './services/session-gateway.js';
import { HookReceiver } from './services/hook-receiver.js';
import { FileWatcher } from './services/file-watcher.js';
import { WebSocketServer } from './services/websocket-server.js';
import { createAdapter } from './adapters/index.js';
import { AGENT_ROLES } from '@encep/shared';
import type { PrismaClient } from '@prisma/client';
import { OwnerIdentityStore } from './auth/owner-identity-store.js';
import { OwnerPasskeyHttpController } from './auth/owner-passkey-http-controller.js';
import { OwnerGithubOAuthController } from './auth/owner-github-oauth-controller.js';
import { OwnerToolAuthorizationHttpController } from './auth/owner-tool-authorization-http-controller.js';
import { RedisAuthRateLimit } from './auth/auth-rate-limiter.js';

async function main() {
  const config = loadConfig();
  const hookSecret = process.env.ENCEP_HOOK_SECRET || randomBytes(32).toString('hex');
  process.env.ENCEP_HOOK_SECRET = hookSecret;
  if (!(process.env.ENCEP_ACCESS_TOKEN)) {
    console.warn('[ENCEP] WARNING: ENCEP_ACCESS_TOKEN is not set; WebSocket access is unauthenticated. Keep the forwarded port private.');
  }
  console.log('[ENCEP] Starting Session Gateway...');

  // Initialize core services
  const db = getDb();
  const redisPub = getRedisPublisher(config.REDIS_URL);
  const redisSub = getRedisSubscriber(config.REDIS_URL);

  await db.$queryRaw`SELECT 1`;
  console.log('[ENCEP] PostgreSQL connected');
  await redisPub.ping();
  console.log('[ENCEP] Redis connected');

  // Build service graph
  const eventBus = new EventBus(redisPub, redisSub);
  const adapter = await createAdapter(config.ENCEP_ADAPTER);
  const sessionGateway = new SessionGateway(adapter, eventBus, db);
  const hookReceiver = new HookReceiver(eventBus, hookSecret);
  hookReceiver.setDb(db);
  const fileWatcher = new FileWatcher(eventBus);

  const authRateLimit = new RedisAuthRateLimit(redisPub);

  // Owner passkey routes are enabled only with a complete, validated RP configuration.
  const passkeyController = config.ENCEP_WEBAUTHN_RP_ID &&
    config.ENCEP_WEBAUTHN_RP_NAME && config.ENCEP_WEBAUTHN_ORIGIN
    ? new OwnerPasskeyHttpController(db, {
        rpID: config.ENCEP_WEBAUTHN_RP_ID,
        rpName: config.ENCEP_WEBAUTHN_RP_NAME,
        origin: config.ENCEP_WEBAUTHN_ORIGIN,
      }, authRateLimit)
    : null;

  const ownerGithubOAuthController = config.ENCEP_GITHUB_CLIENT_ID &&
    config.ENCEP_GITHUB_CLIENT_SECRET && config.ENCEP_OWNER_GITHUB_ID &&
    config.ENCEP_GITHUB_CALLBACK_URL && config.ENCEP_WEB_ORIGIN &&
    config.ENCEP_OAUTH_PKCE_SECRET
    ? new OwnerGithubOAuthController(db, {
        clientId: config.ENCEP_GITHUB_CLIENT_ID,
        clientSecret: config.ENCEP_GITHUB_CLIENT_SECRET,
        expectedOwnerGithubId: config.ENCEP_OWNER_GITHUB_ID,
        callbackUrl: config.ENCEP_GITHUB_CALLBACK_URL,
        webOrigin: config.ENCEP_WEB_ORIGIN,
        pkceSecret: config.ENCEP_OAUTH_PKCE_SECRET,
      }, undefined, fetch, authRateLimit)
    : null;

  const ownerToolAuthorizationController = config.ENCEP_WEB_ORIGIN
    ? new OwnerToolAuthorizationHttpController(db, config.ENCEP_WEB_ORIGIN, authRateLimit)
    : null;

  // HTTP server handles owner passkeys, hooks, health checks, and WebSocket upgrades.
  const hookHandler = hookReceiver.handler();
  const httpServer = http.createServer((req, res) => {
    if (ownerGithubOAuthController?.handles(req.url)) {
      void ownerGithubOAuthController.handle(req, res);
      return;
    }
    if (ownerToolAuthorizationController?.handles(req.url)) {
      void ownerToolAuthorizationController.handle(req, res);
      return;
    }
    if (passkeyController?.handles(req.url)) {
      void passkeyController.handle(req, res);
      return;
    }
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ status: 'ok', adapter: config.ENCEP_ADAPTER }));
      return;
    }
    if (req.url === '/hooks/event') {
      hookHandler(req, res);
      return;
    }
    // Socket.IO owns its own HTTP request handler for /socket.io/.
    if (!req.url?.startsWith('/socket.io/')) {
      res.writeHead(404);
      res.end();
    }
  });

  const wsServer = new WebSocketServer(httpServer, eventBus, config.ENCEP_WEB_ORIGIN);
  wsServer.setSessionGateway(sessionGateway);
  wsServer.setDb(db);
  wsServer.setOwnerIdentityStore(new OwnerIdentityStore(db));

  // Recover sessions left ACTIVE by an unclean shutdown. They can be resumed on demand.
  await db.session.updateMany({ where: { status: 'ACTIVE' }, data: { status: 'IDLE' } });

  // Seed agent metadata (for UI display)
  await seedAgentMetadata(db);

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      httpServer.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      httpServer.off('error', onError);
      resolve();
    };
    httpServer.once('error', onError);
    httpServer.once('listening', onListening);
    httpServer.listen(config.ENCEP_ORCHESTRATOR_PORT);
  });
  console.log(`[ENCEP] Session Gateway on port ${config.ENCEP_ORCHESTRATOR_PORT}`);

  if (config.ENCEP_ADAPTER === 'claude') {
    fileWatcher.start();
  }
  console.log('[ENCEP] Ready — awaiting user messages');

  // Graceful shutdown
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('[ENCEP] Shutting down...');
    const timeout = setTimeout(() => process.exit(1), 30_000);
    try {
      fileWatcher.stop();
      await sessionGateway.stopAll();
      await wsServer.close();
      await disconnectRedis();
      await disconnectDb();
      clearTimeout(timeout);
      process.exit(0);
    } catch (error) {
      console.error('[ENCEP] Shutdown error:', error);
      process.exit(1);
    }
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

/** Seed all agent metadata in DB so UI can display them from boot */
async function seedAgentMetadata(db: PrismaClient) {
  // Reset all agents to OFFLINE on boot
  await db.agent.updateMany({
    data: { status: 'OFFLINE', sessionId: null, taskId: null },
  });

  // Upsert all MVP agents as IDLE
  const mvpAgents = AGENT_ROLES.filter(r => r.mvpActive);
  for (const role of mvpAgents) {
    await db.agent.upsert({
      where: { configId: role.id },
      update: { status: 'IDLE' },
      create: {
        configId: role.id,
        name: role.name,
        role: role.role,
        icon: role.icon,
        status: 'IDLE',
      },
    });
  }
  console.log(`[ENCEP] ${mvpAgents.length} agents seeded`);
}

main().catch((err) => {
  console.error('[ENCEP] Fatal error:', err);
  process.exit(1);
});
