import type { IncomingMessage, ServerResponse } from 'node:http';
import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  extractWebAuthnChallenge,
  OwnerPasskeyHttpController,
} from './owner-passkey-http-controller.js';

const rp = {
  rpID: 'example.com',
  rpName: 'ENCEP',
  origin: 'https://app.example.com',
};

function responseRecorder() {
  let status = 0;
  let body = '';
  const response = {
    writeHead: vi.fn((code: number) => { status = code; }),
    setHeader: vi.fn(),
    end: vi.fn((value?: string) => { body = value ?? ''; }),
  };
  return {
    response: response as unknown as ServerResponse,
    status: () => status,
    body: () => body ? JSON.parse(body) as unknown : null,
  };
}

function request(method: string, url: string, headers: Record<string, string> = {}) {
  return {
    method,
    url,
    headers,
  } as unknown as IncomingMessage;
}

describe('extractWebAuthnChallenge', () => {
  it('extracts only a challenge from the expected WebAuthn ceremony type', () => {
    const clientDataJSON = Buffer.from(JSON.stringify({
      type: 'webauthn.create',
      challenge: 'this-is-a-long-enough-random-challenge',
      origin: rp.origin,
    })).toString('base64url');
    expect(extractWebAuthnChallenge({
      response: { clientDataJSON },
    }, 'webauthn.create')).toBe('this-is-a-long-enough-random-challenge');
  });

  it('rejects the wrong ceremony type, short challenge, and malformed client data', () => {
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    expect(() => extractWebAuthnChallenge({
      response: { clientDataJSON: encode({ type: 'webauthn.get', challenge: 'long-enough-challenge-value' }) },
    }, 'webauthn.create')).toThrow(/ceremony type/);
    expect(() => extractWebAuthnChallenge({
      response: { clientDataJSON: encode({ type: 'webauthn.create', challenge: 'short' }) },
    }, 'webauthn.create')).toThrow(/ceremony type/);
    expect(() => extractWebAuthnChallenge({
      response: { clientDataJSON: 'not-json' },
    }, 'webauthn.create')).toThrow(/client data/);
  });
});

describe('OwnerPasskeyHttpController security boundary', () => {
  it('rejects a cross-origin request before resolving an owner session', async () => {
    const findUnique = vi.fn();
    const controller = new OwnerPasskeyHttpController({
      ownerSession: { findUnique },
    } as unknown as PrismaClient, rp);
    const res = responseRecorder();

    await controller.handle(request('POST', '/auth/passkeys/register/options', {
      origin: 'https://attacker.example',
    }), res.response);

    expect(res.status()).toBe(403);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('requires an owner session cookie for same-origin passkey requests', async () => {
    const findUnique = vi.fn();
    const controller = new OwnerPasskeyHttpController({
      ownerSession: { findUnique },
    } as unknown as PrismaClient, rp);
    const res = responseRecorder();

    await controller.handle(request('POST', '/auth/passkeys/step-up/options', {
      origin: rp.origin,
    }), res.response);

    expect(res.status()).toBe(401);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('rejects non-POST methods and unknown passkey routes', async () => {
    const controller = new OwnerPasskeyHttpController({} as PrismaClient, rp);
    const methodResponse = responseRecorder();
    await controller.handle(request('GET', '/auth/passkeys/register/options', {
      origin: rp.origin,
    }), methodResponse.response);
    expect(methodResponse.status()).toBe(405);

    const routeResponse = responseRecorder();
    await controller.handle(request('POST', '/auth/passkeys/unknown', {
      origin: rp.origin,
    }), routeResponse.response);
    expect(routeResponse.status()).toBe(404);
  });
});
