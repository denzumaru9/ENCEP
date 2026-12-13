import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { PrismaClient } from '@prisma/client';
import { AuthError, type CreatorAuthService } from '../security/creator-auth-service.js';
import { createCreatorIntelligenceHandler } from './creator-intelligence-handler.js';
import type { CreatorIntelligenceService } from './creator-intelligence-service.js';

describe('creator intelligence HTTP boundary', () => {
  let server: ReturnType<typeof createServer> | undefined;

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (server?.listening) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
    server = undefined;
  });

  async function start(auth: CreatorAuthService, service: CreatorIntelligenceService, knowledge?: any, providerConnections?: any, opportunities?: any, productBlueprints?: any, marketingDrafts?: any, backgroundTasks?: any) {
    const handler = createCreatorIntelligenceHandler({} as PrismaClient, auth, service, knowledge, providerConnections, opportunities, productBlueprints, marketingDrafts, backgroundTasks);
    server = createServer((req, res) => {
      void handler(req, res).then((handled) => {
        if (!handled) { res.writeHead(404); res.end(); }
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it('derives creator scope from the authenticated session, not a body-supplied creatorId', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-authenticated', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const service = {
      createGoal: vi.fn().mockResolvedValue({ id: 'goal-1' }),
    } as unknown as CreatorIntelligenceService;
    const base = await start(auth, service);
    const response = await fetch(`${base}/creator/goals`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ creatorId: 'creator-attacker', title: 'Goal' }),
    });
    expect(response.status).toBe(201);
    expect(service.createGoal).toHaveBeenCalledWith('creator-authenticated', expect.objectContaining({ creatorId: 'creator-attacker' }));
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-authenticated', 'creator_context', 'manage');
  });

  it('requires the read permission for context snapshots', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const service = { buildContext: vi.fn().mockResolvedValue({ creatorId: 'creator-a' }) } as unknown as CreatorIntelligenceService;
    const base = await start(auth, service);
    const response = await fetch(`${base}/creator/context`, { headers: { Authorization: 'Bearer test-token' } });
    expect(response.status).toBe(200);
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-a', 'creator_context', 'read');
    expect(service.buildContext).toHaveBeenCalledWith('creator-a');
  });

  it('uses dedicated marketing permissions without requiring broad creator_context access', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const marketingDrafts = { list: vi.fn().mockResolvedValue([{ id: 'draft-a' }]) };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, undefined, undefined, undefined, marketingDrafts);
    const response = await fetch(`${base}/creator/marketing-drafts`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(response.status).toBe(200);
    expect(marketingDrafts.list).toHaveBeenCalledWith('creator-a', 20);
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-a', 'marketing_draft', 'read');
    expect(auth.requirePermission).not.toHaveBeenCalledWith('creator-a', 'creator_context', 'read');
  });

  it('requires blueprint read access when creating a marketing draft from a blueprint', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
      assertNotEmergencyStopped: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const marketingDrafts = { create: vi.fn().mockResolvedValue({ id: 'draft-a' }) };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, undefined, undefined, undefined, marketingDrafts);
    const response = await fetch(`${base}/creator/product-service-blueprints/blueprint-a/marketing-drafts`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'SOCIAL_POST', audienceHypothesis: 'Audience', contentGoal: 'Explain service' }),
    });
    expect(response.status).toBe(201);
    expect(marketingDrafts.create).toHaveBeenCalledWith('creator-a', 'blueprint-a', expect.any(Object));
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-a', 'marketing_draft', 'manage');
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-a', 'product_service_blueprint', 'read');
    expect(auth.requirePermission).not.toHaveBeenCalledWith('creator-a', 'creator_context', 'manage');
  });

  it('blocks marketing draft mutations when the Creator emergency stop is active', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
      assertNotEmergencyStopped: vi.fn().mockRejectedValue(new AuthError('Emergency stop is active', 423)),
    } as unknown as CreatorAuthService;
    const marketingDrafts = { create: vi.fn() };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, undefined, undefined, undefined, marketingDrafts);
    const response = await fetch(`${base}/creator/product-service-blueprints/blueprint-a/marketing-drafts`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'SOCIAL_POST', audienceHypothesis: 'Audience', contentGoal: 'Explain service' }),
    });
    expect(response.status).toBe(423);
    expect(auth.assertNotEmergencyStopped).toHaveBeenCalledWith('creator-a');
    expect(marketingDrafts.create).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated requests before checking Creator permissions', async () => {
    const auth = {
      authenticate: vi.fn().mockRejectedValue(new AuthError('Unauthorized', 401)),
      requirePermission: vi.fn(),
    } as unknown as CreatorAuthService;
    const service = { getProfile: vi.fn() } as unknown as CreatorIntelligenceService;
    const base = await start(auth, service);
    const response = await fetch(`${base}/creator/profile`);
    expect(response.status).toBe(401);
    expect(auth.requirePermission).not.toHaveBeenCalled();
    expect(service.getProfile).not.toHaveBeenCalled();
  });

  it('rejects oversized JSON bodies before invoking Creator mutations', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const service = { createGoal: vi.fn() } as unknown as CreatorIntelligenceService;
    const base = await start(auth, service);
    const response = await fetch(`${base}/creator/goals`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'x'.repeat(17_000) }),
    });
    expect(response.status).toBe(413);
    expect(service.createGoal).not.toHaveBeenCalled();
  });

  it('rejects untrusted browser origins before authentication', async () => {
    const auth = { authenticate: vi.fn() } as unknown as CreatorAuthService;
    const service = {} as CreatorIntelligenceService;
    const base = await start(auth, service);
    const response = await fetch(`${base}/creator/profile`, { headers: { Origin: 'https://untrusted.example' } });
    expect(response.status).toBe(403);
    expect(auth.authenticate).not.toHaveBeenCalled();
  });

  it('requires an Origin header for production mutations before authentication', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AICOMP_WEB_ORIGIN', 'https://app.example');
    const auth = { authenticate: vi.fn(), requirePermission: vi.fn() } as unknown as CreatorAuthService;
    const service = { updateProfile: vi.fn() } as unknown as CreatorIntelligenceService;
    const base = await start(auth, service);
    const response = await fetch(`${base}/creator/profile`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Creator' }),
    });
    expect(response.status).toBe(403);
    expect(auth.authenticate).not.toHaveBeenCalled();
    expect(service.updateProfile).not.toHaveBeenCalled();
  });

  it('allows production mutations only from the configured web origin', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AICOMP_WEB_ORIGIN', 'https://app.example');
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const service = { updateProfile: vi.fn().mockResolvedValue({ creatorId: 'creator-a' }) } as unknown as CreatorIntelligenceService;
    const base = await start(auth, service);
    const denied = await fetch(`${base}/creator/profile`, {
      method: 'PUT',
      headers: { Origin: 'https://attacker.example', Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Creator' }),
    });
    expect(denied.status).toBe(403);
    expect(auth.authenticate).not.toHaveBeenCalled();

    const allowed = await fetch(`${base}/creator/profile`, {
      method: 'PUT',
      headers: { Origin: 'https://app.example', Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Creator' }),
    });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://app.example');
    expect(service.updateProfile).toHaveBeenCalledWith('creator-a', { displayName: 'Creator' });
  });

  it('exposes knowledge ingestion only through the authenticated Creator context', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-authenticated', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const service = {} as CreatorIntelligenceService;
    const knowledge = {
      createTextRecord: vi.fn().mockResolvedValue({ source: { id: 'source-a' }, record: { id: 'record-a' }, replayed: false }),
    };
    const base = await start(auth, service, knowledge);
    const response = await fetch(`${base}/creator/knowledge`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'request-123',
      },
      body: JSON.stringify({ title: 'Notes', content: 'Creator supplied text', creatorId: 'attacker-id' }),
    });
    expect(response.status).toBe(201);
    expect(knowledge.createTextRecord).toHaveBeenCalledWith(
      'creator-authenticated',
      expect.objectContaining({ creatorId: 'attacker-id', title: 'Notes' }),
      'request-123',
    );
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-authenticated', 'creator_context', 'manage');
  });

  it('assembles Creator-scoped evidence with the Phase 5 deterministic assessment', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-authenticated', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const knowledge = {
      search: vi.fn().mockResolvedValue({
        query: 'API security',
        results: [{
          title: 'Security notes',
          sourceId: 'source-a',
          version: 1,
          freshnessState: 'CURRENT',
          retrievedAt: new Date('2026-12-11T00:00:00.000Z'),
          excerpt: 'A bounded security evidence excerpt.',
          locator: 'text:0',
          trustClass: 'USER_SUPPLIED',
          rank: 0.9,
          evidenceReference: { id: 'evidence-a', recordId: 'record-a', contentHash: 'hash-a', locator: 'text:0' },
        }],
      }),
    };
    const base = await start(auth, {} as CreatorIntelligenceService, knowledge);
    const response = await fetch(`${base}/creator/knowledge/research?q=API%20security`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    const body = await response.json() as { mode: string; status: string; evidenceRefs: string[]; assessment: { mode: string } };

    expect(response.status).toBe(200);
    expect(body.mode).toBe('DETERMINISTIC_EVIDENCE_ASSEMBLY');
    expect(body.status).toBe('EVIDENCE_AVAILABLE');
    expect(body.evidenceRefs).toEqual(['evidence-a']);
    expect(body.assessment.mode).toBe('DETERMINISTIC_HEURISTIC');
    expect(knowledge.search).toHaveBeenCalledWith('creator-authenticated', 'API security', undefined);
  });

  it('exposes Creator-scoped knowledge source listing, policy updates, and deletion', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-authenticated', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const knowledge = {
      listSources: vi.fn().mockResolvedValue([{ id: 'source-a' }]),
      updateSourcePolicy: vi.fn().mockResolvedValue({ id: 'source-a', policyState: 'PAUSED' }),
      deleteSource: vi.fn().mockResolvedValue(undefined),
    };
    const base = await start(auth, {} as CreatorIntelligenceService, knowledge);

    const listed = await fetch(`${base}/creator/knowledge/sources`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(listed.status).toBe(200);
    expect(knowledge.listSources).toHaveBeenCalledWith('creator-authenticated', 20);

    const updated = await fetch(`${base}/creator/knowledge/sources/source-a/policy`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ policyState: 'PAUSED' }),
    });
    expect(updated.status).toBe(200);
    expect(knowledge.updateSourcePolicy).toHaveBeenCalledWith('creator-authenticated', 'source-a', 'PAUSED');

    const deleted = await fetch(`${base}/creator/knowledge/sources/source-a`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(deleted.status).toBe(200);
    expect(knowledge.deleteSource).toHaveBeenCalledWith('creator-authenticated', 'source-a');
  });

  it('allows the Idempotency-Key header in knowledge-ingestion CORS preflight', async () => {
    const auth = {
      authenticate: vi.fn(),
      requirePermission: vi.fn(),
    } as unknown as CreatorAuthService;
    const base = await start(auth, {} as CreatorIntelligenceService, {});
    const response = await fetch(`${base}/creator/knowledge`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:3000',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type,idempotency-key',
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-headers')).toContain('Idempotency-Key');
    expect(auth.authenticate).not.toHaveBeenCalled();
  });

  it('requires an idempotency key before accepting knowledge ingestion', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const knowledge = { createTextRecord: vi.fn() };
    const base = await start(auth, {} as CreatorIntelligenceService, knowledge);
    const response = await fetch(`${base}/creator/knowledge`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Notes', content: 'Text' }),
    });
    expect(response.status).toBe(400);
    expect(knowledge.createTextRecord).not.toHaveBeenCalled();
  });


  it('exposes provider connection listing with the dedicated integration read permission', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-authenticated', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const providerConnections = { list: vi.fn().mockResolvedValue([{ id: 'connection-a' }]) };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, providerConnections);
    const response = await fetch(`${base}/creator/integrations/connections`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ connections: [{ id: 'connection-a' }] });
    expect(auth.requirePermission).toHaveBeenCalledTimes(1);
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-authenticated', 'integration', 'read');
    expect(providerConnections.list).toHaveBeenCalledWith('creator-authenticated');
  });

  it('creates provider connection metadata only for the authenticated Creator', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-authenticated', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const providerConnections = {
      create: vi.fn().mockResolvedValue({ id: 'connection-a', status: 'PENDING' }),
    };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, providerConnections);
    const response = await fetch(`${base}/creator/integrations/connections`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId: 'github', accountLabel: 'Main', grantedScopes: [] }),
    });
    expect(response.status).toBe(201);
    expect(providerConnections.create).toHaveBeenCalledWith('creator-authenticated', {
      providerId: 'github', accountLabel: 'Main', grantedScopes: [],
    });
    expect(auth.requirePermission).toHaveBeenCalledTimes(1);
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-authenticated', 'integration', 'manage');
  });

  it('rejects provider connection mutations without integration permission', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockRejectedValue(new AuthError('Forbidden', 403)),
    } as unknown as CreatorAuthService;
    const providerConnections = { create: vi.fn() };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, providerConnections);
    const response = await fetch(`${base}/creator/integrations/connections`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId: 'github', accountLabel: 'Main', grantedScopes: [] }),
    });
    expect(response.status).toBe(403);
    expect(providerConnections.create).not.toHaveBeenCalled();
    expect(auth.requirePermission).toHaveBeenCalledTimes(1);
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-a', 'integration', 'manage');
  });

  it('allows only pause/expiry lifecycle transitions through the public integration route', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const providerConnections = { transition: vi.fn().mockResolvedValue({ id: 'connection-a', status: 'PAUSED' }) };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, providerConnections);
    const response = await fetch(`${base}/creator/integrations/connections/connection-a`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'paused' }),
    });
    expect(response.status).toBe(200);
    expect(providerConnections.transition).toHaveBeenCalledWith('creator-a', 'connection-a', 'paused');
    expect(auth.requirePermission).toHaveBeenCalledTimes(1);
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-a', 'integration', 'manage');
  });


  it('revokes a provider connection through DELETE with integration manage permission', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const providerConnections = { revoke: vi.fn().mockResolvedValue({ id: 'connection-a', status: 'REVOKED' }) };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, providerConnections);
    const response = await fetch(`${base}/creator/integrations/connections/connection-a`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ connection: { id: 'connection-a', status: 'REVOKED' } });
    expect(providerConnections.revoke).toHaveBeenCalledWith('creator-a', 'connection-a');
    expect(auth.requirePermission).toHaveBeenCalledTimes(1);
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-a', 'integration', 'manage');
  });

  it('rejects unsupported or extra provider lifecycle fields before calling the service', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const providerConnections = { transition: vi.fn() };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, providerConnections);
    const unverifiedConnected = await fetch(`${base}/creator/integrations/connections/connection-a`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'connected' }),
    });
    expect(unverifiedConnected.status).toBe(400);

    const unsupported = await fetch(`${base}/creator/integrations/connections/connection-a`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'revoked' }),
    });
    expect(unsupported.status).toBe(400);

    const extraField = await fetch(`${base}/creator/integrations/connections/connection-a`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'paused', providerId: 'attacker-controlled' }),
    });
    expect(extraField.status).toBe(400);
    expect(providerConnections.transition).not.toHaveBeenCalled();
  });




  it('enforces dedicated blueprint permissions before invoking blueprint services', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn(async (_creatorId: string, resource: string) => {
        if (resource === 'product_service_blueprint') throw new AuthError('Blueprint access denied', 403);
      }),
    } as unknown as CreatorAuthService;
    const productBlueprints = { list: vi.fn().mockResolvedValue([]) };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, undefined, undefined, productBlueprints);
    const response = await fetch(`${base}/creator/product-service-blueprints`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(response.status).toBe(403);
    expect(productBlueprints.list).not.toHaveBeenCalled();
    expect(auth.requirePermission).toHaveBeenNthCalledWith(1, 'creator-a', 'product_service_blueprint', 'read');
  });

  it('exposes Creator-scoped human opportunity review annotations', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-authenticated', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
      assertNotEmergencyStopped: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const opportunities = {
      review: vi.fn().mockResolvedValue({ id: 'opp-a', reviewStatus: 'REVIEWED' }),
    };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, undefined, opportunities);
    const response = await fetch(`${base}/creator/opportunities/opp-a/review`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'REVIEWED', note: 'Checked manually.' }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ opportunity: { id: 'opp-a', reviewStatus: 'REVIEWED' } });
    expect(opportunities.review).toHaveBeenCalledWith('creator-authenticated', 'opp-a', { status: 'REVIEWED', note: 'Checked manually.' });
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-authenticated', 'opportunity', 'manage');
    expect(auth.assertNotEmergencyStopped).toHaveBeenCalledWith('creator-authenticated');
  });

  it('exposes Creator-scoped read-only opportunity comparison', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-authenticated', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const opportunities = {
      compare: vi.fn().mockResolvedValue([{ id: 'opp-a', score: 90 }, { id: 'opp-b', score: 70 }]),
    };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, undefined, opportunities);
    const response = await fetch(`${base}/creator/opportunities/compare?ids=opp-a,opp-b`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ opportunities: [{ id: 'opp-a', score: 90 }, { id: 'opp-b', score: 70 }] });
    expect(opportunities.compare).toHaveBeenCalledWith('creator-authenticated', ['opp-a', 'opp-b']);
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-authenticated', 'opportunity', 'read');
  });


  it('requires only dedicated blueprint read permission before listing', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const productBlueprints = { list: vi.fn().mockResolvedValue([{ id: 'blueprint-a' }]) };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, undefined, undefined, productBlueprints);
    const response = await fetch(`${base}/creator/product-service-blueprints`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ blueprints: [{ id: 'blueprint-a' }] });
    expect(auth.requirePermission).toHaveBeenCalledTimes(1);
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-a', 'product_service_blueprint', 'read');
    expect(auth.requirePermission).not.toHaveBeenCalledWith('creator-a', 'creator_context', 'read');
    expect(productBlueprints.list).toHaveBeenCalledWith('creator-a', 20);
  });


  it('requires only dedicated marketing-draft read permission before listing drafts', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const marketingDrafts = { list: vi.fn().mockResolvedValue([{ id: 'draft-a' }]) };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, undefined, undefined, undefined, marketingDrafts);
    const response = await fetch(`${base}/creator/marketing-drafts`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(response.status).toBe(200);
    expect(auth.requirePermission).toHaveBeenCalledTimes(1);
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-a', 'marketing_draft', 'read');
    expect(auth.requirePermission).not.toHaveBeenCalledWith('creator-a', 'creator_context', 'read');
    expect(marketingDrafts.list).toHaveBeenCalledWith('creator-a', 20);
  });

  it('denies marketing-draft access before calling the service when dedicated permission is absent', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockRejectedValue(new AuthError('Forbidden', 403)),
    } as unknown as CreatorAuthService;
    const marketingDrafts = { list: vi.fn() };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, undefined, undefined, undefined, marketingDrafts);
    const response = await fetch(`${base}/creator/marketing-drafts`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(response.status).toBe(403);
    expect(marketingDrafts.list).not.toHaveBeenCalled();
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-a', 'marketing_draft', 'read');
  });


  it('blocks blueprint creation when the Creator emergency stop is active', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
      assertNotEmergencyStopped: vi.fn().mockRejectedValue(new AuthError('Stopped', 423)),
    } as unknown as CreatorAuthService;
    const productBlueprints = { create: vi.fn() };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, undefined, undefined, productBlueprints);
    const response = await fetch(`${base}/creator/opportunities/opp-a/product-service-blueprints`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'SERVICE' }),
    });
    expect(response.status).toBe(423);
    expect(productBlueprints.create).not.toHaveBeenCalled();
  });

  it('rejects opportunity reads without the dedicated opportunity permission', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockRejectedValue(new AuthError('Opportunity access denied', 403)),
    } as unknown as CreatorAuthService;
    const opportunities = { list: vi.fn() };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, undefined, opportunities);
    const response = await fetch(`${base}/creator/opportunities`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(response.status).toBe(403);
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-a', 'opportunity', 'read');
    expect(opportunities.list).not.toHaveBeenCalled();
  });

  it('blocks opportunity mutations when the Creator emergency stop is active', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-a', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
      assertNotEmergencyStopped: vi.fn().mockRejectedValue(new AuthError('Stopped', 423)),
    } as unknown as CreatorAuthService;
    const opportunities = { review: vi.fn() };
    const base = await start(auth, {} as CreatorIntelligenceService, undefined, undefined, opportunities);
    const response = await fetch(`${base}/creator/opportunities/opp-a/review`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'REVIEWED' }),
    });
    expect(response.status).toBe(423);
    expect(opportunities.review).not.toHaveBeenCalled();
  });

});

describe('background task lifecycle summary HTTP boundary', () => {
  let server: ReturnType<typeof createServer> | undefined;

  afterEach(async () => {
    if (server?.listening) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
    server = undefined;
  });

  it('requires background_task read permission and returns only the authenticated Creator summary', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-authenticated', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockResolvedValue(undefined),
    } as unknown as CreatorAuthService;
    const summary = { total: 3, byStatus: { QUEUED: 2, SUCCEEDED: 1 }, active: 2, terminal: 1 };
    const backgroundTasks = { summary: vi.fn().mockResolvedValue(summary) };
    const handler = createCreatorIntelligenceHandler(
      {} as PrismaClient, auth, {} as CreatorIntelligenceService,
      undefined, undefined, undefined, undefined, undefined, backgroundTasks as unknown as import('./background-task-service.js').BackgroundTaskService,
    );
    server = createServer((req, res) => {
      void handler(req, res).then((handled) => {
        if (!handled) { res.writeHead(404); res.end(); }
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const response = await fetch(`${base}/creator/background-tasks/summary`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ summary });
    expect(auth.requirePermission).toHaveBeenNthCalledWith(1, 'creator-authenticated', 'background_task', 'read');
    expect(auth.requirePermission).toHaveBeenNthCalledWith(2, 'creator-authenticated', 'creator_context', 'read');
    expect(backgroundTasks.summary).toHaveBeenCalledWith('creator-authenticated');
  });

  it('denies task summary access when Creator-context read permission is absent', async () => {
    const auth = {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-authenticated', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockImplementation(async (_creatorId: string, resource: string) => {
        if (resource === 'creator_context') throw new AuthError('Forbidden', 403);
      }),
    } as unknown as CreatorAuthService;
    const backgroundTasks = { summary: vi.fn() };
    const handler = createCreatorIntelligenceHandler(
      {} as PrismaClient, auth, {} as CreatorIntelligenceService,
      undefined, undefined, undefined, undefined, undefined,
      backgroundTasks as unknown as import('./background-task-service.js').BackgroundTaskService,
    );
    server = createServer((req, res) => {
      void handler(req, res).then((handled) => {
        if (!handled) { res.writeHead(404); res.end(); }
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const response = await fetch(`${base}/creator/background-tasks/summary`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(response.status).toBe(403);
    expect(auth.requirePermission).toHaveBeenNthCalledWith(1, 'creator-authenticated', 'background_task', 'read');
    expect(auth.requirePermission).toHaveBeenNthCalledWith(2, 'creator-authenticated', 'creator_context', 'read');
    expect(backgroundTasks.summary).not.toHaveBeenCalled();
  });
});


describe('background task HTTP boundary', () => {
  let server: ReturnType<typeof createServer> | undefined;

  afterEach(async () => {
    if (server?.listening) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
    server = undefined;
  });

  async function start(auth: CreatorAuthService, backgroundTasks: any) {
    const handler = createCreatorIntelligenceHandler(
      {} as PrismaClient, auth, {} as CreatorIntelligenceService,
      undefined, undefined, undefined, undefined, undefined, backgroundTasks,
    );
    server = createServer((req, res) => {
      void handler(req, res).then((handled) => {
        if (!handled) { res.writeHead(404); res.end(); }
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  function authWith(permission: 'read' | 'manage' | 'deny' = 'read') {
    return {
      authenticate: vi.fn().mockResolvedValue({ creatorId: 'creator-authenticated', sessionId: 'session-1' }),
      requirePermission: vi.fn().mockImplementation(async (_creatorId: string, _resource: string, action: string) => {
        if (permission === 'deny' || (permission !== action && permission !== 'manage')) {
          throw new AuthError('Forbidden', 403);
        }
      }),
    } as unknown as CreatorAuthService;
  }

  it('lists and fetches tasks only within the authenticated Creator scope', async () => {
    const auth = authWith('read');
    const backgroundTasks = {
      list: vi.fn().mockResolvedValue([{ id: 'task-a' }]),
      get: vi.fn().mockResolvedValue({ id: 'task-a' }),
    };
    const base = await start(auth, backgroundTasks);
    const list = await fetch(`${base}/creator/background-tasks?limit=7`, { headers: { Authorization: 'Bearer test' } });
    const item = await fetch(`${base}/creator/background-tasks/task-a`, { headers: { Authorization: 'Bearer test' } });
    expect(list.status).toBe(200);
    expect(item.status).toBe(200);
    expect(backgroundTasks.list).toHaveBeenCalledWith('creator-authenticated', 7);
    expect(backgroundTasks.get).toHaveBeenCalledWith('creator-authenticated', 'task-a');
  });

  it('requires manage permission and an idempotency key before creating a task', async () => {
    const auth = authWith('manage');
    const backgroundTasks = { create: vi.fn().mockResolvedValue({ task: { id: 'task-a' }, replayed: false }) };
    const base = await start(auth, backgroundTasks);
    const missingKey = await fetch(`${base}/creator/background-tasks`, {
      method: 'POST', headers: { Authorization: 'Bearer test', 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'SYSTEM_HEALTH_CHECK', title: 'Health' }),
    });
    expect(missingKey.status).toBe(400);
    expect(backgroundTasks.create).not.toHaveBeenCalled();
    const created = await fetch(`${base}/creator/background-tasks`, {
      method: 'POST', headers: { Authorization: 'Bearer test', 'Content-Type': 'application/json', 'Idempotency-Key': 'key-1' },
      body: JSON.stringify({ type: 'SYSTEM_HEALTH_CHECK', title: 'Health' }),
    });
    expect(created.status).toBe(201);
    expect(backgroundTasks.create).toHaveBeenCalledWith('creator-authenticated', { type: 'SYSTEM_HEALTH_CHECK', title: 'Health' }, 'key-1');
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-authenticated', 'background_task', 'manage');
  });

  it.each(['pause', 'resume', 'cancel'] as const)('routes %s through manage permission and authenticated scope', async (action) => {
    const auth = authWith('manage');
    const backgroundTasks = { [action]: vi.fn().mockResolvedValue({ id: 'task-a', status: action.toUpperCase() }) };
    const base = await start(auth, backgroundTasks);
    const response = await fetch(`${base}/creator/background-tasks/task-a/${action}`, {
      method: 'POST', headers: { Authorization: 'Bearer test' },
    });
    expect(response.status).toBe(200);
    expect(backgroundTasks[action]).toHaveBeenCalledWith('creator-authenticated', 'task-a');
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-authenticated', 'background_task', 'manage');
  });

  it('denies task detail reads before invoking the service without read permission', async () => {
    const auth = authWith('deny');
    const backgroundTasks = { get: vi.fn() };
    const base = await start(auth, backgroundTasks);
    const response = await fetch(`${base}/creator/background-tasks/task-a`, {
      headers: { Authorization: 'Bearer test' },
    });
    expect(response.status).toBe(403);
    expect(backgroundTasks.get).not.toHaveBeenCalled();
    expect(auth.requirePermission).toHaveBeenCalledWith('creator-authenticated', 'background_task', 'read');
  });

  it('returns a client error for malformed percent-encoded task IDs', async () => {
    const auth = authWith('read');
    const backgroundTasks = { get: vi.fn() };
    const base = await start(auth, backgroundTasks);
    const response = await fetch(`${base}/creator/background-tasks/%E0%A4%A`, {
      headers: { Authorization: 'Bearer test' },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Invalid URL path encoding' });
    expect(backgroundTasks.get).not.toHaveBeenCalled();
  });

  it('denies task listing and mutations before invoking services when permissions are absent', async () => {
    const auth = authWith('deny');
    const backgroundTasks = { list: vi.fn(), create: vi.fn(), pause: vi.fn() };
    const base = await start(auth, backgroundTasks);
    const list = await fetch(`${base}/creator/background-tasks`, { headers: { Authorization: 'Bearer test' } });
    const create = await fetch(`${base}/creator/background-tasks`, {
      method: 'POST', headers: { Authorization: 'Bearer test', 'Content-Type': 'application/json', 'Idempotency-Key': 'key-1' },
      body: JSON.stringify({ type: 'SYSTEM_HEALTH_CHECK', title: 'Health' }),
    });
    const pause = await fetch(`${base}/creator/background-tasks/task-a/pause`, {
      method: 'POST', headers: { Authorization: 'Bearer test' },
    });
    expect([list.status, create.status, pause.status]).toEqual([403, 403, 403]);
    expect(backgroundTasks.list).not.toHaveBeenCalled();
    expect(backgroundTasks.create).not.toHaveBeenCalled();
    expect(backgroundTasks.pause).not.toHaveBeenCalled();
  });
});
