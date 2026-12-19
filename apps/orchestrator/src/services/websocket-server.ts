import { Server as SocketServer } from 'socket.io';
import type { Server as HttpServer } from 'http';
import type { AgentEvent } from '@encep/shared';
import { REDIS_CHANNELS, REDIS_STREAMS } from '@encep/shared';
import type { EventBus } from './event-bus.js';
import type { SessionGateway } from './session-gateway.js';
import type { PrismaClient } from '@prisma/client';
import { AGENT_ROLE_MAP } from '@encep/shared';
import type { OwnerIdentityStore } from '../auth/owner-identity-store.js';

const OWNER_SESSION_COOKIE = 'encep_owner_session';

function ownerRoom(ownerIdentityId: string): string {
  return `owner:${ownerIdentityId}`;
}

export async function loadOwnerAgentStatusSnapshot(
  db: Pick<PrismaClient, 'agent'> | null,
  ownerSessions: ReadonlyArray<{ sessionId: string }>,
): Promise<Array<{ configId: string; status: string }>> {
  if (!db) return [];
  const sessionIds = ownerSessions.map((session) => session.sessionId);
  if (!sessionIds.length) return [];
  return db.agent.findMany({
    where: { sessionId: { in: sessionIds } },
    select: { configId: true, status: true },
  });
}

export function filterAgentEventsForOwner(events: AgentEvent[], ownerIdentityId: string): AgentEvent[] {
  if (!ownerIdentityId) return [];
  return events.filter((event) => event.ownerIdentityId === ownerIdentityId);
}

export function isTrustedOwnerSocketOrigin(
  requestOrigin: string | undefined,
  configuredOrigin: string | undefined,
  nodeEnv: string | undefined,
): boolean {
  if (configuredOrigin && requestOrigin === configuredOrigin) return true;
  if (nodeEnv !== 'development' && nodeEnv !== 'test') return false;
  return requestOrigin === 'http://localhost:3000' || requestOrigin === 'http://localhost:3001' ||
    (typeof requestOrigin === 'string' && /^https:\/\/.*\.app\.github\.dev$/.test(requestOrigin));
}

export function disconnectOwnerSessionSockets(
  sockets: Iterable<{ data: { ownerPrincipal?: unknown }; disconnect(close?: boolean): void }>,
  sessionId: string,
): number {
  if (!sessionId) return 0;
  let disconnected = 0;
  for (const socket of sockets) {
    const principal = socket.data.ownerPrincipal as OwnerSocketPrincipal | undefined;
    if (principal?.sessionId !== sessionId) continue;
    socket.disconnect(true);
    disconnected += 1;
  }
  return disconnected;
}

export interface OwnerSocketPrincipal {
  /** Opaque DB session identifier; server-internal context for step-up checks. */
  sessionId: string;
  actorId: string;
  actorKind: 'project_owner';
  providerUserId: string;
}

export async function authenticateSocketCredentials(input: {
  ownerToken: string | null;
  ownerIdentityStore: OwnerIdentityStore | null;
}): Promise<OwnerSocketPrincipal> {
  if (!input.ownerToken) throw new Error('Authentication required');
  if (!input.ownerIdentityStore) throw new Error('Owner authentication is unavailable');
  const principal = await input.ownerIdentityStore.resolveSession(input.ownerToken);
  if (!principal) throw new Error('Owner session is invalid or expired');
  return {
    sessionId: principal.sessionId,
    actorId: principal.ownerIdentityId,
    actorKind: 'project_owner',
    providerUserId: principal.providerUserId,
  };
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(separator + 1).trim()); } catch { return null; }
  }
  return null;
}

export class WebSocketServer {
  private io: SocketServer;
  private sessionGateway: SessionGateway | null = null;
  private db: PrismaClient | null = null;
  private ownerIdentityStore: OwnerIdentityStore | null = null;

  constructor(
    httpServer: HttpServer,
    private eventBus: EventBus,
  ) {
    this.io = new SocketServer(httpServer, {
      cors: {
        origin: [process.env.ENCEP_AUTH_ORIGIN ?? '', ...(['development', 'test'].includes(process.env.NODE_ENV ?? '') ? ['http://localhost:3000', 'http://localhost:3001', /^https:\/\/.*\.app\.github\.dev$/] : [])],
        methods: ['GET', 'POST'],
        credentials: true,
      },
      maxHttpBufferSize: 1024 * 1024,
    });

    this.io.use(async (socket, next) => {
      try {
        const cookieToken = readCookie(socket.request.headers.cookie, OWNER_SESSION_COOKIE);
        const authorization = socket.handshake.headers.authorization;
        const bearerMatch = typeof authorization === 'string'
          ? /^Bearer\\s+(.+)$/i.exec(authorization.trim())
          : null;
        if (authorization && !bearerMatch) {
          next(new Error('Invalid authorization header'));
          return;
        }
        const bearerToken = bearerMatch?.[1]?.trim() || null;
        // Never accept ambiguous credentials or fall back from a failed cookie.
        if (cookieToken && bearerToken && cookieToken !== bearerToken) {
          next(new Error('Conflicting owner credentials'));
          return;
        }
        const ownerToken = cookieToken ?? bearerToken;
        const requestOrigin = socket.handshake.headers.origin;
        const isTrustedOwnerOrigin = isTrustedOwnerSocketOrigin(requestOrigin, process.env.ENCEP_AUTH_ORIGIN, process.env.NODE_ENV);
        // Browser cookie sessions remain origin-bound. Native Android clients
        // use the encrypted owner bearer token and do not send a browser Origin.
        if (cookieToken && !isTrustedOwnerOrigin) {
          next(new Error('Owner session origin rejected'));
          return;
        }
        socket.data.ownerPrincipal = await authenticateSocketCredentials({
          ownerToken,
          ownerIdentityStore: this.ownerIdentityStore,
        });
        next();
      } catch {
        next(new Error('Authentication failed'));
      }
    });

    this.setupHandlers();
  }

  /** Attach session gateway for routing chat messages */
  setSessionGateway(sg: SessionGateway): void {
    this.sessionGateway = sg;
  }

  /** Attach durable owner identity/session resolver before accepting authenticated sockets. */
  setOwnerIdentityStore(store: OwnerIdentityStore): void {
    this.ownerIdentityStore = store;
  }

  /** Attach DB for sending agent status snapshots on connect */
  setDb(db: PrismaClient): void {
    this.db = db;
  }

  private setupHandlers(): void {
    this.io.on('connection', async (socket) => {
      const ownerPrincipal = socket.data.ownerPrincipal as OwnerSocketPrincipal;
      await socket.join(ownerRoom(ownerPrincipal.actorId));
      console.log(`[WS] Client connected: ${socket.id}`);

      // Send recent event history on connect
      try {
        const history = await this.eventBus.getHistory(REDIS_STREAMS.EVENTS, '0', 50);
        socket.emit('event:history', filterAgentEventsForOwner(history, ownerPrincipal.actorId));
      } catch {
        // Redis might not have stream yet
      }

      // Resolve this Creator's sessions once; never expose the global agent pool.
      let ownerSessions: Array<{ sessionId: string; projectName: string; status: string }> = [];
      if (this.sessionGateway) {
        try {
          ownerSessions = await this.sessionGateway.listSessions(ownerPrincipal.actorId);
          socket.emit('session:list', ownerSessions);
        } catch {
          // Best effort; fail closed for the owner-scoped agent snapshot below.
        }
      } else {
        socket.emit('session:list', []);
      }

      // Agent rows are shared infrastructure records, so only disclose statuses
      // attached to sessions owned by the authenticated Creator.
      if (this.db) {
        try {
          const agents = await loadOwnerAgentStatusSnapshot(this.db, ownerSessions);
          socket.emit('agent:status-snapshot', agents);
        } catch {
          // Best effort
        }
      }

      // Handle user chat messages — route to SessionGateway
      socket.on('chat:message', async (data: {
        content: string;
        sessionId?: string;
        projectName?: string;
        targetAgent?: string;
      }) => {
        if (!data || typeof data.content !== 'string' || !data.content.trim() || data.content.length > 10000) {
          socket.emit('chat:error', { message: 'Message must contain 1–10000 characters' });
          return;
        }
        if (data.sessionId !== undefined && (typeof data.sessionId !== 'string' || !data.sessionId.trim())) {
          socket.emit('chat:error', { message: 'Invalid session ID' });
          return;
        }
        if (data.projectName !== undefined && (typeof data.projectName !== 'string' || data.projectName.length > 120)) {
          socket.emit('chat:error', { message: 'Project name must be 120 characters or fewer' });
          return;
        }
        if (data.targetAgent && !AGENT_ROLE_MAP.has(data.targetAgent)) {
          socket.emit('chat:error', { message: 'Unknown target agent' });
          return;
        }
        console.log(`[WS] Chat message (session: ${data.sessionId ?? 'new'}, project: ${data.projectName ?? 'default'}): ${data.content.slice(0, 80)}`);

        // Deliver the user's message only to sockets authenticated as this Creator.
        this.io.to(ownerRoom(ownerPrincipal.actorId)).emit('chat:user-message', data);

        if (!this.sessionGateway) {
          socket.emit('chat:error', { message: 'Session gateway not available' });
          return;
        }

        try {
          if (data.sessionId) {
            // Send to existing session
            await this.sessionGateway.sendMessage(ownerPrincipal.actorId, data.sessionId, data.content, data.targetAgent);
          } else {
  // Create a new session
  const projectName = data.projectName ?? 'default';
  const sessionId = await this.sessionGateway.createSession(ownerPrincipal.actorId, projectName, data.content, data.targetAgent);
  socket.emit('session:created', { sessionId, projectName });
}
        } catch (err) {
          console.error('[WS] Error routing message:', err);
          socket.emit('chat:error', { message: 'Failed to process message' });
        }
      });

      // Session management events
      socket.on('session:create', async (data: { projectName: string; message?: string }) => {
        if (!data || typeof data.projectName !== 'string' || !data.projectName.trim() || data.projectName.length > 120 || (data.message !== undefined && (typeof data.message !== 'string' || data.message.length > 10000))) {
          socket.emit('chat:error', { message: 'Project name must contain 1–120 characters' });
          return;
        }
        if (!this.sessionGateway) {
          socket.emit('chat:error', { message: 'Session gateway not available' });
          return;
        }
        try {
          const sessionId = await this.sessionGateway.createSession(ownerPrincipal.actorId, data.projectName, data.message ?? 'Hello');
          socket.emit('session:created', { sessionId, projectName: data.projectName });
        } catch (err) {
          console.error('[WS] Error creating session:', err);
          socket.emit('chat:error', { message: 'Failed to create session' });
        }
      });

      socket.on('session:switch', async (data: { sessionId: string }) => {
        if (!data || typeof data.sessionId !== 'string' || !data.sessionId.trim()) {
          socket.emit('chat:error', { message: 'A valid session ID is required' });
          return;
        }
        if (!this.sessionGateway) {
          socket.emit('chat:error', { message: 'Session gateway not available' });
          return;
        }
        try {
          if (await this.sessionGateway.hasStoredSession(ownerPrincipal.actorId, data.sessionId)) {
            socket.emit('session:switched', { sessionId: data.sessionId });
          } else {
            socket.emit('chat:error', { message: `Session ${data.sessionId} not found` });
          }
        } catch (err) {
          console.error('[WS] Error switching session:', err);
          socket.emit('chat:error', { message: 'Failed to switch session' });
        }
      });

      socket.on('session:stop', async (data: { sessionId: string }) => {
        if (!data || typeof data.sessionId !== 'string' || !data.sessionId.trim()) {
          socket.emit('chat:error', { message: 'A valid session ID is required' });
          return;
        }
        if (!this.sessionGateway) {
          socket.emit('chat:error', { message: 'Session gateway not available' });
          return;
        }
        try {
          await this.sessionGateway.stopSession(ownerPrincipal.actorId, data.sessionId);
          socket.emit('session:stopped', { sessionId: data.sessionId });
        } catch (err) {
          console.error('[WS] Error stopping session:', err);
          socket.emit('chat:error', { message: `Failed to stop session ${data.sessionId}` });
        }
      });

      socket.on('session:list', async () => {
        if (!this.sessionGateway) {
          socket.emit('session:list', []);
          return;
        }
        const sessions = await this.sessionGateway.listSessions(ownerPrincipal.actorId);
        socket.emit('session:list', sessions);
      });

      // Remote terminal launch is intentionally unsupported in Codespaces/web clients.
      // Users should open the integrated Codespaces terminal directly.
      socket.on('session:open-terminal', () => {
        socket.emit('chat:error', {
          message: 'Terminal launch is not available from the browser. Open the Codespaces Terminal tab instead.',
        });
      });

      socket.on('disconnect', () => {
        console.log(`[WS] Client disconnected: ${socket.id}`);
      });
    });

    // Redis events carry server-assigned ownership; events without it fail closed.
    this.eventBus.subscribe(REDIS_CHANNELS.EVENTS, (event: AgentEvent) => {
      if (typeof event.ownerIdentityId !== 'string' || !event.ownerIdentityId) return;
      this.io.to(ownerRoom(event.ownerIdentityId)).emit('agent:event', event);
    }).catch((error) => {
      console.error('[WS] Failed to subscribe to Redis events:', error);
    });
  }

  /** Immediately close every live socket authenticated with the revoked owner session. */
  disconnectOwnerSession(sessionId: string): number {
    return disconnectOwnerSessionSockets(this.io.sockets.sockets.values(), sessionId);
  }

  /** Broadcast an event only within one authenticated Creator's socket room. */
  broadcast(ownerIdentityId: string, eventName: string, data: unknown): void {
    if (!ownerIdentityId) return;
    this.io.to(ownerRoom(ownerIdentityId)).emit(eventName, data);
  }

  /** Get count of connected clients */
  get clientCount(): number {
    return this.io.engine.clientsCount;
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      this.io.close(() => resolve());
    });
  }
}
