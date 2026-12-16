import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  type AuthenticatorTransport,
} from '@simplewebauthn/server';
import { ownerStepUpContextHash, type OwnerIdentityStore } from './owner-identity-store.js';

const SESSION_COOKIE = 'encep_owner_session';
const CSRF_COOKIE = 'encep_csrf';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_BODY_BYTES = 64 * 1024;

type AuthConfig = {
  origin: string;
  rpId: string;
  rpName: string;
  githubClientId: string;
  githubClientSecret: string;
  githubOwnerId: string;
  githubCallbackUrl: string;
  androidPasskeyOrigins: string[];
};

function configFromEnv(): AuthConfig | null {
  const {
    ENCEP_AUTH_ORIGIN, ENCEP_WEBAUTHN_RP_ID, GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET, GITHUB_OWNER_ID, GITHUB_CALLBACK_URL,
    ENCEP_ANDROID_PASSKEY_ORIGINS,
  } = process.env;
  if (!ENCEP_AUTH_ORIGIN || !ENCEP_WEBAUTHN_RP_ID || !GITHUB_CLIENT_ID ||
      !GITHUB_CLIENT_SECRET || !GITHUB_OWNER_ID || !GITHUB_CALLBACK_URL) return null;
  let origin: URL;
  let callback: URL;
  try {
    origin = new URL(ENCEP_AUTH_ORIGIN);
    callback = new URL(GITHUB_CALLBACK_URL);
  } catch { return null; }
  const rpIdMatchesOrigin = origin.hostname === ENCEP_WEBAUTHN_RP_ID ||
    origin.hostname.endsWith('.' + ENCEP_WEBAUTHN_RP_ID);
  if (origin.protocol !== 'https:' || callback.protocol !== 'https:' ||
      origin.origin !== ENCEP_AUTH_ORIGIN || callback.origin !== origin.origin ||
      callback.pathname !== '/auth/github/callback' || callback.search || callback.hash ||
      !rpIdMatchesOrigin || !/^\d+$/.test(GITHUB_OWNER_ID)) return null;
  return {
    origin: origin.origin,
    rpId: ENCEP_WEBAUTHN_RP_ID,
    rpName: 'ENCEP',
    githubClientId: GITHUB_CLIENT_ID,
    githubClientSecret: GITHUB_CLIENT_SECRET,
    githubOwnerId: GITHUB_OWNER_ID,
    githubCallbackUrl: callback.toString(),
    androidPasskeyOrigins: (ENCEP_ANDROID_PASSKEY_ORIGINS ?? '').split(',').map(value => value.trim()).filter(value =>
      /^android:apk-key-hash:[A-Za-z0-9_-]{43}$/.test(value)),
  };
}

function cookies(header: string | undefined): Map<string, string> {
  const result = new Map<string, string>();
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const key = part.slice(0, index).trim();
    try { result.set(key, decodeURIComponent(part.slice(index + 1).trim())); } catch { /* ignore malformed cookie */ }
  }
  return result;
}

function setCookie(res: ServerResponse, name: string, value: string, options: { httpOnly?: boolean; maxAge?: number } = {}) {
  const existing = res.getHeader('Set-Cookie');
  const cookie = `${name}=${encodeURIComponent(value)}; Path=/; Secure; SameSite=Lax${options.httpOnly ? '; HttpOnly' : ''}${options.maxAge === undefined ? '' : `; Max-Age=${options.maxAge}`}`;
  const next = existing ? (Array.isArray(existing) ? [...existing, cookie] : [String(existing), cookie]) : [cookie];
  res.setHeader('Set-Cookie', next);
}

function clearCookie(res: ServerResponse, name: string, httpOnly = false) {
  setCookie(res, name, '', { httpOnly, maxAge: 0 });
}

function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk.toString();
    if (Buffer.byteLength(raw) > MAX_BODY_BYTES) throw new Error('Request body too large');
  }
  const parsed: unknown = JSON.parse(raw || '{}');
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid request body');
  return parsed as Record<string, unknown>;
}

function getClientDataChallenge(clientDataJSON: string): string {
  const parsed = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString('utf8')) as { challenge?: unknown };
  if (typeof parsed.challenge !== 'string' || parsed.challenge.length < 16 || parsed.challenge.length > 512) {
    throw new Error('Invalid WebAuthn challenge');
  }
  return parsed.challenge;
}

function validOrigin(req: IncomingMessage, config: AuthConfig): boolean {
  const requestOrigin = req.headers.origin;
  if (requestOrigin) return requestOrigin === config.origin;
  // Same-origin GET fetches may omit Origin; Fetch Metadata provides a safe fallback.
  return req.headers['sec-fetch-site'] === 'same-origin';
}

function redirect(res: ServerResponse, target: string) {
  res.writeHead(302, { Location: target, 'Cache-Control': 'no-store' });
  res.end();
}

function issueSession(res: ServerResponse, token: string, csrf: string) {
  setCookie(res, SESSION_COOKIE, token, { httpOnly: true, maxAge: Math.floor(SESSION_TTL_MS / 1000) });
  setCookie(res, CSRF_COOKIE, csrf, { maxAge: Math.floor(SESSION_TTL_MS / 1000) });
}

export function createOwnerAuthHandler(
  store: OwnerIdentityStore,
  onSessionRevoked?: (sessionId: string) => void | Promise<void>,
) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/auth/')) return false;

    const config = configFromEnv();
    if (!config) {
      json(res, 503, { error: 'Owner authentication is not configured for a trusted HTTPS origin' });
      return true;
    }

    res.setHeader('Vary', 'Origin');
    if (req.headers.origin === config.origin) {
      res.setHeader('Access-Control-Allow-Origin', config.origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-ENCEP-CSRF');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      if (!validOrigin(req, config)) { json(res, 403, { error: 'Origin rejected' }); return true; }
      res.writeHead(204); res.end(); return true;
    }

    const cookie = cookies(req.headers.cookie);
    const sessionToken = cookie.get(SESSION_COOKIE) ?? '';
    const csrfCookie = cookie.get(CSRF_COOKIE) ?? '';
    const nativeEndpoint = url.pathname.startsWith('/auth/native/');
    const originRequired = !nativeEndpoint && (req.method === 'POST' || url.pathname === '/auth/me' ||
      url.pathname.startsWith('/auth/passkey/'));
    if (originRequired && !validOrigin(req, config)) {
      json(res, 403, { error: 'Origin rejected' }); return true;
    }

    try {
      if (req.method === 'GET' &&
          (url.pathname === '/auth/github/start' || url.pathname === '/auth/native/github/start')) {
        const native = url.pathname === '/auth/native/github/start';
        const nativeCodeChallenge = url.searchParams.get('code_challenge') ?? '';
        if (native && !/^[A-Za-z0-9_-]{43}$/.test(nativeCodeChallenge)) {
          json(res, 400, { error: 'A valid native PKCE S256 challenge is required' }); return true;
        }
        const nonce = randomBytes(32).toString('base64url');
        const state = native
          ? Buffer.from(JSON.stringify({ version: 1, nonce, codeChallenge: nativeCodeChallenge })).toString('base64url')
          : nonce;
        const verifier = randomBytes(48).toString('base64url');
        const challenge = createHashValue(verifier);
        await store.createChallenge({ challenge: state, purpose: 'oauth',
          expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS), now: new Date() });
        setCookie(res, 'encep_oauth_state', state, { httpOnly: true, maxAge: 300 });
        setCookie(res, 'encep_oauth_verifier', verifier, { httpOnly: true, maxAge: 300 });
        const authUrl = new URL('https://github.com/login/oauth/authorize');
        authUrl.searchParams.set('client_id', config.githubClientId);
        authUrl.searchParams.set('redirect_uri', config.githubCallbackUrl);
        authUrl.searchParams.set('scope', 'read:user');
        authUrl.searchParams.set('allow_signup', 'false');
        authUrl.searchParams.set('prompt', 'select_account');
        authUrl.searchParams.set('state', state);
        authUrl.searchParams.set('code_challenge', challenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        redirect(res, authUrl.toString()); return true;
      }

      if (req.method === 'GET' && url.pathname === '/auth/github/callback') {
        const state = url.searchParams.get('state') ?? '';
        const code = url.searchParams.get('code') ?? '';
        const stateCookie = cookie.get('encep_oauth_state') ?? '';
        const verifier = cookie.get('encep_oauth_verifier') ?? '';
        clearCookie(res, 'encep_oauth_state', true);
        clearCookie(res, 'encep_oauth_verifier', true);
        if (!code || !state || !stateCookie || !safeEqual(state, stateCookie) ||
            !(await store.consumeChallenge(state, 'oauth'))) {
          json(res, 400, { error: 'OAuth state is invalid, expired, or already used' }); return true;
        }
        let nativeState: { version: number; nonce: string; codeChallenge: string } | null = null;
        try {
          const decoded = JSON.parse(Buffer.from(state, 'base64url').toString('utf8')) as Record<string, unknown>;
          if (decoded.version === 1 && typeof decoded.nonce === 'string' &&
              typeof decoded.codeChallenge === 'string' && /^[A-Za-z0-9_-]{43}$/.test(decoded.codeChallenge)) {
            nativeState = { version: 1, nonce: decoded.nonce, codeChallenge: decoded.codeChallenge };
          }
        } catch { /* A regular web OAuth state is an opaque random nonce. */ }
        const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ client_id: config.githubClientId, client_secret: config.githubClientSecret,
            code, redirect_uri: config.githubCallbackUrl, code_verifier: verifier }),
        });
        if (!tokenResponse.ok) throw new Error('GitHub token exchange failed');
        const tokenData = await tokenResponse.json() as { access_token?: string; error?: string };
        if (!tokenData.access_token) throw new Error('GitHub did not issue an access token');
        const userResponse = await fetch('https://api.github.com/user', {
          headers: { Authorization: `Bearer ${tokenData.access_token}`, Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'ENCEP' },
        });
        if (!userResponse.ok) throw new Error('GitHub identity lookup failed');
        const githubUser = await userResponse.json() as { id?: number; login?: string };
        if (!githubUser.id || !githubUser.login || String(githubUser.id) !== config.githubOwnerId) {
          await store.recordAuthAudit({ providerUserId: githubUser.id ? String(githubUser.id) : undefined,
            action: 'github_oauth_login', outcome: 'rejected', reason: 'GitHub account is not the configured owner' });
          json(res, 403, { error: 'This GitHub account is not the configured ENCEP owner' }); return true;
        }
        let owner = await store.getOwner();
        if (!owner) {
          owner = await store.bootstrapGithubOwner({ providerUserId: String(githubUser.id),
            providerLogin: githubUser.login, expectedOwnerGithubId: config.githubOwnerId, now: new Date() });
        } else if (owner.providerUserId !== String(githubUser.id) || owner.status !== 'active') {
          json(res, 403, { error: 'Configured owner identity does not match this GitHub account' }); return true;
        }
        await store.claimUnownedWorkspaceSessions(owner.id);
        await store.claimUnownedCreatorResources(owner.id);
        const now = new Date();
        if (nativeState) {
          const handoffCode = randomBytes(32).toString('base64url');
          await store.createChallenge({
            ownerIdentityId: owner.id,
            challenge: handoffCode,
            purpose: 'oauth',
            contextHash: nativeState.codeChallenge,
            expiresAt: new Date(now.getTime() + CHALLENGE_TTL_MS),
            now,
          });
          await store.recordAuthAudit({ ownerIdentityId: owner.id, providerUserId: owner.providerUserId,
            action: 'github_oauth_native_handoff', outcome: 'success',
            reason: 'Verified GitHub owner identity; issued one-time PKCE-bound native handoff', now });
          const appCallback = new URL('encep://auth/callback');
          appCallback.searchParams.set('code', handoffCode);
          redirect(res, appCallback.toString());
          return true;
        }
        const session = randomBytes(32).toString('base64url');
        const csrf = randomBytes(32).toString('base64url');
        await store.createSession({ ownerIdentityId: owner.id, token: session, csrfToken: csrf,
          expiresAt: new Date(now.getTime() + SESSION_TTL_MS), now });
        await store.recordAuthAudit({ ownerIdentityId: owner.id, providerUserId: owner.providerUserId,
          action: 'github_oauth_login', outcome: 'success', reason: 'Verified owner OAuth session issued', now });
        issueSession(res, session, csrf);
        redirect(res, config.origin); return true;
      }

      if (req.method === 'POST' && url.pathname === '/auth/native/exchange') {
        const body = await readJson(req);
        const code = typeof body.code === 'string' ? body.code : '';
        const verifier = typeof body.codeVerifier === 'string' ? body.codeVerifier : '';
        if (!/^[A-Za-z0-9_-]{43}$/.test(code) ||
            !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
          json(res, 400, { error: 'Invalid native authorization exchange payload' }); return true;
        }
        const ownerIdentityId = await store.consumeNativeHandoff(code, createHashValue(verifier), new Date());
        if (!ownerIdentityId) {
          json(res, 401, { error: 'Native authorization code is invalid, expired, or already used' }); return true;
        }
        const owner = await store.getOwner();
        if (!owner || owner.id !== ownerIdentityId || owner.status !== 'active') {
          json(res, 403, { error: 'Verified owner identity is no longer active' }); return true;
        }
        const session = randomBytes(32).toString('base64url');
        const csrf = randomBytes(32).toString('base64url');
        const now = new Date();
        const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
        await store.createSession({ ownerIdentityId: owner.id, token: session, csrfToken: csrf, expiresAt, now });
        await store.recordAuthAudit({ ownerIdentityId: owner.id, providerUserId: owner.providerUserId,
          action: 'native_session_created', outcome: 'success',
          reason: 'One-time PKCE-bound native OAuth handoff exchanged for owner session', now });
        json(res, 200, {
          accessToken: session,
          csrfToken: csrf,
          expiresAt: expiresAt.toISOString(),
          owner: { providerUserId: owner.providerUserId, providerLogin: owner.providerLogin },
        });
        return true;
      }

      if (req.method === 'GET' && url.pathname === '/auth/native/me') {
        const bearer = /^Bearer ([A-Za-z0-9_-]{32,})$/.exec(
          typeof req.headers.authorization === 'string' ? req.headers.authorization : '',
        )?.[1] ?? '';
        const principal = bearer ? await store.resolveSession(bearer) : null;
        if (!principal) { json(res, 401, { authenticated: false }); return true; }
        json(res, 200, { authenticated: true, owner: {
          providerUserId: principal.providerUserId, providerLogin: principal.providerLogin,
        } });
        return true;
      }

      if (req.method === 'POST' && url.pathname === '/auth/native/logout') {
        const bearer = /^Bearer ([A-Za-z0-9_-]{32,})$/.exec(
          typeof req.headers.authorization === 'string' ? req.headers.authorization : '',
        )?.[1] ?? '';
        const csrf = typeof req.headers['x-encep-csrf'] === 'string' ? req.headers['x-encep-csrf'] : '';
        if (!bearer || !csrf || !(await store.verifyCsrfToken(bearer, csrf))) {
          json(res, 403, { error: 'Native session CSRF validation failed' }); return true;
        }
        const principal = await store.resolveSession(bearer);
        if (!principal) { json(res, 401, { authenticated: false }); return true; }
        await store.revokeSession(bearer);
        await onSessionRevoked?.(principal.sessionId);
        await store.recordAuthAudit({ ownerIdentityId: principal.ownerIdentityId,
          providerUserId: principal.providerUserId, action: 'native_session_logout',
          outcome: 'success', reason: 'Native owner session revoked' });
        json(res, 200, { authenticated: false });
        return true;
      }

      if (url.pathname.startsWith('/auth/native/passkey/')) {
        const nativeOrigins = config.androidPasskeyOrigins;
        if (!nativeOrigins.length) {
          json(res, 503, { error: 'Native Android Passkey origins are not configured' }); return true;
        }

        if (req.method === 'GET' && url.pathname === '/auth/native/passkey/register/options') {
          const bearer = /^Bearer ([A-Za-z0-9_-]{32,})$/.exec(
            typeof req.headers.authorization === 'string' ? req.headers.authorization : '',
          )?.[1] ?? '';
          const principal = bearer ? await store.resolveSession(bearer) : null;
          if (!principal) { json(res, 401, { error: 'Native owner session required' }); return true; }
          const csrf = typeof req.headers['x-encep-csrf'] === 'string' ? req.headers['x-encep-csrf'] : '';
          if (!csrf || !(await store.verifyCsrfToken(bearer, csrf))) {
            json(res, 403, { error: 'Native session CSRF validation failed' }); return true;
          }
          const owner = await store.getOwner();
          if (!owner || owner.id !== principal.ownerIdentityId || owner.status !== 'active') {
            json(res, 403, { error: 'Owner identity is inactive' }); return true;
          }
          const passkeys = await store.getPasskeys(owner.id);
          const options = await generateRegistrationOptions({
            rpName: config.rpName, rpID: config.rpId, userName: owner.providerLogin,
            userID: new Uint8Array(Buffer.from(owner.id, 'utf8')),
            attestationType: 'none',
            authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
            excludeCredentials: passkeys.map(item => ({ id: item.credentialId,
              transports: item.transports as AuthenticatorTransport[] })),
          });
          await store.createChallenge({ ownerIdentityId: owner.id, challenge: options.challenge,
            purpose: 'passkey_registration', sessionId: principal.sessionId,
            expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS), now: new Date() });
          json(res, 200, options); return true;
        }

        if (req.method === 'POST' && url.pathname === '/auth/native/passkey/register/verify') {
          const bearer = /^Bearer ([A-Za-z0-9_-]{32,})$/.exec(
            typeof req.headers.authorization === 'string' ? req.headers.authorization : '',
          )?.[1] ?? '';
          const principal = bearer ? await store.resolveSession(bearer) : null;
          if (!principal) { json(res, 401, { error: 'Native owner session required' }); return true; }
          const csrf = typeof req.headers['x-encep-csrf'] === 'string' ? req.headers['x-encep-csrf'] : '';
          if (!csrf || !(await store.verifyCsrfToken(bearer, csrf))) {
            json(res, 403, { error: 'Native session CSRF validation failed' }); return true;
          }
          const body = await readJson(req);
          const response = body as unknown as RegistrationResponseJSON;
          const challenge = getClientDataChallenge(response.response.clientDataJSON);
          const verification = await verifyRegistrationResponse({
            response, expectedChallenge: challenge, expectedOrigin: nativeOrigins,
            expectedRPID: config.rpId, requireUserVerification: true,
          });
          if (!verification.verified || !verification.registrationInfo) {
            json(res, 400, { verified: false }); return true;
          }
          if (!(await store.consumeChallenge(challenge, 'passkey_registration', new Date(),
              principal.ownerIdentityId, undefined, principal.sessionId))) {
            json(res, 400, { error: 'Challenge expired, belongs to another session, or was already used' }); return true;
          }
          const info = verification.registrationInfo;
          await store.savePasskey({ ownerIdentityId: principal.ownerIdentityId,
            credentialId: info.credential.id, publicKey: info.credential.publicKey,
            signCount: info.credential.counter, transports: response.response.transports ?? [],
            deviceType: info.credentialDeviceType, backedUp: info.credentialBackedUp, now: new Date() });
          await store.recordAuthAudit({ ownerIdentityId: principal.ownerIdentityId,
            action: 'native_passkey_registration', outcome: 'success',
            reason: 'Android native passkey credential registered', credentialId: info.credential.id });
          json(res, 200, { verified: true }); return true;
        }

        if (req.method === 'GET' && url.pathname === '/auth/native/passkey/auth/options') {
          const owner = await store.getOwner();
          if (!owner || owner.status !== 'active') { json(res, 401, { error: 'Owner identity is not initialized' }); return true; }
          const passkeys = await store.getPasskeys(owner.id);
          if (!passkeys.length) { json(res, 404, { error: 'No passkeys are registered' }); return true; }
          const options = await generateAuthenticationOptions({
            rpID: config.rpId, userVerification: 'required',
            allowCredentials: passkeys.map(item => ({ id: item.credentialId,
              transports: item.transports as AuthenticatorTransport[] })),
          });
          await store.createChallenge({ ownerIdentityId: owner.id, challenge: options.challenge,
            purpose: 'passkey_authentication', expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS), now: new Date() });
          json(res, 200, options); return true;
        }

        if (req.method === 'POST' && url.pathname === '/auth/native/passkey/auth/verify') {
          const body = await readJson(req);
          const response = body as unknown as AuthenticationResponseJSON;
          const passkey = await store.getPasskeyByCredentialId(response.id);
          if (!passkey) { json(res, 401, { error: 'Passkey is not registered' }); return true; }
          const owner = await store.getOwner();
          if (!owner || owner.id !== passkey.ownerIdentityId || owner.status !== 'active') {
            json(res, 403, { error: 'Passkey owner identity is inactive' }); return true;
          }
          if (passkey.signCount > BigInt(Number.MAX_SAFE_INTEGER)) {
            json(res, 400, { error: 'Stored passkey counter is invalid' }); return true;
          }
          const challenge = getClientDataChallenge(response.response.clientDataJSON);
          const verification = await verifyAuthenticationResponse({
            response, expectedChallenge: challenge, expectedOrigin: nativeOrigins,
            expectedRPID: config.rpId, requireUserVerification: true,
            credential: { id: passkey.credentialId, publicKey: new Uint8Array(passkey.publicKey),
              counter: Number(passkey.signCount), transports: passkey.transports as AuthenticatorTransport[] },
          });
          if (!verification.verified) { json(res, 401, { verified: false }); return true; }
          if (!(await store.consumeChallenge(challenge, 'passkey_authentication', new Date(), passkey.ownerIdentityId))) {
            json(res, 400, { error: 'Challenge expired or already used' }); return true;
          }
          await store.updatePasskeyCounter(passkey.credentialId, verification.authenticationInfo.newCounter);
          await store.claimUnownedWorkspaceSessions(passkey.ownerIdentityId);
          await store.claimUnownedCreatorResources(passkey.ownerIdentityId);
          const session = randomBytes(32).toString('base64url');
          const csrf = randomBytes(32).toString('base64url');
          const now = new Date();
          const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
          await store.createSession({ ownerIdentityId: passkey.ownerIdentityId, token: session,
            csrfToken: csrf, expiresAt, now });
          await store.recordAuthAudit({ ownerIdentityId: passkey.ownerIdentityId,
            action: 'native_passkey_authentication', outcome: 'success',
            reason: 'Android native passkey assertion verified', credentialId: passkey.credentialId, now });
          json(res, 200, { verified: true, accessToken: session, csrfToken: csrf,
            expiresAt: expiresAt.toISOString(),
            owner: { providerUserId: owner.providerUserId, providerLogin: owner.providerLogin } });
          return true;
        }
        json(res, 404, { error: 'Native Passkey route not found' }); return true;
      }

      if (req.method === 'GET' && url.pathname === '/auth/me') {
        const principal = sessionToken ? await store.resolveSession(sessionToken) : null;
        if (!principal) { json(res, 401, { authenticated: false }); return true; }
        json(res, 200, { authenticated: true, owner: { providerUserId: principal.providerUserId,
          providerLogin: principal.providerLogin }, csrfToken: csrfCookie }); return true;
      }

      if (req.method === 'POST' && url.pathname === '/auth/logout') {
        if (!sessionToken || !csrfCookie || !safeEqual(csrfCookie, typeof req.headers['x-encep-csrf'] === 'string' ? req.headers['x-encep-csrf'] : '') ||
            !(await store.verifyCsrfToken(sessionToken, csrfCookie))) {
          json(res, 403, { error: 'CSRF validation failed' }); return true;
        }
        const principal = await store.resolveSession(sessionToken);
        await store.revokeSession(sessionToken);
        if (principal) await onSessionRevoked?.(principal.sessionId);
        if (principal) await store.recordAuthAudit({ ownerIdentityId: principal.ownerIdentityId,
          providerUserId: principal.providerUserId, action: 'session_logout', outcome: 'success',
          reason: 'Owner session revoked' });
        clearCookie(res, SESSION_COOKIE, true); clearCookie(res, CSRF_COOKIE);
        json(res, 200, { authenticated: false }); return true;
      }

      if (req.method === 'GET' && url.pathname === '/auth/passkey/register/options') {
        const principal = sessionToken ? await store.resolveSession(sessionToken) : null;
        if (!principal) { json(res, 401, { error: 'Owner session required' }); return true; }
        if (!csrfCookie || !(await store.verifyCsrfToken(sessionToken, csrfCookie))) {
          json(res, 403, { error: 'CSRF cookie missing or invalid' }); return true;
        }
        const owner = await store.getOwner();
        if (!owner || owner.id !== principal.ownerIdentityId) { json(res, 403, { error: 'Owner not found' }); return true; }
        const passkeys = await store.getPasskeys(owner.id);
        const options = await generateRegistrationOptions({
          rpName: config.rpName, rpID: config.rpId, userName: owner.providerLogin,
          userID: new Uint8Array(Buffer.from(owner.id, 'utf8')),
          attestationType: 'none',
          authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
          excludeCredentials: passkeys.map(item => ({ id: item.credentialId,
            transports: item.transports as AuthenticatorTransport[] })),
        });
        await store.createChallenge({ ownerIdentityId: owner.id, challenge: options.challenge,
          purpose: 'passkey_registration', expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS), now: new Date() });
        json(res, 200, options); return true;
      }

      if (req.method === 'POST' && url.pathname === '/auth/passkey/register/verify') {
        if (!sessionToken || !csrfCookie || !safeEqual(csrfCookie, typeof req.headers['x-encep-csrf'] === 'string' ? req.headers['x-encep-csrf'] : '') ||
            !(await store.verifyCsrfToken(sessionToken, csrfCookie))) {
          json(res, 403, { error: 'CSRF validation failed' }); return true;
        }
        const principal = await store.resolveSession(sessionToken);
        if (!principal) { json(res, 401, { error: 'Owner session required' }); return true; }
        const body = await readJson(req);
        const response = body as unknown as RegistrationResponseJSON;
        const challenge = getClientDataChallenge(response.response.clientDataJSON);
        const verification = await verifyRegistrationResponse({ response, expectedChallenge: challenge,
          expectedOrigin: config.origin, expectedRPID: config.rpId, requireUserVerification: true });
        if (!verification.verified || !verification.registrationInfo) {
          json(res, 400, { verified: false }); return true;
        }
        if (!(await store.consumeChallenge(challenge, 'passkey_registration', new Date(), principal.ownerIdentityId))) {
          json(res, 400, { error: 'Challenge expired or already used' }); return true;
        }
        const info = verification.registrationInfo;
        await store.savePasskey({ ownerIdentityId: principal.ownerIdentityId,
          credentialId: info.credential.id, publicKey: info.credential.publicKey,
          signCount: info.credential.counter, transports: response.response.transports ?? [],
          deviceType: info.credentialDeviceType, backedUp: info.credentialBackedUp, now: new Date() });
        await store.recordAuthAudit({ ownerIdentityId: principal.ownerIdentityId,
          action: 'passkey_registration', outcome: 'success', reason: 'Passkey credential registered',
          credentialId: info.credential.id });
        json(res, 200, { verified: true }); return true;
      }

      if (req.method === 'GET' && url.pathname === '/auth/passkey/auth/options') {
        const owner = await store.getOwner();
        if (!owner || owner.status !== 'active') { json(res, 401, { error: 'Owner identity is not initialized' }); return true; }
        const passkeys = await store.getPasskeys(owner.id);
        if (!passkeys.length) { json(res, 404, { error: 'No passkeys are registered' }); return true; }
        const options = await generateAuthenticationOptions({
          rpID: config.rpId, userVerification: 'required',
          allowCredentials: passkeys.map(item => ({ id: item.credentialId,
            transports: item.transports as AuthenticatorTransport[] })),
        });
        await store.createChallenge({ ownerIdentityId: owner.id, challenge: options.challenge,
          purpose: 'passkey_authentication', expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS), now: new Date() });
        json(res, 200, options); return true;
      }

      if (req.method === 'POST' && url.pathname === '/auth/passkey/auth/verify') {
        const body = await readJson(req);
        const response = body as unknown as AuthenticationResponseJSON;
        const passkey = await store.getPasskeyByCredentialId(response.id);
        if (!passkey) { json(res, 401, { error: 'Passkey is not registered' }); return true; }
        const owner = await store.getOwner();
        if (!owner || owner.id !== passkey.ownerIdentityId || owner.status !== 'active') {
          json(res, 403, { error: 'Passkey owner identity is inactive' }); return true;
        }
        if (passkey.signCount > BigInt(Number.MAX_SAFE_INTEGER)) {
          json(res, 400, { error: 'Stored passkey counter is invalid' }); return true;
        }
        const challenge = getClientDataChallenge(response.response.clientDataJSON);
        const verification = await verifyAuthenticationResponse({
          response, expectedChallenge: challenge, expectedOrigin: config.origin, expectedRPID: config.rpId,
          requireUserVerification: true,
          credential: { id: passkey.credentialId, publicKey: new Uint8Array(passkey.publicKey),
            counter: Number(passkey.signCount), transports: passkey.transports as AuthenticatorTransport[] },
        });
        if (!verification.verified) { json(res, 401, { verified: false }); return true; }
        if (!(await store.consumeChallenge(challenge, 'passkey_authentication', new Date(), passkey.ownerIdentityId))) {
          json(res, 400, { error: 'Challenge expired or already used' }); return true;
        }
        await store.updatePasskeyCounter(passkey.credentialId, verification.authenticationInfo.newCounter);
        await store.claimUnownedWorkspaceSessions(passkey.ownerIdentityId);
        await store.claimUnownedCreatorResources(passkey.ownerIdentityId);
        await store.recordAuthAudit({ ownerIdentityId: passkey.ownerIdentityId,
          action: 'passkey_authentication', outcome: 'success', reason: 'Passkey assertion verified',
          credentialId: passkey.credentialId });
        const session = randomBytes(32).toString('base64url');
        const csrf = randomBytes(32).toString('base64url');
        const now = new Date();
        await store.createSession({ ownerIdentityId: passkey.ownerIdentityId, token: session, csrfToken: csrf,
          expiresAt: new Date(now.getTime() + SESSION_TTL_MS), now });
        issueSession(res, session, csrf);
        json(res, 200, { verified: true, csrfToken: csrf }); return true;
      }

      if (req.method === 'GET' && url.pathname === '/auth/passkey/step-up/options') {
        const principal = sessionToken ? await store.resolveSession(sessionToken) : null;
        if (!principal) { json(res, 401, { error: 'Owner session required' }); return true; }
        if (!csrfCookie || !(await store.verifyCsrfToken(sessionToken, csrfCookie))) {
          json(res, 403, { error: 'CSRF cookie missing or invalid' }); return true;
        }
        const revisionValue = url.searchParams.get('revision') ?? '';
        const contextHash = ownerStepUpContextHash({
          workItemId: url.searchParams.get('workItemId') ?? '',
          revision: /^\d+$/.test(revisionValue) ? Number(revisionValue) : -1,
          commitSha: url.searchParams.get('commitSha') ?? '',
        });
        const passkeys = await store.getPasskeys(principal.ownerIdentityId);
        if (!passkeys.length) { json(res, 404, { error: 'No passkeys are registered' }); return true; }
        const options = await generateAuthenticationOptions({
          rpID: config.rpId, userVerification: 'required',
          allowCredentials: passkeys.map(item => ({ id: item.credentialId,
            transports: item.transports as AuthenticatorTransport[] })),
        });
        await store.createChallenge({ ownerIdentityId: principal.ownerIdentityId,
          challenge: options.challenge, purpose: 'step_up', contextHash, sessionId: principal.sessionId,
          expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS), now: new Date() });
        json(res, 200, options); return true;
      }

      if (req.method === 'POST' && url.pathname === '/auth/passkey/step-up/verify') {
        if (!sessionToken || !csrfCookie ||
            !safeEqual(csrfCookie, typeof req.headers['x-encep-csrf'] === 'string' ? req.headers['x-encep-csrf'] : '') ||
            !(await store.verifyCsrfToken(sessionToken, csrfCookie))) {
          json(res, 403, { error: 'CSRF validation failed' }); return true;
        }
        const principal = await store.resolveSession(sessionToken);
        if (!principal) { json(res, 401, { error: 'Owner session required' }); return true; }
        const body = await readJson(req);
        const revisionValue = body.revision;
        const contextHash = ownerStepUpContextHash({
          workItemId: typeof body.workItemId === 'string' ? body.workItemId : '',
          revision: typeof revisionValue === 'number' ? revisionValue : -1,
          commitSha: typeof body.commitSha === 'string' ? body.commitSha : '',
        });
        const response = body as unknown as AuthenticationResponseJSON;
        const passkey = await store.getPasskeyByCredentialId(response.id);
        if (!passkey || passkey.ownerIdentityId !== principal.ownerIdentityId) {
          json(res, 403, { error: 'Passkey does not belong to the authenticated owner' }); return true;
        }
        if (passkey.signCount > BigInt(Number.MAX_SAFE_INTEGER)) {
          json(res, 400, { error: 'Stored passkey counter is invalid' }); return true;
        }
        const challenge = getClientDataChallenge(response.response.clientDataJSON);
        const verification = await verifyAuthenticationResponse({
          response, expectedChallenge: challenge, expectedOrigin: config.origin, expectedRPID: config.rpId,
          requireUserVerification: true,
          credential: { id: passkey.credentialId, publicKey: new Uint8Array(passkey.publicKey),
            counter: Number(passkey.signCount), transports: passkey.transports as AuthenticatorTransport[] },
        });
        if (!verification.verified) { json(res, 401, { verified: false }); return true; }
        if (!(await store.consumeChallenge(challenge, 'step_up', new Date(), principal.ownerIdentityId, contextHash, principal.sessionId))) {
          json(res, 400, { error: 'Challenge expired or already used' }); return true;
        }
        await store.updatePasskeyCounter(passkey.credentialId, verification.authenticationInfo.newCounter);
        if (!(await store.markSessionStepUp(sessionToken, contextHash))) {
          json(res, 401, { error: 'Owner session is no longer active' }); return true;
        }
        await store.recordAuthAudit({ ownerIdentityId: principal.ownerIdentityId,
          credentialId: passkey.credentialId, scope: 'engineering_work_item:accept',
          targetId: body.workItemId as string, targetRevision: revisionValue as number,
          targetCommitSha: (body.commitSha as string).toLowerCase(),
          action: 'step_up_authentication', outcome: 'success',
          reason: 'Owner re-authenticated for this exact work item revision and commit' });
        json(res, 200, { verified: true, stepUpAt: new Date().toISOString() }); return true;
      }

      json(res, 404, { error: 'Unknown authentication endpoint' });
      return true;
    } catch {
      json(res, 400, { error: 'Authentication request could not be completed' });
      return true;
    }
  };
}

function createHashValue(value: string): string {
  return createHash('sha256').update(value).digest('base64url');
}


function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
