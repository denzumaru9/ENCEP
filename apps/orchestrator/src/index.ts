import http from 'http';
import { randomBytes } from 'node:crypto';
import { CreatorAuthService } from './security/creator-auth-service.js';
import { createCreatorAuthHandler } from './security/http-handler.js';
import { CreatorIntelligenceService } from './services/creator-intelligence-service.js';
import { KnowledgeService } from './services/knowledge-service.js';
import { ProviderConnectionService } from './services/provider-connection-service.js';
import { OpportunityService } from './services/opportunity-service.js';
import { ProductServiceBlueprintService } from './services/product-service-blueprint-service.js';
import { MarketingDraftService } from './services/marketing-draft-service.js';
import { BackgroundTaskService } from './services/background-task-service.js';
import { BackgroundTaskWorker } from './services/background-task-worker.js';
import { createCreatorIntelligenceHandler } from './services/creator-intelligence-handler.js';
import { loadConfig } from './config.js';
import { getDb, disconnectDb } from './services/db-service.js';
import { getRedisPublisher, getRedisSubscriber, disconnectRedis } from './services/redis-service.js';
import { EventBus } from './services/event-bus.js';
import { SessionGateway } from './services/session-gateway.js';
import { HookReceiver } from './services/hook-receiver.js';
import { FileWatcher } from './services/file-watcher.js';
import { WebSocketServer } from './services/websocket-server.js';
import { createAdapter } from './adapters/index.js';
import { AGENT_ROLES } from '@aicomp/shared';
import type { PrismaClient } from '@prisma/client';
import { installStartupSignalLatch } from './services/startup-signal-latch.js';

async function main() {
  const signalLatch = installStartupSignalLatch();

  const config = loadConfig();
  const db = getDb();
  const authService = new CreatorAuthService(db, config.AICOMP_AUTH_SECRET, config.AICOMP_ALLOW_PUBLIC_REGISTRATION === 'true', config.AICOMP_CREATOR_BOOTSTRAP_TOKEN);
  const hookSecret = process.env.AICOMP_HOOK_SECRET || randomBytes(32).toString('hex');
  process.env.AICOMP_HOOK_SECRET = hookSecret;
  console.log('[AIComp] Starting Session Gateway...');

  const redisPub = getRedisPublisher(config.REDIS_URL);
  const redisSub = getRedisSubscriber(config.REDIS_URL);

  await db.$queryRaw`SELECT 1`;
  console.log('[AIComp] PostgreSQL connected');
  await redisPub.ping();
  console.log('[AIComp] Redis connected');

  const eventBus = new EventBus(redisPub, redisSub);
  const adapter = await createAdapter(config.AICOMP_ADAPTER);
  const sessionGateway = new SessionGateway(adapter, eventBus, db);
  const authHandler = createCreatorAuthHandler(db, authService, (creatorId) => sessionGateway.stopCreatorSessions(creatorId), redisPub);
  const creatorIntelligence = new CreatorIntelligenceService(db);
  const knowledgeService = new KnowledgeService(db);
  const providerConnectionService = new ProviderConnectionService(db);
  const opportunityService = new OpportunityService(db);
  const productBlueprintService = new ProductServiceBlueprintService(db);
  const marketingDraftService = new MarketingDraftService(db);
  const backgroundTaskService = new BackgroundTaskService(db);
  const backgroundTaskWorker = config.AICOMP_BACKGROUND_WORKER_ENABLED === 'true'
    ? new BackgroundTaskWorker(db, config.AICOMP_BACKGROUND_WORKER_ID || `worker-${process.pid}`)
    : null;
  const creatorIntelligenceHandler = createCreatorIntelligenceHandler(db, authService, creatorIntelligence, knowledgeService, providerConnectionService, opportunityService, productBlueprintService, marketingDraftService, backgroundTaskService);
  const hookReceiver = new HookReceiver(eventBus, hookSecret);
  hookReceiver.setDb(db);
  const fileWatcher = new FileWatcher(eventBus);

  const hookHandler = hookReceiver.handler();
  const httpServer = http.createServer((req, res) => {
    void authHandler(req, res).then(async (handled) => {
      if (handled) return;
      if (await creatorIntelligenceHandler(req, res)) return;
      if (req.method === 'GET' && req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ status: 'ok', adapter: config.AICOMP_ADAPTER,
          backgroundWorker: backgroundTaskWorker ? 'embedded' : 'external',
          backgroundWorkerReady: backgroundTaskWorker ? backgroundTaskWorker.isReady() : null }));
        return;
      }
      if (req.url === '/hooks/event') {
        hookHandler(req, res);
        return;
      }
      if (!req.url?.startsWith('/socket.io/')) {
        res.writeHead(404);
        res.end();
      }
    }).catch((error) => {
      console.error('[AIComp] HTTP handler failed:', error);
      if (!res.headersSent) { res.writeHead(500); res.end(); }
    });
  });

  const wsServer = new WebSocketServer(httpServer, eventBus);
  wsServer.setSessionGateway(sessionGateway);
  wsServer.setDb(db);
  wsServer.setAuthService(authService);
  await db.session.updateMany({ where: { status: 'ACTIVE' }, data: { status: 'IDLE' } });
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
    httpServer.listen(config.AICOMP_ORCHESTRATOR_PORT);
  });
  console.log(`[AIComp] Session Gateway on port ${config.AICOMP_ORCHESTRATOR_PORT}`);
  backgroundTaskWorker?.start();

  if (config.AICOMP_ADAPTER === 'claude') fileWatcher.start();
  console.log('[AIComp] Ready — awaiting user messages');

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('[AIComp] Shutting down...');
    const timeout = setTimeout(() => process.exit(1), 30_000);
    try {
      fileWatcher.stop();
      await backgroundTaskWorker?.stop();
      await sessionGateway.stopAll();
      await wsServer.close();
      await disconnectRedis();
      await disconnectDb();
      clearTimeout(timeout);
      process.exit(0);
    } catch (error) {
      console.error('[AIComp] Shutdown error:', error);
      process.exit(1);
    }
  };

  const startupSignal = signalLatch.activate(() => void shutdown());
  if (startupSignal) void shutdown();
}

async function seedAgentMetadata(db: PrismaClient) {
  await db.agent.updateMany({ data: { status: 'OFFLINE', sessionId: null, taskId: null } });
  const mvpAgents = AGENT_ROLES.filter(r => r.mvpActive);
  for (const role of mvpAgents) {
    await db.agent.upsert({
      where: { configId: role.id },
      update: { status: 'IDLE' },
      create: { configId: role.id, name: role.name, role: role.role, icon: role.icon, status: 'IDLE' },
    });
  }
  console.log(`[AIComp] ${mvpAgents.length} agents seeded`);
}

main().catch((err) => {
  console.error('[AIComp] Fatal error:', err);
  process.exit(1);
});
