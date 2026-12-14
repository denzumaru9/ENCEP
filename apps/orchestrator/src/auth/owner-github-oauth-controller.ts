import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { PrismaClient } from '@prisma/client';
import { OwnerIdentityStore } from './owner-identity-store.js';
import { checkAuthRateLimit, type AuthRateLimit } from './auth-rate-limiter.js';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export interface OwnerGithubOAuthConfig {
  clientId: string;
  clientSecret: string;
  expectedOwnerGithubId: string;
  callbackUrl: string;
  webOrigin: string;
  pkceSecret: string;
}

interface GithubTokenResponse {
  access_token?: string;
  token_type?: string;
  error?: string;
}

interface GithubUserResponse {
  id?: number;
  login?: string;
}

function exactHttpsUrl(value: string, label: string): URL {
  let parsed: URL;
  try { parsed = new URL(value); }
  catch { throw new Error(label + ' must be an absolute HTTPS URL'); }
  if (parsed.protocol !== 'https:' || parsed.origin !== value || parsed.pathname !== '/' ||
      parsed.search || parsed.hash || parsed.username || parsed.password) {
    throw new Error(label + ' must be an exact HTTPS origin');
  }
  return parsed;
}

function pkceVerifier(state: string, secret: string): string {
  return createHmac('sha256', secret).update(state, 'utf8').digest('base64url');
}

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

function sendRedirect(res: ServerResponse, location: string, cookies?: string[]): void {
  res.writeHead(302, {
    Location: location,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    ...(cookies ? { 'Set-Cookie': cookies } : {}),
  });
  res.end();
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

function sendError(res: ServerResponse, status: number, message: string, cookies?: string[]): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...(cookies ? { 'Set-Cookie': cookies } : {}),
  });
  res.end(JSON.stringify({ error: message }));
}

/**
 * GitHub OAuth bootstrap for the single configured repository owner.
 * OAuth credentials and the PKCE derivation secret remain server-side.
 */
export class OwnerGithubOAuthController {
  private readonly store: OwnerIdentityStore;
  private readonly callbackUrl: URL;
  private readonly webOrigin: URL;

  constructor(
    prisma: PrismaClient,
    private readonly config: OwnerGithubOAuthConfig,
    private readonly clock: () => Date = () => new Date(),
    private readonly request: typeof fetch = fetch,
    private readonly rateLimit?: AuthRateLimit,
  ) {
    if (!config.clientId.trim() || !config.clientSecret.trim() ||
        !/^\d+$/.test(config.expectedOwnerGithubId) || config.pkceSecret.length < 32) {
      throw new Error('GitHub OAuth configuration is incomplete or invalid');
    }
    this.webOrigin = exactHttpsUrl(config.webOrigin, 'ENCEP web origin');
    try { this.callbackUrl = new URL(config.callbackUrl); }
    catch { throw new Error('GitHub OAuth callback URL must be absolute'); }
    if (this.callbackUrl.protocol !== 'https:' || this.callbackUrl.username ||
        this.callbackUrl.password || this.callbackUrl.search || this.callbackUrl.hash ||
        this.callbackUrl.pathname !== '/auth/github/callback') {
      throw new Error('GitHub OAuth callback URL must be HTTPS and use /auth/github/callback');
    }
    if (this.callbackUrl.origin !== this.webOrigin.origin) {
      throw new Error('GitHub OAuth callback and web origin must share an HTTPS origin');
    }
    this.store = new OwnerIdentityStore(prisma);
  }

  handles(url: string | undefined): boolean {
    if (!url) return false;
    const path = url.split('?')[0];
    return path === '/auth/github/start' || path === '/auth/github/callback' || path === '/auth/logout' || path === '/auth/session';
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = (req.url ?? '').split('?')[0];
    if (!this.handles(req.url)) {
      sendError(res, 404, 'Not found');
      return;
    }
    try {
      const limit = path === '/auth/session' ? 60 : path === '/auth/logout' ? 10 : 10;
      const allowed = await checkAuthRateLimit(this.rateLimit, req, `owner-auth:${path}`, limit, 15 * 60 * 1000);
      if (!allowed) {
        sendError(res, 429, 'Too many authentication requests; retry later');
        return;
      }
    } catch {
      sendError(res, 503, 'Authentication protection is temporarily unavailable');
      return;
    }
    if (path === '/auth/session') {
      try { await this.sessionStatus(req, res); }
      catch { sendError(res, 503, 'Owner session status is temporarily unavailable'); }
      return;
    }
    if (path === '/auth/logout') {
      try { await this.logout(req, res); }
      catch { sendError(res, 400, 'Logout could not be completed'); }
      return;
    }
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      sendError(res, 405, 'Method not allowed');
      return;
    }
    try {
      if (path === '/auth/github/start') {
        await this.start(res);
        return;
      }
      await this.callback(req, res);
    } catch {
      const clearState = ['encep_oauth_state=; Path=/auth/github/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=0'];
      sendError(res, 400, 'GitHub authentication could not be completed',
        path === '/auth/github/callback' ? clearState : undefined);
    }
  }

  private async sessionStatus(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      sendError(res, 405, 'Method not allowed');
      return;
    }
    const origin = req.headers.origin;
    if (origin && origin !== this.webOrigin.origin) {
      sendError(res, 403, 'Origin rejected');
      return;
    }
    const token = readCookie(req.headers.cookie, 'encep_owner_session');
    if (!token) {
      sendJson(res, 200, { authenticated: false });
      return;
    }
    const principal = await this.store.resolveSession(token);
    if (!principal) {
      sendJson(res, 200, { authenticated: false });
      return;
    }
    sendJson(res, 200, {
      authenticated: true,
      ownerLogin: principal.providerLogin,
      stepUpAt: principal.stepUpAt?.toISOString() ?? null,
    });
  }

  private async logout(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      sendError(res, 405, 'Method not allowed');
      return;
    }
    if (req.headers.origin !== this.webOrigin.origin) {
      sendError(res, 403, 'Origin rejected');
      return;
    }
    const token = readCookie(req.headers.cookie, 'encep_owner_session');
    if (!token) {
      sendError(res, 401, 'Owner session required');
      return;
    }
    const principal = await this.store.resolveSession(token);
    const csrf = req.headers['x-csrf-token'];
    if (!principal || typeof csrf !== 'string' ||
        !(await this.store.verifyCsrfToken(principal.sessionId, csrf))) {
      sendError(res, 403, 'Session or CSRF validation failed');
      return;
    }
    if (!(await this.store.revokeSession(token, this.clock()))) {
      sendError(res, 401, 'Owner session is no longer active');
      return;
    }
    res.writeHead(204, {
      'Cache-Control': 'no-store',
      'Set-Cookie': [
        'encep_owner_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
        'encep_owner_csrf=; Path=/; Secure; SameSite=Lax; Max-Age=0',
      ],
    });
    res.end();
  }

  private async start(res: ServerResponse): Promise<void> {
    const now = this.clock();
    const state = randomBytes(32).toString('base64url');
    const verifier = pkceVerifier(state, this.config.pkceSecret);
    const challenge = createHash('sha256').update(verifier, 'utf8').digest('base64url');
    await this.store.createChallenge({
      challenge: state,
      purpose: 'oauth',
      expiresAt: new Date(now.getTime() + OAUTH_STATE_TTL_MS),
      now,
    });
    const authorize = new URL('https://github.com/login/oauth/authorize');
    authorize.searchParams.set('client_id', this.config.clientId);
    authorize.searchParams.set('redirect_uri', this.config.callbackUrl);
    authorize.searchParams.set('scope', 'read:user');
    authorize.searchParams.set('state', state);
    authorize.searchParams.set('code_challenge', challenge);
    authorize.searchParams.set('code_challenge_method', 'S256');
    sendRedirect(res, authorize.toString(), [
      `encep_oauth_state=${state}; Path=/auth/github/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(OAUTH_STATE_TTL_MS / 1000)}`,
    ]);
  }

  private async callback(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const parsed = new URL(req.url ?? '', this.webOrigin);
    const code = parsed.searchParams.get('code') ?? '';
    const state = parsed.searchParams.get('state') ?? '';
    if (!code || code.length > 2048 || !/^[A-Za-z0-9_-]{32,128}$/.test(state)) {
      sendError(res, 400, 'OAuth callback parameters are invalid', [
        'encep_oauth_state=; Path=/auth/github/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
      ]);
      return;
    }
    if (readCookie(req.headers.cookie, 'encep_oauth_state') !== state) {
      sendError(res, 400, 'OAuth browser state validation failed', [
        'encep_oauth_state=; Path=/auth/github/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
      ]);
      return;
    }

    const now = this.clock();
    if (!(await this.store.consumeChallenge(state, 'oauth', now))) {
      sendError(res, 400, 'OAuth state is invalid, expired, or already used', [
        'encep_oauth_state=; Path=/auth/github/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
      ]);
      return;
    }

    const tokenResponse = await this.request('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'ENCEP',
      },
      body: JSON.stringify({
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        code,
        redirect_uri: this.config.callbackUrl,
        code_verifier: pkceVerifier(state, this.config.pkceSecret),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!tokenResponse.ok) throw new Error('GitHub token exchange failed');
    const token = await tokenResponse.json() as GithubTokenResponse;
    if (!token.access_token || token.token_type?.toLowerCase() !== 'bearer') {
      throw new Error('GitHub did not issue a bearer token');
    }

    const userResponse = await this.request('https://api.github.com/user', {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token.access_token,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'ENCEP',
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!userResponse.ok) throw new Error('GitHub identity lookup failed');
    const user = await userResponse.json() as GithubUserResponse;
    if (!Number.isSafeInteger(user.id) || user.id! <= 0 ||
        typeof user.login !== 'string' || !user.login.trim()) {
      throw new Error('GitHub identity response is invalid');
    }
    const providerUserId = String(user.id);
    if (providerUserId !== this.config.expectedOwnerGithubId) {
      // Reuse the persistence boundary so rejected non-owner bootstrap attempts
      // are recorded without trusting a client-supplied actor identity.
      await this.store.bootstrapGithubOwner({
        providerUserId,
        providerLogin: user.login,
        expectedOwnerGithubId: this.config.expectedOwnerGithubId,
        now,
      });
      throw new Error('GitHub account is not the configured ENCEP owner');
    }

    let owner = await this.store.getOwner();
    if (!owner) {
      try {
        owner = await this.store.bootstrapGithubOwner({
          providerUserId,
          providerLogin: user.login,
          expectedOwnerGithubId: this.config.expectedOwnerGithubId,
          now,
        });
      } catch {
        owner = await this.store.getOwner();
      }
    }
    if (!owner || owner.provider !== 'github' || owner.providerUserId !== providerUserId ||
        owner.status !== 'active') {
      throw new Error('Configured GitHub owner identity is not active');
    }

    const sessionToken = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    await this.store.createSession({
      ownerIdentityId: owner.id,
      token: sessionToken,
      csrfToken,
      expiresAt,
      now,
    });
    const maxAge = Math.floor(SESSION_TTL_MS / 1000);
    const cookies = [
      `encep_owner_session=${sessionToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`,
      `encep_owner_csrf=${csrfToken}; Path=/; Secure; SameSite=Lax; Max-Age=${maxAge}`,
      'encep_oauth_state=; Path=/auth/github/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=0',
    ];
    sendRedirect(res, this.webOrigin.toString(), cookies);
  }
}
