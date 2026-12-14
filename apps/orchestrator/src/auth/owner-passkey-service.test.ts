import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { OwnerPasskeyService } from './owner-passkey-service.js';

vi.mock('@simplewebauthn/server', () => ({
  generateAuthenticationOptions: vi.fn(),
  generateRegistrationOptions: vi.fn(),
  verifyAuthenticationResponse: vi.fn(),
  verifyRegistrationResponse: vi.fn(),
}));

const now = new Date('2026-12-14T12:00:00.000Z');
const rp = { rpID: 'example.com', rpName: 'ENCEP', origin: 'https://app.example.com' };

function service(prisma: unknown) {
  return new OwnerPasskeyService(prisma as PrismaClient, rp, () => now);
}

describe('OwnerPasskeyService relying-party policy', () => {
  it('rejects origins that are not exact HTTPS origins', () => {
    expect(() => new OwnerPasskeyService({} as PrismaClient, {
      ...rp, origin: 'https://app.example.com/path',
    })).toThrow(/exact HTTPS origin/);
    expect(() => new OwnerPasskeyService({} as PrismaClient, {
      ...rp, origin: 'http://app.example.com',
    })).toThrow(/exact HTTPS origin/);
  });

  it('rejects an RP ID unrelated to the configured origin host', () => {
    expect(() => new OwnerPasskeyService({} as PrismaClient, {
      ...rp, rpID: 'attacker.example',
    })).toThrow(/parent domain/);
  });

  it('allows HTTP only for localhost development origins', () => {
    expect(() => new OwnerPasskeyService({} as PrismaClient, {
      rpID: 'localhost', rpName: 'ENCEP', origin: 'http://localhost:3000',
    })).not.toThrow();
  });
});

describe('OwnerPasskeyService registration', () => {
  beforeEach(() => vi.clearAllMocks());

  it('issues an owner-bound, expiring registration challenge and excludes existing credentials', async () => {
    vi.mocked(generateRegistrationOptions).mockResolvedValue({
      challenge: 'registration-challenge',
    } as Awaited<ReturnType<typeof generateRegistrationOptions>>);
    const ownerAuthChallengeCreate = vi.fn().mockResolvedValue({});
    const prisma = {
      ownerSession: { findFirst: vi.fn().mockResolvedValue({ id: 'session-1', createdAt: now, stepUpAt: null }) },
      ownerIdentity: { findFirst: vi.fn().mockResolvedValue({ id: 'owner-1', providerLogin: 'owner' }) },
      ownerPasskey: { findMany: vi.fn().mockResolvedValue([
        { credentialId: 'existing-credential', transports: ['internal'] },
      ]) },
      ownerAuthChallenge: { create: ownerAuthChallengeCreate },
    };

    const options = await service(prisma).beginRegistration('owner-1', 'session-1');

    expect(generateRegistrationOptions).toHaveBeenCalledWith(expect.objectContaining({
      rpID: rp.rpID,
      rpName: rp.rpName,
      userName: 'owner',
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
      excludeCredentials: [{ id: 'existing-credential', transports: ['internal'] }],
    }));
    expect(ownerAuthChallengeCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        ownerIdentityId: 'owner-1',
        sessionId: 'session-1',
        purpose: 'passkey_registration',
        challengeHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        expiresAt: new Date(now.getTime() + 5 * 60 * 1000),
      }),
    });
    expect(options.challenge).toBe('registration-challenge');
  });

  it('requires recent authentication or step-up before passkey enrollment', async () => {
    const prisma = {
      ownerSession: { findFirst: vi.fn().mockResolvedValue({
        id: 'session-1',
        createdAt: new Date(now.getTime() - 60 * 60 * 1000),
        stepUpAt: null,
      }) },
      ownerIdentity: { findFirst: vi.fn() },
      ownerPasskey: { findMany: vi.fn() },
      ownerAuthChallenge: { create: vi.fn() },
    };
    await expect(service(prisma).beginRegistration('owner-1', 'session-1'))
      .rejects.toThrow(/Recent GitHub authentication or passkey step-up/);
    expect(prisma.ownerIdentity.findFirst).not.toHaveBeenCalled();
    expect(prisma.ownerAuthChallenge.create).not.toHaveBeenCalled();
  });

  it('refuses registration when the owner session is inactive', async () => {
    const prisma = {
      ownerSession: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    await expect(service(prisma).beginRegistration('owner-1', 'session-1'))
      .rejects.toThrow(/active owner session/);
    expect(generateRegistrationOptions).not.toHaveBeenCalled();
  });

  it('persists only the verified public credential and atomically consumes its challenge', async () => {
    vi.mocked(verifyRegistrationResponse).mockResolvedValue({
      verified: true,
      registrationInfo: {
        userVerified: true,
        credential: {
          id: 'credential-id',
          publicKey: new Uint8Array([1, 2, 3]),
          counter: 4,
          transports: ['internal'],
        },
        credentialDeviceType: 'singleDevice',
        credentialBackedUp: false,
      },
    } as Awaited<ReturnType<typeof verifyRegistrationResponse>>);

    const tx = {
      ownerAuthChallenge: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      ownerSession: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      ownerIdentity: { findFirst: vi.fn().mockResolvedValue({ id: 'owner-1' }) },
      ownerPasskey: { create: vi.fn().mockResolvedValue({}) },
      ownerAuthAudit: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      ownerSession: { findFirst: vi.fn().mockResolvedValue({ id: 'session-1', createdAt: now, stepUpAt: null }) },
      $transaction: vi.fn(async (callback: (transaction: typeof tx) => Promise<void>) => callback(tx)),
    };

    await service(prisma).completeRegistration(
      'owner-1', 'session-1', 'registration-challenge', {} as never,
    );

    expect(verifyRegistrationResponse).toHaveBeenCalledWith(expect.objectContaining({
      expectedChallenge: 'registration-challenge',
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
    }));
    expect(tx.ownerAuthChallenge.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        ownerIdentityId: 'owner-1',
        sessionId: 'session-1',
        purpose: 'passkey_registration',
        consumedAt: null,
      }),
    }));
    expect(tx.ownerSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        OR: [
          { createdAt: { gt: new Date(now.getTime() - 5 * 60 * 1000), lte: now } },
          { stepUpAt: { gt: new Date(now.getTime() - 5 * 60 * 1000), lte: now } },
        ],
      }),
    }));
    expect(tx.ownerPasskey.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        ownerIdentityId: 'owner-1',
        credentialId: 'credential-id',
        publicKey: Buffer.from([1, 2, 3]),
        signCount: 4n,
        transports: ['internal'],
      }),
    });
  });

  it('does not consume a challenge when cryptographic registration verification fails', async () => {
    vi.mocked(verifyRegistrationResponse).mockResolvedValue({
      verified: false,
    } as Awaited<ReturnType<typeof verifyRegistrationResponse>>);
    const transaction = vi.fn();
    const prisma = {
      ownerSession: { findFirst: vi.fn().mockResolvedValue({ id: 'session-1', createdAt: now, stepUpAt: null }) },
      $transaction: transaction,
    };
    await expect(service(prisma).completeRegistration(
      'owner-1', 'session-1', 'challenge', {} as never,
    )).rejects.toThrow(/could not be verified/);
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe('OwnerPasskeyService step-up', () => {
  beforeEach(() => vi.clearAllMocks());

  it('requires at least one owner passkey before issuing step-up options', async () => {
    const prisma = {
      ownerSession: { findFirst: vi.fn().mockResolvedValue({ id: 'session-1', createdAt: now, stepUpAt: null }) },
      ownerPasskey: { findMany: vi.fn().mockResolvedValue([]) },
    };
    await expect(service(prisma).beginStepUp('owner-1', 'session-1'))
      .rejects.toThrow(/No passkey is registered/);
    expect(generateAuthenticationOptions).not.toHaveBeenCalled();
  });

  it('issues a session-bound step-up challenge with required user verification', async () => {
    vi.mocked(generateAuthenticationOptions).mockResolvedValue({
      challenge: 'step-up-options-challenge',
    } as Awaited<ReturnType<typeof generateAuthenticationOptions>>);
    const create = vi.fn().mockResolvedValue({});
    const prisma = {
      ownerSession: { findFirst: vi.fn().mockResolvedValue({ id: 'session-1', createdAt: now, stepUpAt: null }) },
      ownerPasskey: { findMany: vi.fn().mockResolvedValue([
        { credentialId: 'credential-id', transports: ['internal'] },
      ]) },
      ownerAuthChallenge: { create },
    };

    await service(prisma).beginStepUp('owner-1', 'session-1');

    expect(generateAuthenticationOptions).toHaveBeenCalledWith(expect.objectContaining({
      rpID: rp.rpID,
      userVerification: 'required',
      allowCredentials: [{ id: 'credential-id', transports: ['internal'] }],
    }));
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        ownerIdentityId: 'owner-1',
        sessionId: 'session-1',
        purpose: 'step_up',
        challengeHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    });
  });

  it('does not update the passkey or session when assertion verification fails', async () => {
    vi.mocked(verifyAuthenticationResponse).mockResolvedValue({
      verified: false,
      authenticationInfo: {
        userVerified: false,
        newCounter: 0,
        credentialDeviceType: 'singleDevice',
        credentialBackedUp: false,
      },
    } as Awaited<ReturnType<typeof verifyAuthenticationResponse>>);
    const transaction = vi.fn();
    const prisma = {
      ownerSession: { findFirst: vi.fn().mockResolvedValue({ id: 'session-1', createdAt: now, stepUpAt: null }) },
      ownerPasskey: { findFirst: vi.fn().mockResolvedValue({
        id: 'passkey-1', credentialId: 'credential-id',
        publicKey: Buffer.from([1, 2, 3]), signCount: 4n, transports: ['internal'],
      }) },
      $transaction: transaction,
    };

    await expect(service(prisma).completeStepUp(
      'owner-1', 'session-1', 'challenge',
      { id: 'credential-id' } as never,
    )).rejects.toThrow(/could not be verified/);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('requires a verified assertion, updates the counter, consumes the challenge, and steps up the session atomically', async () => {
    vi.mocked(verifyAuthenticationResponse).mockResolvedValue({
      verified: true,
      authenticationInfo: {
        userVerified: true,
        newCounter: 5,
        credentialDeviceType: 'singleDevice',
        credentialBackedUp: false,
      },
    } as Awaited<ReturnType<typeof verifyAuthenticationResponse>>);
    const tx = {
      ownerAuthChallenge: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      ownerPasskey: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      ownerSession: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      ownerAuthAudit: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      ownerSession: { findFirst: vi.fn().mockResolvedValue({ id: 'session-1', createdAt: now, stepUpAt: null }) },
      ownerPasskey: { findFirst: vi.fn().mockResolvedValue({
        id: 'passkey-1', credentialId: 'credential-id',
        publicKey: Buffer.from([1, 2, 3]), signCount: 4n, transports: ['internal'],
      }) },
      $transaction: vi.fn(async (callback: (transaction: typeof tx) => Promise<void>) => callback(tx)),
    };

    await service(prisma).completeStepUp(
      'owner-1', 'session-1', 'step-up-challenge',
      { id: 'credential-id' } as never,
    );

    expect(verifyAuthenticationResponse).toHaveBeenCalledWith(expect.objectContaining({
      expectedChallenge: 'step-up-challenge',
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
      credential: expect.objectContaining({ counter: 4, id: 'credential-id' }),
    }));
    expect(tx.ownerAuthChallenge.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        ownerIdentityId: 'owner-1', sessionId: 'session-1', purpose: 'step_up', consumedAt: null,
      }),
    }));
    expect(tx.ownerPasskey.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'passkey-1', ownerIdentityId: 'owner-1', signCount: 4n },
      data: expect.objectContaining({ signCount: 5n, lastUsedAt: now }),
    }));
    expect(tx.ownerSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'session-1', ownerIdentityId: 'owner-1' }),
      data: { stepUpAt: now, lastSeenAt: now },
    }));
  });
});
