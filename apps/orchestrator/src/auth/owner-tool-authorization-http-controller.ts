import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { PrismaClient } from '@prisma/client';
import { OwnerIdentityStore } from './owner-identity-store.js';
import { checkAuthRateLimit, type AuthRateLimit } from './auth-rate-limiter.js';
import { ToolAuthorizationManager } from '../ecep/tool-authorization-manager.js';
import { ToolRegistry } from '../ecep/tool-registry.js';

const SESSION_COOKIE = 'encep_owner_session';
const MAX_BODY_BYTES = 16 * 1024;

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try {
      const value = decodeURIComponent(part.slice(separator + 1).trim());
      return value.length > 0 ? value : null;
    } catch { return null; }
  }
  return null;
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(JSON.stringify(value));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new Error('Request body too large');
    chunks.push(buffer);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown; }
  catch { throw new Error('Invalid JSON body'); }
}

/** Owner-only workspace grant/revocation HTTP boundary. Approval issuance is
 * intentionally unavailable until concrete tools are registered and reviewed.
 */
export class OwnerToolAuthorizationHttpController {
  private readonly identities: OwnerIdentityStore;
  private readonly manager: ToolAuthorizationManager;

  constructor(private readonly prisma: PrismaClient, private readonly origin: string, private readonly rateLimit?: AuthRateLimit) {
    this.identities = new OwnerIdentityStore(prisma);
    this.manager = new ToolAuthorizationManager(prisma, new ToolRegistry());
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' || parsed.origin !== origin || parsed.pathname !== '/') {
      throw new Error('Owner tool authorization origin must be an exact HTTPS origin');
    }
  }

  handles(url: string | undefined): boolean {
    if (!url) return false;
    const path = url.split('?')[0];
    return path === '/auth/tools/grants' || path === '/auth/tools/grants/revoke';
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = (req.url ?? '').split('?')[0];
    if (!this.handles(req.url)) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }
    if (req.headers.origin !== this.origin) {
      sendJson(res, 403, { error: 'Origin rejected' });
      return;
    }

    try {
      const allowed = await checkAuthRateLimit(this.rateLimit, req, `workspace-grants:${path}`, 20, 5 * 60 * 1000);
      if (!allowed) {
        sendJson(res, 429, { error: 'Too many workspace authorization requests; retry later' });
        return;
      }
    } catch {
      sendJson(res, 503, { error: 'Authorization protection is temporarily unavailable' });
      return;
    }

    try {
      const token = readCookie(req.headers.cookie, SESSION_COOKIE);
      if (!token) {
        sendJson(res, 401, { error: 'Owner session required' });
        return;
      }
      const principal = await this.identities.resolveSession(token);
      if (!principal) {
        sendJson(res, 401, { error: 'Owner session invalid or expired' });
        return;
      }
      const csrf = req.headers['x-csrf-token'];
      if (typeof csrf !== 'string' ||
          !(await this.identities.verifyCsrfToken(principal.sessionId, csrf))) {
        sendJson(res, 403, { error: 'CSRF validation failed' });
        return;
      }

      const body = await readJson(req);
      if (!body || typeof body !== 'object') {
        sendJson(res, 400, { error: 'Invalid request body' });
        return;
      }
      const request = body as Record<string, unknown>;
      const verifiedPrincipal = {
        actorId: principal.ownerIdentityId,
        actorKind: 'project_owner' as const,
        sessionId: principal.sessionId,
      };
      const requestId = randomUUID();

      if (path === '/auth/tools/grants') {
        if (typeof request.workspaceId !== 'string' ||
            !Array.isArray(request.capabilities) ||
            !request.capabilities.every(value => typeof value === 'string') ||
            typeof request.expiresAt !== 'string') {
          sendJson(res, 400, { error: 'workspaceId, capabilities, and expiresAt are required' });
          return;
        }
        const expiresAt = new Date(request.expiresAt);
        if (!Number.isFinite(expiresAt.getTime())) {
          sendJson(res, 400, { error: 'Grant expiry must be a valid date' });
          return;
        }
        const grant = await this.manager.grantWorkspace(verifiedPrincipal, {
          workspaceId: request.workspaceId,
          capabilities: request.capabilities,
          expiresAt,
          requestId,
        });
        sendJson(res, 201, {
          id: grant.id,
          workspaceId: grant.projectId,
          capabilities: grant.capabilities,
          expiresAt: grant.expiresAt.toISOString(),
          revokedAt: grant.revokedAt?.toISOString() ?? null,
        });
        return;
      }

      if (typeof request.workspaceId !== 'string' || !request.workspaceId.trim()) {
        sendJson(res, 400, { error: 'workspaceId is required' });
        return;
      }
      const revoked = await this.manager.revokeWorkspace(
        verifiedPrincipal, request.workspaceId, requestId,
      );
      sendJson(res, 200, { revoked });
    } catch (error) {
      if (error instanceof Error && error.message === 'Request body too large') {
        sendJson(res, 413, { error: 'Request body too large' });
        return;
      }
      sendJson(res, 400, { error: 'Workspace authorization request could not be completed' });
    }
  }
}
