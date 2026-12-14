import { createHash, randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';

export interface WebAuthnRelyingParty {
  rpID: string;
  rpName: string;
  origin: string;
}

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

function validateRelyingParty(config: WebAuthnRelyingParty): WebAuthnRelyingParty {
  const rpID = config.rpID.trim().toLowerCase();
  const rpName = config.rpName.trim();
  const origin = config.origin.trim();

  if (!rpID || !rpName || rpName.length > 64 || !origin) {
    throw new Error('WebAuthn RP ID, RP name, and origin are required');
  }

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    throw new Error('WebAuthn origin must be an absolute URL');
  }

  const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
  if (parsed.origin !== origin || parsed.username || parsed.password ||
      parsed.pathname !== '/' || parsed.search || parsed.hash ||
      (parsed.protocol !== 'https:' &&
        !(parsed.protocol === 'http:' && localHosts.has(parsed.hostname)))) {
    throw new Error('WebAuthn origin must be an exact HTTPS origin (or localhost for development)');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== rpID && !hostname.endsWith('.' + rpID)) {
    throw new Error('WebAuthn RP ID must equal the origin host or be its parent domain');
  }

  return { rpID, rpName, origin };
}

type TransactionClient = Prisma.TransactionClient;

export class OwnerPasskeyService {
  private readonly rp: WebAuthnRelyingParty;

  constructor(
    private readonly prisma: PrismaClient,
    relyingParty: WebAuthnRelyingParty,
    private readonly clock: () => Date = () => new Date(),
  ) {
    this.rp = validateRelyingParty(relyingParty);
  }

  private async requireActiveSession(
    ownerIdentityId: string,
    sessionId: string,
    now: Date,
  ): Promise<void> {
    const session = await this.prisma.ownerSession.findFirst({
      where: {
        id: sessionId,
        ownerIdentityId,
        revokedAt: null,
        expiresAt: { gt: now },
        ownerIdentity: { is: { status: 'active' } },
      },
      select: { id: true },
    });
    if (!session) throw new Error('An active owner session is required');
  }

  async beginRegistration(ownerIdentityId: string, sessionId: string) {
    const now = this.clock();
    const recentCutoff = new Date(now.getTime() - 5 * 60 * 1000);
    const session = await this.prisma.ownerSession.findFirst({
      where: {
        id: sessionId,
        ownerIdentityId,
        revokedAt: null,
        expiresAt: { gt: now },
        ownerIdentity: { is: { status: 'active' } },
      },
      select: { id: true, createdAt: true, stepUpAt: true },
    });
    if (!session) throw new Error('An active owner session is required');
    const recentLogin = session.createdAt > recentCutoff && session.createdAt <= now;
    const recentStepUp = session.stepUpAt !== null && session.stepUpAt > recentCutoff &&
      session.stepUpAt <= now;
    if (!recentLogin && !recentStepUp) {
      throw new Error('Recent GitHub authentication or passkey step-up is required to register a passkey');
    }

    const owner = await this.prisma.ownerIdentity.findFirst({
      where: { id: ownerIdentityId, status: 'active' },
      select: { id: true, providerLogin: true },
    });
    if (!owner) throw new Error('Active owner identity not found');

    const existing = await this.prisma.ownerPasskey.findMany({
      where: { ownerIdentityId },
      select: { credentialId: true, transports: true },
    });
    const options = await generateRegistrationOptions({
      rpName: this.rp.rpName,
      rpID: this.rp.rpID,
      userID: Buffer.from(owner.id, 'utf8'),
      userName: owner.providerLogin,
      userDisplayName: owner.providerLogin,
      timeout: 60_000,
      attestationType: 'none',
      excludeCredentials: existing.map((credential) => ({
        id: credential.credentialId,
        transports: credential.transports,
      })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'required',
      },
    });

    await this.prisma.ownerAuthChallenge.create({
      data: {
        id: randomUUID(),
        ownerIdentityId,
        sessionId,
        challengeHash: this.hashChallenge(options.challenge),
        purpose: 'passkey_registration',
        expiresAt: new Date(now.getTime() + CHALLENGE_TTL_MS),
        createdAt: now,
      },
    });
    return options;
  }

  async completeRegistration(
    ownerIdentityId: string,
    sessionId: string,
    challenge: string,
    response: RegistrationResponseJSON,
  ): Promise<void> {
    const now = this.clock();
    await this.requireActiveSession(ownerIdentityId, sessionId, now);

    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: this.rp.origin,
      expectedRPID: this.rp.rpID,
      requireUserVerification: true,
    });
    if (!verification.verified || !verification.registrationInfo.userVerified) {
      throw new Error('Passkey registration could not be verified');
    }

    const credential = verification.registrationInfo.credential;
    await this.prisma.$transaction(async (tx) => {
      await this.consumeChallenge(tx, ownerIdentityId, sessionId, challenge, 'passkey_registration', now);
      await this.assertSessionInTransaction(tx, ownerIdentityId, sessionId, now, false, true);
      const owner = await tx.ownerIdentity.findFirst({
        where: { id: ownerIdentityId, status: 'active' },
        select: { id: true },
      });
      if (!owner) throw new Error('Active owner identity not found');

      await tx.ownerPasskey.create({
        data: {
          id: randomUUID(),
          ownerIdentityId,
          credentialId: credential.id,
          publicKey: Buffer.from(credential.publicKey),
          signCount: BigInt(credential.counter),
          transports: credential.transports ?? [],
          deviceType: verification.registrationInfo.credentialDeviceType,
          backedUp: verification.registrationInfo.credentialBackedUp,
          createdAt: now,
        },
      });
      await tx.ownerAuthAudit.create({
        data: {
          id: randomUUID(),
          ownerIdentityId,
          credentialId: credential.id,
          action: 'passkey_registration',
          outcome: 'success',
          reason: 'Passkey registration cryptographically verified',
          createdAt: now,
        },
      });
    });
  }

  async beginStepUp(ownerIdentityId: string, sessionId: string) {
    const now = this.clock();
    await this.requireActiveSession(ownerIdentityId, sessionId, now);
    const credentials = await this.prisma.ownerPasskey.findMany({
      where: { ownerIdentityId },
      select: { credentialId: true, transports: true },
    });
    if (credentials.length === 0) throw new Error('No passkey is registered for this owner');

    const options = await generateAuthenticationOptions({
      rpID: this.rp.rpID,
      allowCredentials: credentials.map((credential) => ({
        id: credential.credentialId,
        transports: credential.transports,
      })),
      timeout: 60_000,
      userVerification: 'required',
    });

    await this.prisma.ownerAuthChallenge.create({
      data: {
        id: randomUUID(),
        ownerIdentityId,
        sessionId,
        challengeHash: this.hashChallenge(options.challenge),
        purpose: 'step_up',
        expiresAt: new Date(now.getTime() + CHALLENGE_TTL_MS),
        createdAt: now,
      },
    });
    return options;
  }

  async completeStepUp(
    ownerIdentityId: string,
    sessionId: string,
    challenge: string,
    response: AuthenticationResponseJSON,
  ): Promise<void> {
    const now = this.clock();
    await this.requireActiveSession(ownerIdentityId, sessionId, now);

    const passkey = await this.prisma.ownerPasskey.findFirst({
      where: { ownerIdentityId, credentialId: response.id },
    });
    if (!passkey) throw new Error('Passkey is not registered to this owner');

    const storedCounter = Number(passkey.signCount);
    if (!Number.isSafeInteger(storedCounter) || storedCounter < 0) {
      throw new Error('Stored passkey counter is invalid');
    }

    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: this.rp.origin,
      expectedRPID: this.rp.rpID,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialId,
        publicKey: passkey.publicKey,
        counter: storedCounter,
        transports: passkey.transports,
      },
    });
    if (!verification.verified || !verification.authenticationInfo.userVerified) {
      throw new Error('Passkey step-up could not be verified');
    }

    await this.prisma.$transaction(async (tx) => {
      await this.consumeChallenge(tx, ownerIdentityId, sessionId, challenge, 'step_up', now);
      const counterUpdate = await tx.ownerPasskey.updateMany({
        where: { id: passkey.id, ownerIdentityId, signCount: passkey.signCount },
        data: {
          signCount: BigInt(verification.authenticationInfo.newCounter),
          deviceType: verification.authenticationInfo.credentialDeviceType,
          backedUp: verification.authenticationInfo.credentialBackedUp,
          lastUsedAt: now,
        },
      });
      if (counterUpdate.count !== 1) throw new Error('Passkey counter changed concurrently');

      await this.assertSessionInTransaction(tx, ownerIdentityId, sessionId, now, true);
      await tx.ownerAuthAudit.create({
        data: {
          id: randomUUID(),
          ownerIdentityId,
          credentialId: passkey.credentialId,
          action: 'passkey_step_up',
          outcome: 'success',
          reason: 'Passkey assertion verified and owner session stepped up',
          createdAt: now,
        },
      });
    });
  }

  private async consumeChallenge(
    tx: TransactionClient,
    ownerIdentityId: string,
    sessionId: string,
    challenge: string,
    purpose: 'passkey_registration' | 'step_up',
    now: Date,
  ): Promise<void> {
    const consumed = await tx.ownerAuthChallenge.updateMany({
      where: {
        ownerIdentityId,
        sessionId,
        challengeHash: this.hashChallenge(challenge),
        purpose,
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: { consumedAt: now },
    });
    if (consumed.count !== 1) throw new Error('WebAuthn challenge is invalid, expired, or already used');
  }

  private async assertSessionInTransaction(
    tx: TransactionClient,
    ownerIdentityId: string,
    sessionId: string,
    now: Date,
    stepUp = false,
    requireRecentAuthentication = false,
  ): Promise<void> {
    const recentCutoff = new Date(now.getTime() - 5 * 60 * 1000);
    const updated = await tx.ownerSession.updateMany({
      where: {
        id: sessionId,
        ownerIdentityId,
        revokedAt: null,
        expiresAt: { gt: now },
        ownerIdentity: { is: { status: 'active' } },
        ...(requireRecentAuthentication ? {
          OR: [
            { createdAt: { gt: recentCutoff, lte: now } },
            { stepUpAt: { gt: recentCutoff, lte: now } },
          ],
        } : {}),
      },
      data: stepUp ? { stepUpAt: now, lastSeenAt: now } : { lastSeenAt: now },
    });
    if (updated.count !== 1) throw new Error('Owner session is no longer active');
  }

  private hashChallenge(challenge: string): string {
    // Challenge hashing matches OwnerIdentityStore's persisted challenge format.
    return createChallengeHash(challenge);
  }
}

function createChallengeHash(challenge: string): string {
  return createHash('sha256').update(challenge, 'utf8').digest('hex');
}
