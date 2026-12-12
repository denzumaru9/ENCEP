import type { PrismaClient } from '@prisma/client';
import {
  hashOpaqueToken,
  hashPassword,
  randomOpaqueToken,
  signAccessToken,
  verifyAccessToken,
  verifyPassword,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCode,
  generateTotpSecret,
  verifyTotpCode,
  constantTimeEqualString,
  type AccessTokenClaims,
} from './crypto.js';

const ACCESS_TTL_SECONDS = 10 * 60;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_PERMISSIONS = [
  ['assistant', 'chat'],
  ['session', 'create'],
  ['session', 'read'],
  ['session', 'write'],
  ['session', 'stop'],
  ['security', 'manage'],
  ['creator_context', 'read'],
  ['creator_context', 'manage'],
  ['integration', 'read'],
  ['integration', 'manage'],
  ['opportunity', 'read'],
  ['opportunity', 'manage'],
  ['product_service_blueprint', 'read'],
  ['product_service_blueprint', 'manage'],
] as const;

export interface SafeCreator {
  id: string;
  email: string;
  displayName: string;
  createdAt: Date;
}

export interface MfaChallengeResult { mfaRequired: true; challengeToken: string }

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: number;
  creator: SafeCreator;
  recoveryCodes?: string[];
}

export class AuthError extends Error {
  constructor(message: string, readonly statusCode = 401) {
    super(message);
    this.name = 'AuthError';
  }
}

export class CreatorAuthService {
  constructor(
    private readonly db: PrismaClient,
    private readonly secret: string,
    private readonly allowPublicRegistration = false,
    private readonly bootstrapToken?: string,
  ) {
    if (secret.length < 32) throw new Error('AICOMP_AUTH_SECRET must contain at least 32 characters');
  }

  async isRegistrationOpen(): Promise<boolean> {
    const creatorCount = await this.db.creator.count();
    if (creatorCount === 0) return Boolean(this.bootstrapToken);
    return this.allowPublicRegistration;
  }

  async register(input: { email: string; displayName: string; password: string; bootstrapToken?: string }): Promise<AuthTokens> {
    const email = input.email.trim().toLowerCase();
    const displayName = input.displayName.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      throw new AuthError('Email address is invalid', 400);
    }
    if (displayName.length < 2 || displayName.length > 80) {
      throw new AuthError('Display name must contain 2–80 characters', 400);
    }
    if (input.password.length < 12 || input.password.length > 128) {
      throw new AuthError('Password must contain 12–128 characters', 400);
    }
    const existing = await this.db.creator.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw new AuthError('Unable to create account with these details', 409);

    const passwordHash = await hashPassword(input.password);
    try {
      const registration = await this.db.$transaction(async (tx) => {
        const existingCreatorCount = await tx.creator.count();
        if (existingCreatorCount === 0) {
          if (!this.bootstrapToken || !input.bootstrapToken || !constantTimeEqualString(input.bootstrapToken, this.bootstrapToken)) {
            throw new AuthError('A valid creator bootstrap token is required for the first account', 403);
          }
        } else if (!this.allowPublicRegistration) {
          throw new AuthError('Creator registration is closed after the first owner account is created', 403);
        }
        const created = await tx.creator.create({
          data: { email, displayName, passwordHash },
          select: { id: true, email: true, displayName: true, createdAt: true },
        });
        await tx.creatorPermission.createMany({
          data: DEFAULT_PERMISSIONS.map(([resource, action]) => ({
            creatorId: created.id, resource, action, granted: true,
          })),
        });
        await tx.creatorSafetyState.create({ data: { creatorId: created.id } });
        const recoveryCodes = Array.from({ length: 10 }, () => generateRecoveryCode());
        await tx.creatorRecoveryCode.createMany({
          data: recoveryCodes.map((code) => ({
            creatorId: created.id, purpose: 'ACCOUNT_RECOVERY', codeHash: hashOpaqueToken(code),
          })),
        });
        await tx.securityAuditLog.create({
          data: { creatorId: created.id, action: 'creator.register', outcome: 'success' },
        });
        return { creator: created, recoveryCodes };
      }, { isolationLevel: 'Serializable' });
      return { ...await this.issueSession(registration.creator), recoveryCodes: registration.recoveryCodes };
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
        throw new AuthError('Unable to create account with these details', 409);
      }
      throw error;
    }
  }

  async login(emailInput: string, password: string): Promise<AuthTokens | MfaChallengeResult> {
    const email = emailInput.trim().toLowerCase();
    const creator = await this.db.creator.findUnique({ where: { email } });
    if (!creator || creator.disabledAt || !(await verifyPassword(password, creator.passwordHash))) {
      await this.db.securityAuditLog.create({
        data: { action: 'creator.login', outcome: 'denied', metadata: { emailDomain: email.split('@')[1]?.slice(0, 100) ?? '' } },
      });
      throw new AuthError('Email or password is incorrect');
    }
    await this.db.securityAuditLog.create({
      data: { creatorId: creator.id, action: 'creator.login', outcome: creator.mfaEnabled ? 'mfa_required' : 'success' },
    });
    if (creator.mfaEnabled) return this.createMfaChallenge(creator.id);
    return this.issueSession(creator);
  }

  private async createMfaChallenge(creatorId: string): Promise<MfaChallengeResult> {
    const challengeToken = randomOpaqueToken(32);
    await this.db.creatorMfaChallenge.create({
      data: {
        creatorId,
        challengeTokenHash: hashOpaqueToken(challengeToken),
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      },
    });
    return { mfaRequired: true, challengeToken };
  }

  async verifyMfaChallenge(challengeToken: string, codeInput: string): Promise<AuthTokens> {
    if (!challengeToken || challengeToken.length > 256 || !codeInput || codeInput.length > 32) {
      throw new AuthError('MFA challenge is invalid');
    }
    const challenge = await this.db.creatorMfaChallenge.findUnique({
      where: { challengeTokenHash: hashOpaqueToken(challengeToken) },
      include: { creator: true },
    });
    if (!challenge || challenge.consumedAt || challenge.expiresAt <= new Date()
      || challenge.creator.disabledAt || !challenge.creator.mfaEnabled
      || !challenge.creator.totpSecretEncrypted) {
      throw new AuthError('MFA challenge has expired. Please sign in again.');
    }

    const creator = challenge.creator;
    const encryptedSecret = creator.totpSecretEncrypted;
    if (!encryptedSecret) throw new AuthError('MFA secret is unavailable');
    const code = codeInput.trim().toUpperCase();
    const secret = decryptTotpSecret(encryptedSecret, this.secret);
    const step = verifyTotpCode(secret, code, Date.now(), creator.lastTotpStep ?? -1);
    let verified = false;

    if (step !== null) {
      const updated = await this.db.creator.updateMany({
        where: {
          id: creator.id,
          mfaEnabled: true,
          OR: [{ lastTotpStep: null }, { lastTotpStep: { lt: step } }],
        },
        data: { lastTotpStep: step },
      });
      verified = updated.count === 1;
    }

    if (!verified) {
      const recoveryCode = await this.db.creatorRecoveryCode.findFirst({
        where: {
          creatorId: creator.id,
          purpose: 'MFA_BACKUP',
          codeHash: hashOpaqueToken(code),
          usedAt: null,
        },
        select: { id: true },
      });
      if (recoveryCode) {
        const used = await this.db.creatorRecoveryCode.updateMany({
          where: { id: recoveryCode.id, usedAt: null },
          data: { usedAt: new Date() },
        });
        verified = used.count === 1;
      }
    }
    if (!verified) throw new AuthError('Authenticator code or backup code is incorrect', 403);

    const consumed = await this.db.creatorMfaChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null, expiresAt: { gt: new Date() } },
      data: { consumedAt: new Date() },
    });
    if (consumed.count !== 1) throw new AuthError('MFA challenge has already been used');
    await this.db.securityAuditLog.create({
      data: { creatorId: creator.id, action: 'creator.mfa.login', outcome: 'success' },
    });
    return this.issueSession(creator);
  }

  async setupMfa(creatorId: string, password: string) {
    const creator = await this.db.creator.findUnique({ where: { id: creatorId } });
    if (!creator || creator.disabledAt || !(await verifyPassword(password, creator.passwordHash))) {
      throw new AuthError('Password verification failed', 403);
    }
    if (creator.mfaEnabled) throw new AuthError('MFA is already enabled');
    const secret = generateTotpSecret();
    await this.db.creator.update({
      where: { id: creatorId },
      data: { pendingTotpSecretEncrypted: encryptTotpSecret(secret, this.secret) },
    });
    const label = encodeURIComponent(`AIComp:${creator.email}`);
    const issuer = encodeURIComponent('AIComp');
    const otpauthUri = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
    return { secret, otpauthUri };
  }

  async enableMfa(creatorId: string, code: string): Promise<string[]> {
    const creator = await this.db.creator.findUnique({ where: { id: creatorId } });
    if (!creator || creator.mfaEnabled || !creator.pendingTotpSecretEncrypted) {
      throw new AuthError('Start MFA setup before enabling it');
    }
    const secret = decryptTotpSecret(creator.pendingTotpSecretEncrypted, this.secret);
    const step = verifyTotpCode(secret, code);
    if (step === null) throw new AuthError('Authenticator code is incorrect', 403);
    const recoveryCodes = Array.from({ length: 10 }, () => generateRecoveryCode());
    await this.db.$transaction([
      this.db.creator.update({
        where: { id: creatorId },
        data: {
          mfaEnabled: true,
          totpSecretEncrypted: creator.pendingTotpSecretEncrypted,
          pendingTotpSecretEncrypted: null,
          lastTotpStep: step,
        },
      }),
      this.db.creatorRecoveryCode.deleteMany({ where: { creatorId, purpose: 'MFA_BACKUP' } }),
      this.db.creatorRecoveryCode.createMany({
        data: recoveryCodes.map((recoveryCode) => ({
          creatorId, purpose: 'MFA_BACKUP', codeHash: hashOpaqueToken(recoveryCode),
        })),
      }),
      this.db.securityAuditLog.create({
        data: { creatorId, action: 'creator.mfa.enable', outcome: 'success' },
      }),
    ]);
    return recoveryCodes;
  }

  async disableMfa(creatorId: string, password: string, code: string): Promise<void> {
    const creator = await this.db.creator.findUnique({ where: { id: creatorId } });
    if (!creator || !creator.mfaEnabled || !creator.totpSecretEncrypted
      || !(await verifyPassword(password, creator.passwordHash))) {
      throw new AuthError('Password verification failed', 403);
    }
    const secret = decryptTotpSecret(creator.totpSecretEncrypted, this.secret);
    const step = verifyTotpCode(secret, code, Date.now(), creator.lastTotpStep ?? -1);
    if (step === null) throw new AuthError('Authenticator code is incorrect or already used', 403);
    await this.db.$transaction([
      this.db.creator.update({
        where: { id: creatorId },
        data: {
          mfaEnabled: false,
          totpSecretEncrypted: null,
          pendingTotpSecretEncrypted: null,
          lastTotpStep: null,
        },
      }),
      this.db.creatorRecoveryCode.deleteMany({ where: { creatorId, purpose: 'MFA_BACKUP' } }),
      this.db.securityAuditLog.create({
        data: { creatorId, action: 'creator.mfa.disable', outcome: 'success' },
      }),
    ]);
  }

  async regenerateAccountRecoveryCodes(creatorId: string, password: string): Promise<string[]> {
    const creator = await this.db.creator.findUnique({ where: { id: creatorId } });
    if (!creator || creator.disabledAt || !(await verifyPassword(password, creator.passwordHash))) {
      throw new AuthError('Password verification failed', 403);
    }
    const recoveryCodes = Array.from({ length: 10 }, () => generateRecoveryCode());
    await this.db.$transaction([
      this.db.creatorRecoveryCode.deleteMany({ where: { creatorId, purpose: 'ACCOUNT_RECOVERY', usedAt: null } }),
      this.db.creatorRecoveryCode.createMany({
        data: recoveryCodes.map((code) => ({
          creatorId, purpose: 'ACCOUNT_RECOVERY', codeHash: hashOpaqueToken(code),
        })),
      }),
      this.db.securityAuditLog.create({
        data: { creatorId, action: 'creator.account.recovery_codes.regenerate', outcome: 'success' },
      }),
    ]);
    return recoveryCodes;
  }

  async recoverAccount(emailInput: string, recoveryCodeInput: string, newPassword: string): Promise<void> {
    if (newPassword.length < 12 || newPassword.length > 128) {
      throw new AuthError('New password must contain 12–128 characters', 400);
    }
    const email = emailInput.trim().toLowerCase();
    const creator = await this.db.creator.findUnique({ where: { email } });
    if (!creator || creator.disabledAt) throw new AuthError('Recovery could not be completed', 403);
    const recovery = await this.db.creatorRecoveryCode.findFirst({
      where: {
        creatorId: creator.id,
        purpose: 'ACCOUNT_RECOVERY',
        codeHash: hashOpaqueToken(recoveryCodeInput.trim().toUpperCase()),
        usedAt: null,
      },
      select: { id: true },
    });
    if (!recovery) throw new AuthError('Recovery could not be completed', 403);
    const passwordHash = await hashPassword(newPassword);
    await this.db.$transaction(async (tx) => {
      const used = await tx.creatorRecoveryCode.updateMany({
        where: { id: recovery.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (used.count !== 1) throw new AuthError('Recovery code has already been used', 403);
      await tx.creator.update({ where: { id: creator.id }, data: { passwordHash } });
      await tx.creatorAuthSession.updateMany({
        where: { creatorId: creator.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.creatorMfaChallenge.updateMany({
        where: { creatorId: creator.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      await tx.securityAuditLog.create({
        data: { creatorId: creator.id, action: 'creator.account.recovery', outcome: 'success' },
      });
    });
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    if (!refreshToken || refreshToken.length > 256) throw new AuthError('Refresh session is invalid');
    const existing = await this.db.creatorAuthSession.findUnique({
      where: { refreshTokenHash: hashOpaqueToken(refreshToken) },
      include: { creator: true },
    });
    if (!existing || existing.revokedAt || existing.expiresAt <= new Date() || existing.creator.disabledAt) {
      throw new AuthError('Refresh session has expired. Please sign in again.');
    }
    const rotation = await this.db.creatorAuthSession.updateMany({
      where: { id: existing.id, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date(), lastUsedAt: new Date() },
    });
    if (rotation.count !== 1) throw new AuthError('Refresh session has already been used. Please sign in again.');
    await this.db.securityAuditLog.create({
      data: { creatorId: existing.creatorId, action: 'creator.session.refresh', outcome: 'success' },
    });
    return this.issueSession(existing.creator);
  }

  async logout(claims: AccessTokenClaims): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await tx.creatorAuthSession.updateMany({
        where: { id: claims.sid, creatorId: claims.sub, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.securityAuditLog.create({
        data: { creatorId: claims.sub, action: 'creator.logout', outcome: 'success' },
      });
    });
  }

  async logoutRefresh(refreshToken: string): Promise<void> {
    if (!refreshToken || refreshToken.length > 256) return;
    await this.db.creatorAuthSession.updateMany({
      where: { refreshTokenHash: hashOpaqueToken(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async authenticate(token: string): Promise<{ creatorId: string; sessionId: string }> {
    const claims = verifyAccessToken(token, this.secret);
    if (!claims) throw new AuthError('Authentication required');
    const session = await this.db.creatorAuthSession.findFirst({
      where: {
        id: claims.sid,
        creatorId: claims.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        creator: { disabledAt: null },
      },
      select: { id: true, creatorId: true },
    });
    if (!session) throw new AuthError('Authentication session is no longer valid');
    return { creatorId: session.creatorId, sessionId: session.id };
  }

  async listSessions(creatorId: string, currentSessionId: string) {
    const sessions = await this.db.creatorAuthSession.findMany({
      where: { creatorId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: 'desc' },
      select: { id: true, createdAt: true, lastUsedAt: true, expiresAt: true },
    });
    return sessions.map((session) => ({ ...session, current: session.id === currentSessionId }));
  }

  async revokeSession(creatorId: string, sessionId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const result = await tx.creatorAuthSession.updateMany({
        where: { id: sessionId, creatorId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (result.count !== 1) throw new AuthError('Session not found or already revoked', 404);
      await tx.securityAuditLog.create({
        data: { creatorId, action: 'creator.session.revoke', outcome: 'success' },
      });
    });
  }

  async updatePermission(creatorId: string, resource: string, action: string, granted: boolean): Promise<void> {
    const allowed = new Set([
      'assistant:chat', 'session:create', 'session:read', 'session:write', 'session:stop', 'security:manage',
      'creator_context:read', 'creator_context:manage', 'integration:read', 'integration:manage', 'opportunity:read', 'opportunity:manage', 'product_service_blueprint:read', 'product_service_blueprint:manage',
    ]);
    const key = `${resource}:${action}`;
    if (!allowed.has(key)) throw new AuthError('Unknown permission', 400);
    if (key === 'security:manage' && !granted) {
      throw new AuthError('The account owner cannot revoke their own emergency security control', 400);
    }
    await this.db.$transaction(async (tx) => {
      await tx.creatorPermission.upsert({
        where: { creatorId_resource_action: { creatorId, resource, action } },
        create: { creatorId, resource, action, granted },
        update: { granted },
      });
      await tx.securityAuditLog.create({
        data: { creatorId, action: 'creator.permission.update', outcome: 'success', metadata: { resource, action, granted } },
      });
    });
  }

  async getCreator(creatorId: string): Promise<SafeCreator | null> {
    return this.db.creator.findUnique({
      where: { id: creatorId, disabledAt: null },
      select: { id: true, email: true, displayName: true, createdAt: true },
    });
  }

  async getAccountState(creatorId: string) {
    const [creator, permissions, safetyState] = await Promise.all([
      this.getCreator(creatorId),
      this.db.creatorPermission.findMany({
        where: { creatorId, granted: true },
        select: { resource: true, action: true },
      }),
      this.db.creatorSafetyState.findUnique({
        where: { creatorId },
        select: { emergencyStopped: true, reason: true, stoppedAt: true },
      }),
    ]);
    if (!creator) throw new AuthError('Creator account is unavailable');
    return {
      creator,
      permissions: permissions.map((item) => `${item.resource}:${item.action}`),
      emergencyStopped: safetyState?.emergencyStopped ?? false,
      emergencyStopReason: safetyState?.reason ?? null,
      mfaEnabled: (await this.db.creator.findUnique({ where: { id: creatorId }, select: { mfaEnabled: true } }))?.mfaEnabled ?? false,
    };
  }

  async requirePermission(creatorId: string, resource: string, action: string): Promise<void> {
    const permission = await this.db.creatorPermission.findUnique({
      where: { creatorId_resource_action: { creatorId, resource, action } },
      select: { granted: true },
    });
    if (!permission?.granted) throw new AuthError('This action is not permitted for this creator account', 403);
  }

  async assertNotEmergencyStopped(creatorId: string): Promise<void> {
    const state = await this.db.creatorSafetyState.findUnique({
      where: { creatorId },
      select: { emergencyStopped: true },
    });
    if (state?.emergencyStopped) throw new AuthError('JARVIS is stopped by the creator emergency control', 423);
  }

  async emergencyStop(creatorId: string, reason?: string): Promise<void> {
    const safeReason = reason?.trim().slice(0, 240) || 'Creator emergency stop';
    await this.db.$transaction([
      this.db.creatorSafetyState.upsert({
        where: { creatorId },
        create: { creatorId, emergencyStopped: true, reason: safeReason, stoppedAt: new Date() },
        update: { emergencyStopped: true, reason: safeReason, stoppedAt: new Date() },
      }),
      this.db.securityAuditLog.create({
        data: { creatorId, action: 'security.emergency_stop', outcome: 'success', metadata: { reason: safeReason } },
      }),
    ]);
  }

  async resumeAfterEmergencyStop(creatorId: string, password: string): Promise<void> {
    const creator = await this.db.creator.findUnique({ where: { id: creatorId } });
    if (!creator || !(await verifyPassword(password, creator.passwordHash))) {
      throw new AuthError('Password verification failed', 403);
    }
    await this.db.$transaction([
      this.db.creatorSafetyState.upsert({
        where: { creatorId },
        create: { creatorId, emergencyStopped: false },
        update: { emergencyStopped: false, reason: null, stoppedAt: null },
      }),
      this.db.securityAuditLog.create({
        data: { creatorId, action: 'security.emergency_resume', outcome: 'success' },
      }),
    ]);
  }

  private async issueSession(creator: SafeCreator): Promise<AuthTokens> {
    const refreshToken = randomOpaqueToken(48);
    const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);
    const session = await this.db.creatorAuthSession.create({
      data: { creatorId: creator.id, refreshTokenHash: hashOpaqueToken(refreshToken), expiresAt },
      select: { id: true },
    });
    const now = Math.floor(Date.now() / 1000);
    const accessTokenExpiresAt = now + ACCESS_TTL_SECONDS;
    const accessToken = signAccessToken({
      sub: creator.id,
      sid: session.id,
      iat: now,
      exp: accessTokenExpiresAt,
    }, this.secret);
    return { accessToken, refreshToken, accessTokenExpiresAt, creator };
  }
}
