import type { IncomingMessage, ServerResponse } from 'node:http';
import type { PrismaClient } from '@prisma/client';
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { OwnerIdentityStore } from './owner-identity-store.js';
import { checkAuthRateLimit, type AuthRateLimit } from './auth-rate-limiter.js';
import { OwnerPasskeyService, type WebAuthnRelyingParty } from './owner-passkey-service.js';

const SESSION_COOKIE = 'encep_owner_session';
const MAX_BODY_BYTES = 64 * 1024;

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
  catch { throw new Error('Invalid JSON request body'); }
}

export function extractWebAuthnChallenge(response: unknown, expectedType: 'webauthn.create' | 'webauthn.get'): string {
  if (!response || typeof response !== 'object') throw new Error('Invalid WebAuthn response');
  const responseObject = (response as { response?: unknown }).response;
  if (!responseObject || typeof responseObject !== 'object') throw new Error('Invalid WebAuthn response');
  const clientDataJSON = (responseObject as { clientDataJSON?: unknown }).clientDataJSON;
  if (typeof clientDataJSON !== 'string' || clientDataJSON.length > 16_384) {
    throw new Error('Invalid WebAuthn client data');
  }
  let clientData: unknown;
  try { clientData = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString('utf8')) as unknown; }
  catch { throw new Error('Invalid WebAuthn client data'); }
  if (!clientData || typeof clientData !== 'object') throw new Error('Invalid WebAuthn client data');
  const data = clientData as { challenge?: unknown; type?: unknown };
  if (data.type !== expectedType || typeof data.challenge !== 'string' ||
      data.challenge.length < 16 || data.challenge.length > 1024) {
    throw new Error('WebAuthn challenge or ceremony type is invalid');
  }
  return data.challenge;
}

/**
 * HTTP boundary for owner-authenticated passkey registration and step-up.
 * It deliberately does not create sessions: only verified OAuth may do so.
 */
export class OwnerPasskeyHttpController {
  private readonly identityStore: OwnerIdentityStore;
  private readonly passkeys: OwnerPasskeyService;
  private readonly origin: string;

  constructor(prisma: PrismaClient, relyingParty: WebAuthnRelyingParty, private readonly rateLimit?: AuthRateLimit) {
    this.identityStore = new OwnerIdentityStore(prisma);
    this.passkeys = new OwnerPasskeyService(prisma, relyingParty);
    this.origin = relyingParty.origin;
  }

  handles(url: string | undefined): boolean {
    return Boolean(url && url.split('?')[0].startsWith('/auth/passkeys/'));
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = (req.url ?? '').split('?')[0];
    const routes = new Set([
      '/auth/passkeys/register/options',
      '/auth/passkeys/register/verify',
      '/auth/passkeys/step-up/options',
      '/auth/passkeys/step-up/verify',
    ]);
    if (!routes.has(path)) {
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
      const allowed = await checkAuthRateLimit(this.rateLimit, req, `passkey:${path}`, 12, 5 * 60 * 1000);
      if (!allowed) {
        sendJson(res, 429, { error: 'Too many passkey requests; retry later' });
        return;
      }
    } catch {
      sendJson(res, 503, { error: 'Authentication protection is temporarily unavailable' });
      return;
    }

    try {
      const token = readCookie(req.headers.cookie, SESSION_COOKIE);
      if (!token) {
        sendJson(res, 401, { error: 'Owner session required' });
        return;
      }
      const principal = await this.identityStore.resolveSession(token);
      if (!principal) {
        sendJson(res, 401, { error: 'Owner session invalid or expired' });
        return;
      }
      const csrf = req.headers['x-csrf-token'];
      if (typeof csrf !== 'string' ||
          !(await this.identityStore.verifyCsrfToken(principal.sessionId, csrf))) {
        sendJson(res, 403, { error: 'CSRF validation failed' });
        return;
      }

      if (path.endsWith('/options')) {
        const options = path.includes('/register/')
          ? await this.passkeys.beginRegistration(principal.ownerIdentityId, principal.sessionId)
          : await this.passkeys.beginStepUp(principal.ownerIdentityId, principal.sessionId);
        sendJson(res, 200, options);
        return;
      }

      const body = await readJson(req);
      if (!body || typeof body !== 'object' || !('response' in body)) {
        sendJson(res, 400, { error: 'A WebAuthn response is required' });
        return;
      }
      const response = (body as { response: unknown }).response;
      if (path.includes('/register/')) {
        const challenge = extractWebAuthnChallenge(response, 'webauthn.create');
        await this.passkeys.completeRegistration(
          principal.ownerIdentityId, principal.sessionId, challenge,
          response as RegistrationResponseJSON,
        );
      } else {
        const challenge = extractWebAuthnChallenge(response, 'webauthn.get');
        await this.passkeys.completeStepUp(
          principal.ownerIdentityId, principal.sessionId, challenge,
          response as AuthenticationResponseJSON,
        );
      }
      sendJson(res, 200, { verified: true });
    } catch (error) {
      if (error instanceof Error && error.message === 'Request body too large') {
        sendJson(res, 413, { error: 'Request body too large' });
        return;
      }
      sendJson(res, 400, { error: 'Passkey request could not be completed' });
    }
  }
}
