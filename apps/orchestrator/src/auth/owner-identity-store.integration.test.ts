import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { OwnerIdentityStore, ownerStepUpContextHash } from './owner-identity-store.js';

const enabled = process.env.ECEP_RUN_POSTGRES_INTEGRATION === '1';
const writer = new PrismaClient();
const competingWriter = new PrismaClient();
let ownerId: string | null = null;
let fixtureAgentId: string | null = null;
const providerIds: string[] = [];

afterAll(async () => {
  if (enabled) {
    await writer.ownerAuthAudit.deleteMany({ where: { OR: [
      ...(ownerId ? [{ ownerIdentityId: ownerId }] : []),
      { providerUserId: { in: providerIds } },
    ] } });
  }
  if (enabled && ownerId) {
    await writer.session.deleteMany({ where: { ownerIdentityId: ownerId } });
    if (fixtureAgentId) await writer.task.deleteMany({ where: { createdById: fixtureAgentId } });
    await writer.task.deleteMany({ where: { ownerIdentityId: ownerId } });
    if (fixtureAgentId) await writer.agent.deleteMany({ where: { id: fixtureAgentId } });
    await writer.conversation.deleteMany({ where: { ownerIdentityId: ownerId } });
    await writer.project.deleteMany({ where: { ownerIdentityId: ownerId } });
    await writer.ownerAuthChallenge.deleteMany({ where: { ownerIdentityId: ownerId } });
    await writer.ownerSession.deleteMany({ where: { ownerIdentityId: ownerId } });
    await writer.ownerPasskey.deleteMany({ where: { ownerIdentityId: ownerId } });
    await writer.ownerIdentity.deleteMany({ where: { id: ownerId } });
  }
  await Promise.all([writer.$disconnect(), competingWriter.$disconnect()]);
});

describe.runIf(enabled)('PostgreSQL owner identity persistence', () => {
  it('allows only the configured GitHub owner to bootstrap once and persists revocable sessions', async () => {
    const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
    const providerUserId = String(700000000 + Number.parseInt(suffix.slice(0, 8), 16));
    providerIds.push(providerUserId, String(Number(providerUserId) + 1));
    const now = new Date();
    const first = new OwnerIdentityStore(writer);
    const competing = new OwnerIdentityStore(competingWriter);

    await expect(first.bootstrapGithubOwner({
      providerUserId: String(Number(providerUserId) + 1), providerLogin: 'not-owner',
      expectedOwnerGithubId: providerUserId, now,
    })).rejects.toThrow(/not authorized/);

    const outcomes = await Promise.allSettled([
      first.bootstrapGithubOwner({ providerUserId, providerLogin: 'verified-owner', expectedOwnerGithubId: providerUserId, now }),
      competing.bootstrapGithubOwner({ providerUserId, providerLogin: 'verified-owner', expectedOwnerGithubId: providerUserId, now }),
    ]);
    expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const winner = outcomes.find((result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof first.bootstrapGithubOwner>>> => result.status === 'fulfilled')!;
    ownerId = winner.value.id;

    const legacySessionId = 'legacy-' + randomUUID();
    await writer.session.create({ data: { projectName: 'legacy-session', sessionId: legacySessionId, status: 'IDLE' } });
    expect(await first.claimUnownedWorkspaceSessions(ownerId)).toBeGreaterThanOrEqual(1);
    expect(await writer.session.findUnique({ where: { sessionId: legacySessionId } })).toMatchObject({
      ownerIdentityId: ownerId,
    });

    const legacyProject = await writer.project.create({ data: { name: 'legacy-project-' + suffix } });
    const legacyConversation = await writer.conversation.create({ data: { participants: [] } });
    const fixtureAgent = await writer.agent.create({ data: {
      configId: 'owner-resource-test-' + suffix, name: 'Owner Resource Test', role: 'test', icon: 'test',
    } });
    fixtureAgentId = fixtureAgent.id;
    const legacyTask = await writer.task.create({ data: {
      title: 'legacy-task-' + suffix, createdById: fixtureAgent.id, projectId: legacyProject.id,
    } });
    const claimed = await first.claimUnownedCreatorResources(ownerId);
    expect(claimed.projects).toBeGreaterThanOrEqual(1);
    expect(claimed.tasks).toBeGreaterThanOrEqual(1);
    expect(claimed.conversations).toBeGreaterThanOrEqual(1);
    expect(await writer.task.findUnique({ where: { id: legacyTask.id } })).toMatchObject({
      ownerIdentityId: ownerId,
    });
    expect(await writer.project.findUnique({ where: { id: legacyProject.id } })).toMatchObject({
      ownerIdentityId: ownerId,
    });
    expect(await writer.conversation.findUnique({ where: { id: legacyConversation.id } })).toMatchObject({
      ownerIdentityId: ownerId,
    });

    const challenge = 'challenge-' + randomUUID();
    await first.createChallenge({ ownerIdentityId: ownerId, challenge, purpose: 'passkey_registration',
      expiresAt: new Date(now.getTime() + 60_000), now });
    expect(await first.consumeChallenge(challenge, 'passkey_registration',
      new Date(now.getTime() + 500), 'not-the-owner')).toBe(false);
    const consumed = await Promise.all([
      first.consumeChallenge(challenge, 'passkey_registration', new Date(now.getTime() + 1_000), ownerId!),
      competing.consumeChallenge(challenge, 'passkey_registration', new Date(now.getTime() + 1_000), ownerId!),
    ]);
    expect(consumed.filter(Boolean)).toHaveLength(1);

    const nativeCode = randomUUID().replace(/-/g, '').padEnd(43, 'n').slice(0, 43);
    const nativePkceChallenge = randomUUID().replace(/-/g, '').padEnd(43, 'p').slice(0, 43);
    await first.createChallenge({
      ownerIdentityId: ownerId,
      challenge: nativeCode,
      purpose: 'oauth',
      contextHash: nativePkceChallenge,
      expiresAt: new Date(now.getTime() + 60_000),
      now,
    });
    expect(await first.consumeNativeHandoff(nativeCode, 'wrong-pkce-challenge', new Date(now.getTime() + 500))).toBeNull();
    const nativeConsumes = await Promise.all([
      first.consumeNativeHandoff(nativeCode, nativePkceChallenge, new Date(now.getTime() + 1_000)),
      competing.consumeNativeHandoff(nativeCode, nativePkceChallenge, new Date(now.getTime() + 1_000)),
    ]);
    expect(nativeConsumes.filter(Boolean)).toEqual([ownerId]);
    expect(await first.consumeNativeHandoff(nativeCode, nativePkceChallenge, new Date(now.getTime() + 2_000))).toBeNull();

    const token = 'session-' + randomUUID();
    const csrfToken = 'csrf-' + randomUUID();
    await first.createSession({ ownerIdentityId: ownerId, token, csrfToken,
      expiresAt: new Date(now.getTime() + 60_000), now });
    expect(await competing.resolveSession(token, new Date(now.getTime() + 2_000))).toMatchObject({
      ownerIdentityId: ownerId, providerUserId, providerLogin: 'verified-owner',
    });
    const stored = await writer.ownerSession.findFirst({ where: { ownerIdentityId: ownerId } });
    expect(stored?.tokenHash).not.toBe(token);
    expect(await first.verifyCsrfToken(token, csrfToken, new Date(now.getTime() + 2_500))).toBe(true);
    const stepUpHash = ownerStepUpContextHash({
      workItemId: 'work-step-up', revision: 2, commitSha: 'b'.repeat(40),
    });
    expect(await first.markSessionStepUp(token, stepUpHash, new Date(now.getTime() + 2_750))).toBe(true);
    expect(await writer.ownerSession.findUnique({ where: { tokenHash: stored!.tokenHash } })).toMatchObject({
      stepUpAt: new Date(now.getTime() + 2_750), stepUpContextHash: stepUpHash,
    });
    expect(await first.markSessionStepUp('unknown-session-token', stepUpHash, new Date(now.getTime() + 2_800))).toBe(false);
    expect(await first.verifyCsrfToken(token, 'wrong-csrf-token', new Date(now.getTime() + 2_500))).toBe(false);
    expect(await first.revokeSession(token, new Date(now.getTime() + 3_000))).toBe(true);
    expect(await first.verifyCsrfToken(token, csrfToken, new Date(now.getTime() + 4_000))).toBe(false);
    expect(await competing.resolveSession(token, new Date(now.getTime() + 4_000))).toBeNull();
  });
});
